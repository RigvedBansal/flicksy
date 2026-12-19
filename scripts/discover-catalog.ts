/**
 * Scripted discovery of well-known films from TMDB (DECISIONS.md D-015).
 *
 *   npm run catalog:discover -- --hi 500 --en 1000 --hi-deep 2000 --en-deep 4000
 *
 * Picks the most-rated released feature films per original language (TMDB vote count, a proxy for
 * "people have heard of it"). Then, further down the same vote-ordered list (to the --*-deep rank),
 * adds well-rated films: at least 50 votes and an average of 6.5 or more (D-019). These are the
 * "less obvious but well-supported" films the discovery deck needs. `--hi-deep-min-votes` and
 * `--hi-deep-min-rating` (likewise `--en-…`) set that gate for one language only. `--only hi`
 * refreshes Hindi and keeps every other language's films in discovered.json exactly as they were.
 * Fetches runtime, genres, collection and synopsis for each.
 * Writes catalog/real/discovered.json. Then run `npm run catalog:import -- catalog/real/selection.csv`
 * to merge it with the hand-picked films (hand-picked rows always win).
 *
 * Dry run (writes nothing; docs/recs/hindi-supply.md):
 *
 *   npm run catalog:discover -- --dry-run --lang hi --min-votes 20 --min-rating 6.0 --to-rank 4000
 *   npm run catalog:discover -- --dry-run --lang hi --gates 50:6.5,20:6.0 --to-rank 6000
 *
 * Counts, per genre and runtime band, the films not yet in the catalogue that a gate would add.
 *
 * TMDB data goes straight to disk and only counts are printed: TMDB's terms bar using their content
 * with AI systems, and Claude runs this script. Facts must be refreshed within six months.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmdb } from "./lib/tmdb";
import { mergeLanguages, oldestFetch } from "./lib/merge";
import {
  filmCheck,
  formatSupply,
  genreRows,
  knownTmdbIds,
  loosest,
  parseDiscoverArgs,
  passes,
  supplyReport,
  toCandidate,
  type Candidate,
  type DiscoverOptions,
} from "./lib/supply";
import { moodsFor, shortBlurb, tagsFor } from "../src/server/importer";
import type { Genre } from "../src/lib/types";

const OUT = path.resolve("catalog/real/discovered.json");

interface DiscoverResult {
  id: number;
  title: string;
  original_language: string;
  release_date: string;
  genre_ids: number[];
  vote_count: number;
  vote_average: number;
  adult?: boolean;
  video?: boolean;
}
interface Details {
  runtime: number | null;
  poster_path: string | null;
  overview: string | null;
  belongs_to_collection: { id: number } | null;
  genres: { id: number }[];
  status: string;
}

export interface DiscoveredFilm {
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
  /** "top" = within the most-voted N; "deep" = the well-rated pass further down. */
  source: "top" | "deep";
}

const pause = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** TMDB's released, non-adult feature films in one original language, most votes first. */
async function voteOrdered(lang: string, depth: number): Promise<DiscoverResult[]> {
  const today = new Date().toISOString().slice(0, 10);
  const candidates: DiscoverResult[] = [];
  for (let page = 1; candidates.length < depth && page <= 500; page++) {
    const r = await tmdb<{ results: DiscoverResult[]; total_pages: number }>("/discover/movie", {
      with_original_language: lang,
      sort_by: "vote_count.desc",
      include_adult: "false",
      include_video: "false",
      "primary_release_date.lte": today,
      page: String(page),
    });
    const seen = new Set(candidates.map((c) => c.id));
    candidates.push(...r.results.filter((c) => !c.adult && !c.video && !seen.has(c.id)));
    if (page >= r.total_pages) break;
    await pause(120);
  }
  return candidates;
}

const details = (id: number) => tmdb<Details>(`/movie/${id}`, { language: "en-US" }).catch(() => null);

async function discover(opts: DiscoverOptions) {
  const films: DiscoveredFilm[] = [];
  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  for (const [lang, target] of Object.entries(opts.targets)) {
    if (opts.only && !opts.only.includes(lang)) continue;
    // Over-fetch: some candidates are dropped (TV films, no runtime, no synopsis).
    const candidates = await voteOrdered(lang, Math.max(opts.deep[lang] ?? 0, Math.ceil(target * 1.3)));
    // Fetch details for a batch and keep the films that pass the checks.
    const take = async (batch: DiscoverResult[], source: "top" | "deep", room: number) => {
      const fetched = await Promise.all(batch.map((c) => details(c.id)));
      let added = 0;
      batch.forEach((c, j) => {
        if (added >= room) return;
        const d = fetched[j];
        const check = filmCheck(c.title, d);
        if (check.drop || !d) return drop(check.drop ?? "details unavailable");
        films.push({
          tmdbId: c.id,
          title: c.title.trim(),
          year: Number(c.release_date?.slice(0, 4)) || null,
          language: lang,
          runtime: d.runtime!,
          genres: check.genres,
          tags: tagsFor(check.genres),
          moods: moodsFor(check.genres),
          blurb: shortBlurb(d.overview)!,
          franchise: d.belongs_to_collection ? `tmdb-collection-${d.belongs_to_collection.id}` : null,
          posterPath: d.poster_path,
          source,
        });
        added++;
      });
      await pause(150);
      return added;
    };

    let kept = 0;
    let next = 0;
    for (; next < candidates.length && kept < target; next += 6) {
      kept += await take(candidates.slice(next, next + 6), "top", target - kept);
      process.stdout.write(`\r${lang}: ${kept}/${target}`);
    }
    process.stdout.write("\n");

    const gate = opts.deepGate[lang];
    const deep = candidates.slice(next, opts.deep[lang] ?? 0).filter((c) => passes(toCandidate(c, 0), gate));
    let deepKept = 0;
    for (let i = 0; i < deep.length; i += 6) {
      deepKept += await take(deep.slice(i, i + 6), "deep", Infinity);
      process.stdout.write(`\r${lang} well-rated: ${deepKept}/${deep.length} candidates`);
    }
    process.stdout.write("\n");
  }

  const now = new Date().toISOString();
  let out: { fetchedAt: string; fetchedAtByLanguage?: Record<string, string>; films: DiscoveredFilm[] } = {
    fetchedAt: now,
    films,
  };
  if (opts.only) {
    const old = readJson(OUT) as typeof out | undefined;
    if (!old)
      throw new Error(
        `--only needs an existing ${path.relative(process.cwd(), OUT)} to keep the other languages`,
      );
    const byLanguage: Record<string, string> = {};
    for (const lang of Object.keys(opts.targets)) {
      byLanguage[lang] = opts.only.includes(lang) ? now : (old.fetchedAtByLanguage?.[lang] ?? old.fetchedAt);
    }
    out = {
      fetchedAt: oldestFetch(old.fetchedAt, now),
      fetchedAtByLanguage: byLanguage,
      films: mergeLanguages({
        order: Object.keys(opts.targets),
        only: opts.only,
        fresh: films,
        old: old.films,
        langOf: (f) => f.language,
      }),
    };
    const kept = out.films.length - films.length;
    console.log(`Kept ${kept} films in other languages unchanged.`);
  }
  writeFileSync(OUT, JSON.stringify(out) + "\n");
  const byLang = out.films.reduce<Record<string, number>>(
    (a, f) => ((a[f.language] = (a[f.language] ?? 0) + 1), a),
    {},
  );
  console.log(
    `${opts.only ? "Catalogue file now holds" : "Discovered"} ${out.films.length} films (${Object.entries(
      byLang,
    )
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ")}).`,
  );
  console.log(
    `Dropped: ${
      Object.entries(dropped)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ") || "none"
    }.`,
  );
}

const readJson = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined);

/**
 * Dry run: never writes. Reduces every TMDB result to a text-free candidate straight away, fetches
 * details only for films not in the catalogue that pass the loosest gate, then prints counts per gate.
 */
async function dryRun(opts: DiscoverOptions) {
  const catalog = readJson(path.resolve("catalog/real/catalog.json")) as
    { movies: { id: string; language: string; runtime: number | null; genres: Genre[] }[] } | undefined;
  const known = knownTmdbIds({
    catalog,
    discovered: readJson(OUT),
    facts: readJson(path.resolve("catalog/real/tmdb-facts.json")),
  });
  const wide = loosest(opts.gates);
  console.log(
    `Dry run: nothing is written. ${known.size.toLocaleString("en-IN")} TMDB ids already in the catalogue.\n`,
  );

  for (const lang of opts.langs) {
    const list = await voteOrdered(lang, opts.toRank);
    const scanned: Candidate[] = list.slice(0, opts.toRank).map((r, i) => toCandidate(r, i + 1));
    const pending = scanned.filter((c) => !known.has(c.tmdbId) && passes(c, wide));
    for (let i = 0; i < pending.length; i += 6) {
      const batch = pending.slice(i, i + 6);
      const fetched = await Promise.all(batch.map((c) => details(c.tmdbId)));
      batch.forEach((c, j) => {
        const r = list[c.rank - 1];
        Object.assign(c, toCandidate(r, c.rank, fetched[j]));
      });
      process.stderr.write(`\r${lang}: checked ${Math.min(i + 6, pending.length)}/${pending.length}`);
      await pause(150);
    }
    process.stderr.write("\n");

    const baseline = genreRows((catalog?.movies ?? []).filter((m) => m.language === lang));
    for (const gate of opts.gates)
      console.log(formatSupply(supplyReport(lang, scanned, known, gate), baseline));
  }
}

const opts = parseDiscoverArgs(process.argv.slice(2));
(opts.dryRun ? dryRun(opts) : discover(opts)).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
