/**
 * Builds the real catalogue from a human-curated CSV or JSON file.
 *
 *   npm run catalog:import -- catalog/real/selection.csv            validate only, reuse cached TMDB facts
 *   npm run catalog:import -- catalog/real/selection.csv --tmdb     also fetch missing or stale facts from TMDB
 *
 * Writes catalog/real/catalog.json (what the app reads) and catalog/real/import-report.md.
 *
 * Rules (DECISIONS.md D-008, TMDB API terms checked 18 Dec 2026, last updated 20 Oct 2023):
 * - Titles, years, languages, genres, moods, tags and blurbs come from the curated file, written by a person.
 * - From TMDB we take only the TMDB id, runtime and poster path. TMDB overviews are never fetched.
 * - TMDB data is written straight to disk and never printed, so it is not passed to an AI system.
 * - Facts are cached for at most 150 days (TMDB allows six months).
 * - Streaming availability is not written here. `npm run catalog:providers` fetches it separately into
 *   catalog/real/providers.json, which the app merges at load (D-025, superseding D-008's hand check).
 * The TMDB credential is read from ~/.config/flicksy/secrets.env and never written anywhere else.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateMovies } from "../src/server/catalog";
import {
  parseCsv,
  pickMatch,
  toCurated,
  TMDB_MAX_AGE_DAYS,
  TMDB_POSTER_BASE,
  type CuratedRow,
  type MatchResult,
  type TmdbCandidate,
} from "../src/server/importer";

interface Facts {
  tmdbId: number | null;
  runtime: number | null;
  posterPath: string | null;
  fetchedAt: string;
  match: MatchResult["status"];
  note?: string;
}

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
const useTmdb = args.includes("--tmdb");
if (!input) {
  console.error("Usage: npm run catalog:import -- <selection.csv|json> [--tmdb]");
  process.exit(1);
}
const outDir = path.dirname(path.resolve(input));
const factsFile = path.join(outDir, "tmdb-facts.json");
const catalogFile = path.join(outDir, "catalog.json");
const reportFile = path.join(outDir, "import-report.md");

function readCredential(): { header?: string; query?: string } {
  const file = path.join(os.homedir(), ".config/flicksy/secrets.env");
  const env: Record<string, string> = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  }
  const token = process.env.TMDB_READ_TOKEN || env.TMDB_READ_TOKEN;
  const key = process.env.TMDB_API_KEY || env.TMDB_API_KEY;
  if (token) return { header: `Bearer ${token}` };
  if (key) return { query: `api_key=${encodeURIComponent(key)}` };
  throw new Error("No TMDB credential. Run: sh scripts/set-tmdb-token.sh");
}

async function tmdb<T>(cred: { header?: string; query?: string }, p: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  const url = `https://api.themoviedb.org/3${p}?${qs}${cred.query ? `&${cred.query}` : ""}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: cred.header ? { Authorization: cred.header } : {} });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB ${p} answered ${res.status}`);
    return (await res.json()) as T;
  }
  throw new Error(`TMDB ${p} kept rate limiting`);
}

async function fetchFacts(
  cred: ReturnType<typeof readCredential>,
  row: CuratedRow,
  pinned?: number,
): Promise<Facts> {
  const now = new Date().toISOString();
  let tmdbId = pinned ?? null;
  let match: MatchResult = pinned ? { status: "matched", tmdbId: pinned } : { status: "not_found" };
  if (!tmdbId) {
    const search = await tmdb<{ results: TmdbCandidate[] }>(cred, "/search/movie", {
      query: row.title,
      include_adult: "false",
      language: "en-US",
    });
    match = pickMatch(row, search.results.slice(0, 20));
    if (match.status !== "matched") {
      const note =
        match.status === "ambiguous"
          ? `${match.count} candidates`
          : match.status === "mismatch"
            ? match.reason
            : undefined;
      return { tmdbId: null, runtime: null, posterPath: null, fetchedAt: now, match: match.status, note };
    }
    tmdbId = match.tmdbId;
  }
  const d = await tmdb<{ runtime: number | null; poster_path: string | null }>(cred, `/movie/${tmdbId}`, {
    language: "en-US",
  });
  return {
    tmdbId,
    runtime: d.runtime && d.runtime > 0 ? d.runtime : null,
    posterPath: d.poster_path ?? null,
    fetchedAt: now,
    match: "matched",
  };
}

async function main() {
  const text = readFileSync(input!, "utf8");
  const rawRows: Record<string, string>[] = input!.endsWith(".json")
    ? (JSON.parse(text) as Record<string, unknown>[]).map((o) =>
        Object.fromEntries(
          Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.join(";") : String(v ?? "")]),
        ),
      )
    : parseCsv(text);
  const rows = rawRows.map((r) => ({ row: toCurated(r), pinned: r.tmdb_id ? Number(r.tmdb_id) : undefined }));

  const facts: Record<string, Facts> = existsSync(factsFile)
    ? JSON.parse(readFileSync(factsFile, "utf8"))
    : {};
  const maxAge = TMDB_MAX_AGE_DAYS * 86_400_000;
  const stale = (f?: Facts) =>
    !f || Date.now() - Date.parse(f.fetchedAt) > maxAge || (f.match !== "matched" && useTmdb);

  if (useTmdb) {
    const cred = readCredential();
    const todo = rows.filter(
      ({ row, pinned }) => stale(facts[row.id]) || (pinned && facts[row.id]?.tmdbId !== pinned),
    );
    let done = 0;
    // Small, polite batches.
    for (let i = 0; i < todo.length; i += 4) {
      await Promise.all(
        todo.slice(i, i + 4).map(async ({ row, pinned }) => {
          try {
            facts[row.id] = await fetchFacts(cred, row, pinned);
          } catch (e) {
            facts[row.id] = {
              tmdbId: null,
              runtime: null,
              posterPath: null,
              fetchedAt: new Date(0).toISOString(),
              match: "not_found",
              note: (e as Error).message,
            };
          }
          done++;
        }),
      );
      process.stdout.write(`\rTMDB: ${done}/${todo.length}`);
      await new Promise((r) => setTimeout(r, 300));
    }
    if (todo.length) process.stdout.write("\n");
    // Drop facts for rows no longer curated, so we never keep TMDB data we don't use.
    for (const id of Object.keys(facts)) if (!rows.some((r) => r.row.id === id)) delete facts[id];
    writeFileSync(factsFile, JSON.stringify(facts, null, 2) + "\n");
  }

  const movies: Record<string, unknown>[] = rows.map(({ row }) => {
    const f = facts[row.id];
    const fresh = f && !stale({ ...f, match: "matched" }) && f.match === "matched";
    return {
      ...row,
      runtime: fresh ? f.runtime : null,
      poster: fresh && f.posterPath ? `${TMDB_POSTER_BASE}${f.posterPath}` : null,
      availability: [],
    };
  });
  // Scripted discovery (D-015): add well-known films not already hand-picked. Hand-picked rows win.
  const discoveredFile = path.join(outDir, "discovered.json");
  let discoveredAdded = 0;
  let discoveredStale = false;
  if (existsSync(discoveredFile)) {
    const disc = JSON.parse(readFileSync(discoveredFile, "utf8")) as {
      fetchedAt: string;
      films: {
        tmdbId: number;
        title: string;
        year: number | null;
        language: string;
        runtime: number;
        genres: string[];
        tags: string[];
        moods: string[];
        blurb: string;
        franchise: string | null;
        posterPath: string | null;
      }[];
    };
    discoveredStale = Date.now() - Date.parse(disc.fetchedAt) > maxAge;
    if (!discoveredStale) {
      const curatedTmdb = new Set(Object.values(facts).map((f) => f.tmdbId));
      // Curated rows name franchises in their own words; reuse them for the same TMDB collection is not
      // possible without TMDB data, so discovered films keep their collection id as the franchise key.
      for (const f of disc.films) {
        if (curatedTmdb.has(f.tmdbId)) continue;
        curatedTmdb.add(f.tmdbId); // TMDB paging can return a film twice

        movies.push({
          id: `tmdb-${f.tmdbId}`,
          title: f.title,
          year: f.year,
          language: f.language,
          runtime: f.runtime,
          genres: f.genres,
          moods: f.moods,
          tags: f.tags,
          blurb: f.blurb,
          franchise: f.franchise,
          poster: f.posterPath ? `${TMDB_POSTER_BASE}${f.posterPath}` : null,
          availability: [],
        });
        discoveredAdded++;
      }
    }
  }
  const { movies: valid, issues } = validateMovies(movies);

  const today = new Date().toISOString().slice(0, 10);
  const statusOf = (id: string) => facts[id]?.match ?? "not fetched";
  const unmatched = rows.filter(({ row }) => statusOf(row.id) !== "matched");
  const noRuntime = valid.filter((m) => m.runtime === null).map((m) => m.id);
  const noPoster = valid.filter((m) => !m.poster).map((m) => m.id);
  const byLang = valid.reduce<Record<string, number>>(
    (a, m) => ((a[m.language ?? "?"] = (a[m.language ?? "?"] ?? 0) + 1), a),
    {},
  );

  writeFileSync(
    catalogFile,
    JSON.stringify(
      {
        version: `real-${today}`,
        demo: false,
        source:
          "Curated by the Flicksy team. Runtime and posters from TMDB (themoviedb.org); this product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability not checked.",
        tmdbFetchedBefore: Object.values(facts).reduce((a, f) => (f.fetchedAt > a ? f.fetchedAt : a), ""),
        movies: valid,
      },
      null,
      2,
    ) + "\n",
  );

  const lines = [
    `# Catalogue import report`,
    ``,
    `Run ${new Date().toISOString()} from \`${input}\`${useTmdb ? " with TMDB" : " (cached TMDB facts only)"}.`,
    ``,
    `| | Count |`,
    `|---|---|`,
    `| Curated rows | ${rows.length} |`,
    `| Added from scripted discovery | ${discoveredAdded}${discoveredStale ? " (discovered.json is older than 150 days: rerun catalog:discover)" : ""} |`,
    `| Valid films written to catalog.json | ${valid.length} |`,
    `| By original language | ${Object.entries(byLang)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ")} |`,
    `| Matched on TMDB | ${rows.length - unmatched.length} |`,
    `| Missing runtime (excluded when a runtime filter is set) | ${noRuntime.length} |`,
    `| Missing poster (shown as a text card) | ${noPoster.length} |`,
    `| With verified streaming availability | 0 |`,
    ``,
    `## Needs review`,
    ``,
    unmatched.length || issues.length ? `| Row id | Problem |\n|---|---|` : `Nothing.`,
    ...unmatched.map(
      ({ row }) =>
        `| ${row.id} | TMDB: ${statusOf(row.id)}${facts[row.id]?.note ? ` (${facts[row.id].note})` : ""}. Add a \`tmdb_id\` column value to pin it. |`,
    ),
    ...issues.map((i) => `| ${i.id ?? `row ${i.row}`} | ${i.field}: ${i.problem} |`),
    ``,
    noPoster.length ? `Without poster: ${noPoster.join(", ")}` : "",
    ``,
  ];
  writeFileSync(reportFile, lines.join("\n"));
  // Print counts only (no TMDB content).
  console.log(
    `${valid.length}/${movies.length} valid · matched ${rows.length - unmatched.length} · needs review ${unmatched.length + issues.length} · report: ${path.relative(process.cwd(), reportFile)}`,
  );
  if (issues.some((i) => !i.problem.startsWith("possible duplicate"))) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
