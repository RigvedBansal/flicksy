/**
 * Offline exposure and quality signals for the deck experiment (Flicksy-Next.md §3).
 *
 *   npm run catalog:signals
 *   npm run catalog:signals -- --only hi     refresh Hindi; keep every other language's signals as they are
 *
 * Pages TMDB's discover list by vote count for each catalogue language, deeper than the catalogue,
 * and records vote count, vote average and popularity for every catalogue film. Also writes a census
 * of well-rated films *outside* the catalogue by language and genre, so we know which cells could be
 * sourced next. Writes catalog/real/signals.json and prints counts only (TMDB terms: no use of their
 * content with AI systems, D-014).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mapGenres } from "../src/server/importer";
import { tmdb } from "./lib/tmdb";
import { oldestFetch, parseOnly } from "./lib/merge";

const DEPTH: Record<string, number> = { hi: 2000, en: 4000 };
const OUT = path.resolve("catalog/real/signals.json");
const ONLY = parseOnly(process.argv.slice(2), Object.keys(DEPTH));

interface Row {
  id: number;
  vote_count: number;
  vote_average: number;
  popularity: number;
  genre_ids: number[];
  release_date?: string;
}

async function main() {
  const catalog = JSON.parse(readFileSync("catalog/real/catalog.json", "utf8")).movies as {
    id: string;
    language: string;
  }[];
  const facts = JSON.parse(readFileSync("catalog/real/tmdb-facts.json", "utf8")) as Record<
    string,
    { tmdbId: number }
  >;
  const tmdbOf = (id: string) => (id.startsWith("tmdb-") ? Number(id.slice(5)) : facts[id]?.tmdbId);
  const langOfId = new Map(catalog.map((m) => [m.id, m.language]));
  const wanted = new Map<number, string>();
  for (const m of catalog) {
    if (ONLY && !ONLY.includes(m.language)) continue;
    const t = tmdbOf(m.id);
    if (t) wanted.set(t, m.id);
  }

  const today = new Date().toISOString().slice(0, 10);
  const films: Record<string, { votes: number; rating: number; popularity: number; voteRank: number }> = {};
  const census: Record<string, Record<string, number>> = {};
  for (const [lang, depth] of Object.entries(DEPTH)) {
    if (ONLY && !ONLY.includes(lang)) continue;
    let rank = 0;
    const cells: Record<string, number> = {};
    for (let page = 1; rank < depth && page <= 500; page++) {
      const r = await tmdb<{ results: Row[]; total_pages: number }>("/discover/movie", {
        with_original_language: lang,
        sort_by: "vote_count.desc",
        include_adult: "false",
        include_video: "false",
        "primary_release_date.lte": today,
        page: String(page),
      });
      for (const row of r.results) {
        rank++;
        const cid = wanted.get(row.id);
        if (cid) {
          films[cid] = {
            votes: row.vote_count,
            rating: row.vote_average,
            popularity: Math.round(row.popularity * 10) / 10,
            voteRank: rank,
          };
        } else if (row.vote_count >= 50 && row.vote_average >= 6.5) {
          // Well-supported film we don't carry: count it by genre for the sourcing recommendation.
          const { genres, tvMovie } = mapGenres(row.genre_ids);
          if (tvMovie) continue;
          for (const g of genres) cells[g] = (cells[g] ?? 0) + 1;
          cells._total = (cells._total ?? 0) + 1;
        }
      }
      process.stdout.write(`\r${lang}: ${rank}/${depth}`);
      if (page >= r.total_pages) break;
      await new Promise((res) => setTimeout(res, 100));
    }
    process.stdout.write("\n");
    census[lang] = cells;
  }

  // Catalogue films the deep pages missed (rare): fetch them one by one.
  const missing = [...wanted].filter(([, cid]) => !films[cid]);
  for (const [t, cid] of missing) {
    const d = await tmdb<Row>(`/movie/${t}`, {}).catch(() => null);
    if (d)
      films[cid] = { votes: d.vote_count, rating: d.vote_average, popularity: d.popularity, voteRank: 0 };
  }

  const now = new Date().toISOString();
  let fetchedAt = now;
  let fetchedAtByLanguage: Record<string, string> | undefined;
  let all = films;
  if (ONLY) {
    // Keep the other languages' signals (and census) exactly as they were, for films still in the catalogue.
    if (!existsSync(OUT)) throw new Error("--only needs an existing catalog/real/signals.json");
    const old = JSON.parse(readFileSync(OUT, "utf8")) as {
      fetchedAt: string;
      fetchedAtByLanguage?: Record<string, string>;
      films: typeof films;
      censusOutsideCatalogue: typeof census;
    };
    all = {};
    for (const [id, s] of Object.entries(old.films)) {
      const lang = langOfId.get(id);
      if (lang && !ONLY.includes(lang)) all[id] = s;
    }
    Object.assign(all, films);
    for (const [lang, cells] of Object.entries(old.censusOutsideCatalogue ?? {})) census[lang] ??= cells;
    fetchedAt = oldestFetch(old.fetchedAt, now);
    fetchedAtByLanguage = Object.fromEntries(
      Object.keys(DEPTH).map((l) => [
        l,
        ONLY.includes(l) ? now : (old.fetchedAtByLanguage?.[l] ?? old.fetchedAt),
      ]),
    );
  }
  writeFileSync(
    OUT,
    JSON.stringify({
      fetchedAt,
      ...(fetchedAtByLanguage ? { fetchedAtByLanguage } : {}),
      source: "TMDB vote_count, vote_average and popularity (not shown to users)",
      films: all,
      censusOutsideCatalogue: census,
    }) + "\n",
  );
  console.log(
    `Signals for ${Object.keys(all).length} of ${catalog.length} films (${missing.length} fetched one by one${
      ONLY ? `; refreshed ${ONLY.join(", ")} only` : ""
    }).`,
  );
  for (const [lang, cells] of Object.entries(census)) {
    console.log(
      `${lang}: ${cells._total ?? 0} well-rated films (≥50 votes, ≥6.5) outside the catalogue within depth.`,
    );
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
