/**
 * Scripted discovery of well-known films from TMDB (DECISIONS.md D-015).
 *
 *   npm run catalog:discover -- --hi 500 --en 1000 --hi-deep 2000 --en-deep 4000
 *
 * Picks the most-rated released feature films per original language (TMDB vote count, a proxy for
 * "people have heard of it"). Then, further down the same vote-ordered list (to the --*-deep rank),
 * adds well-rated films: at least 50 votes and an average of 6.5 or more (D-019). These are the
 * "less obvious but well-supported" films the discovery deck needs. Fetches runtime, genres,
 * collection and synopsis for each.
 * Writes catalog/real/discovered.json. Then run `npm run catalog:import -- catalog/real/selection.csv`
 * to merge it with the hand-picked films (hand-picked rows always win).
 *
 * TMDB data goes straight to disk and only counts are printed: TMDB's terms bar using their content
 * with AI systems, and Claude runs this script. Facts must be refreshed within six months.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { tmdb } from "./lib/tmdb";
import { mapGenres, moodsFor, shortBlurb, tagsFor } from "../src/server/importer";

const args = process.argv.slice(2);
const arg = (name: string, d: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const TARGETS: Record<string, number> = { hi: arg("hi", 500), en: arg("en", 1000) };
// Rank to which the well-rated pass reaches (0 turns it off).
const DEEP: Record<string, number> = { hi: arg("hi-deep", 2000), en: arg("en-deep", 4000) };
const DEEP_MIN_VOTES = arg("deep-min-votes", 50);
const DEEP_MIN_RATING = arg("deep-min-rating", 6.5);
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

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const films: DiscoveredFilm[] = [];
  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  for (const [lang, target] of Object.entries(TARGETS)) {
    const candidates: DiscoverResult[] = [];
    // Over-fetch: some candidates are dropped (TV films, no runtime, no synopsis).
    const depth = Math.max(DEEP[lang] ?? 0, Math.ceil(target * 1.3));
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
      await new Promise((res) => setTimeout(res, 120));
    }
    // Fetch details for a batch and keep the films that pass the checks.
    const take = async (batch: DiscoverResult[], source: "top" | "deep", room: number) => {
      const details = await Promise.all(
        batch.map((c) => tmdb<Details>(`/movie/${c.id}`, { language: "en-US" }).catch(() => null)),
      );
      let added = 0;
      batch.forEach((c, j) => {
        if (added >= room) return;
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
          source,
        });
        added++;
      });
      await new Promise((res) => setTimeout(res, 150));
      return added;
    };

    let kept = 0;
    let next = 0;
    for (; next < candidates.length && kept < target; next += 6) {
      kept += await take(candidates.slice(next, next + 6), "top", target - kept);
      process.stdout.write(`\r${lang}: ${kept}/${target}`);
    }
    process.stdout.write("\n");

    const deep = candidates
      .slice(next, DEEP[lang] ?? 0)
      .filter((c) => c.vote_count >= DEEP_MIN_VOTES && c.vote_average >= DEEP_MIN_RATING);
    let deepKept = 0;
    for (let i = 0; i < deep.length; i += 6) {
      deepKept += await take(deep.slice(i, i + 6), "deep", Infinity);
      process.stdout.write(`\r${lang} well-rated: ${deepKept}/${deep.length} candidates`);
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
