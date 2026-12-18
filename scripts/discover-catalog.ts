/**
 * Scripted discovery of well-known films from TMDB (DECISIONS.md D-015).
 *
 *   npm run catalog:discover -- --hi 500 --en 1000
 *
 * Picks the most-rated released feature films per original language (TMDB vote count, a proxy for
 * "people have heard of it"), then fetches runtime, genres, collection and synopsis for each.
 * Writes catalog/real/discovered.json. Then run `npm run catalog:import -- catalog/real/selection.csv`
 * to merge it with the hand-picked films (hand-picked rows always win).
 *
 * TMDB data goes straight to disk and only counts are printed: TMDB's terms bar using their content
 * with AI systems, and Claude runs this script. Facts must be refreshed within six months.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { mapGenres, moodsFor, shortBlurb, tagsFor } from "../src/server/importer";

const args = process.argv.slice(2);
const arg = (name: string, d: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const TARGETS: Record<string, number> = { hi: arg("hi", 500), en: arg("en", 1000) };
const OUT = path.resolve("catalog/real/discovered.json");

function credential(): { header?: string; query?: string } {
  const file = path.join(os.homedir(), ".config/flicksy/secrets.env");
  const env: Record<string, string> = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  }
  if (env.TMDB_READ_TOKEN) return { header: `Bearer ${env.TMDB_READ_TOKEN}` };
  if (env.TMDB_API_KEY) return { query: `api_key=${encodeURIComponent(env.TMDB_API_KEY)}` };
  throw new Error("No TMDB credential. Run: sh scripts/set-tmdb-token.sh");
}
const cred = credential();

async function tmdb<T>(p: string, params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const url = `https://api.themoviedb.org/3${p}?${qs}${cred.query ? `&${cred.query}` : ""}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, { headers: cred.header ? { Authorization: cred.header } : {} });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB ${p} answered ${res.status}`);
    return (await res.json()) as T;
  }
  throw new Error(`TMDB ${p} kept failing`);
}

interface DiscoverResult {
  id: number;
  title: string;
  original_language: string;
  release_date: string;
  genre_ids: number[];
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
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const films: DiscoveredFilm[] = [];
  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  for (const [lang, target] of Object.entries(TARGETS)) {
    const candidates: DiscoverResult[] = [];
    // Over-fetch: some candidates are dropped (TV films, no runtime, no synopsis).
    for (let page = 1; candidates.length < target * 1.3 && page <= 100; page++) {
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
      await new Promise((res) => setTimeout(res, 120));
    }
    let kept = 0;
    for (let i = 0; i < candidates.length && kept < target; i += 6) {
      const batch = candidates.slice(i, i + 6);
      const details = await Promise.all(
        batch.map((c) => tmdb<Details>(`/movie/${c.id}`, { language: "en-US" }).catch(() => null)),
      );
      batch.forEach((c, j) => {
        if (kept >= target) return;
        const d = details[j];
        if (!d) return drop("details unavailable");
        if (d.status !== "Released") return drop("not released");
        const { genres, tvMovie } = mapGenres(d.genres.map((g) => g.id));
        if (tvMovie) return drop("TV film");
        if (!genres.length) return drop("no genre");
        if (!d.runtime || d.runtime < 60 || d.runtime > 300) return drop("runtime missing or unusual");
        const blurb = shortBlurb(d.overview);
        if (!blurb) return drop("no synopsis");
        const title = (c.title ?? "").trim();
        if (!title || title.length > 120) return drop("title");
        films.push({
          tmdbId: c.id,
          title,
          year: Number(c.release_date?.slice(0, 4)) || null,
          language: lang,
          runtime: d.runtime,
          genres,
          tags: tagsFor(genres),
          moods: moodsFor(genres),
          blurb,
          franchise: d.belongs_to_collection ? `tmdb-collection-${d.belongs_to_collection.id}` : null,
          posterPath: d.poster_path,
        });
        kept++;
      });
      process.stdout.write(`\r${lang}: ${kept}/${target}`);
      await new Promise((res) => setTimeout(res, 150));
    }
    process.stdout.write("\n");
  }

  writeFileSync(OUT, JSON.stringify({ fetchedAt: new Date().toISOString(), films }) + "\n");
  const byLang = films.reduce<Record<string, number>>(
    (a, f) => ((a[f.language] = (a[f.language] ?? 0) + 1), a),
    {},
  );
  console.log(
    `Discovered ${films.length} films (${Object.entries(byLang)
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

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
