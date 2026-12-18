/**
 * Offline exposure and quality signals for the deck experiment (Flicksy-Next.md §3).
 *
 *   npm run catalog:signals
 *
 * Pages TMDB's discover list by vote count for each catalogue language, deeper than the catalogue,
 * and records vote count, vote average and popularity for every catalogue film. Also writes a census
 * of well-rated films *outside* the catalogue by language and genre, so we know which cells could be
 * sourced next. Writes catalog/real/signals.json and prints counts only (TMDB terms: no use of their
 * content with AI systems, D-014).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mapGenres } from "../src/server/importer";
import { tmdb } from "./lib/tmdb";

const DEPTH: Record<string, number> = { hi: 2000, en: 4000 };
const OUT = path.resolve("catalog/real/signals.json");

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
  const wanted = new Map<number, string>();
  for (const m of catalog) {
    const t = tmdbOf(m.id);
    if (t) wanted.set(t, m.id);
  }

  const today = new Date().toISOString().slice(0, 10);
  const films: Record<string, { votes: number; rating: number; popularity: number; voteRank: number }> = {};
  const census: Record<string, Record<string, number>> = {};
  for (const [lang, depth] of Object.entries(DEPTH)) {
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

  writeFileSync(
    OUT,
    JSON.stringify({
      fetchedAt: new Date().toISOString(),
      source: "TMDB vote_count, vote_average and popularity (not shown to users)",
      films,
      censusOutsideCatalogue: census,
    }) + "\n",
  );
  console.log(
    `Signals for ${Object.keys(films).length} of ${catalog.length} films (${missing.length} fetched one by one).`,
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
