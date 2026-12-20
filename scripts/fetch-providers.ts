/**
 * Fetches where each catalogue film streams in India from TMDB (data by JustWatch) and writes
 * catalog/real/providers.json with today's date (DECISIONS.md D-025). The app treats the data as
 * unknown seven days later, so this runs weekly (.github/workflows/providers.yml).
 *
 * Prints counts and provider names only: never titles, synopses or film ids (D-014).
 * Usage: npm run catalog:providers [-- --out path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmdb } from "./lib/tmdb";
import { toEntry, tmdbIdOf, unmatched, type FilmProviders, type TmdbRegion } from "./lib/providers";

const root = process.cwd();
const args = process.argv.slice(2);
const outArg = args.indexOf("--out");
const out = outArg >= 0 ? path.resolve(args[outArg + 1]) : path.join(root, "catalog/real/providers.json");

interface CatalogFile {
  movies: { id: string }[];
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

async function main() {
  const catalog = JSON.parse(
    readFileSync(path.join(root, "catalog/real/catalog.json"), "utf8"),
  ) as CatalogFile;
  const facts = JSON.parse(readFileSync(path.join(root, "catalog/real/tmdb-facts.json"), "utf8"));
  const films: Record<string, FilmProviders> = {};
  const other = new Map<string, number>();
  let noId = 0;
  let failed = 0;
  let withIndia = 0;

  await pool(catalog.movies, 8, async (m) => {
    const id = tmdbIdOf(m.id, facts);
    if (!id) {
      noId++;
      return;
    }
    try {
      const res = await tmdb<{ results?: Record<string, TmdbRegion> }>(`/movie/${id}/watch/providers`, {});
      const india = res.results?.IN;
      if (india) withIndia++;
      unmatched(india, other);
      const entry = toEntry(india);
      if (entry) films[m.id] = entry;
    } catch {
      failed++;
    }
  });

  // A run that mostly failed must not replace good data with an empty file.
  if (failed > catalog.movies.length * 0.05) {
    console.error(`Stopped: ${failed} of ${catalog.movies.length} requests failed. Nothing written.`);
    process.exit(1);
  }

  const sorted = Object.fromEntries(Object.entries(films).sort(([a], [b]) => a.localeCompare(b)));
  const file = {
    version: 1,
    region: "IN",
    checkedAt: new Date().toISOString(),
    source: "TMDB watch providers for India, data by JustWatch (npm run catalog:providers)",
    films: sorted,
  };
  writeFileSync(out, JSON.stringify(file, null, 1) + "\n");

  const count = (k: "s" | "r", svc: string) =>
    Object.values(films).filter((f) => f[k]?.includes(svc as never)).length;
  const services = ["netflix", "prime", "jiohotstar", "sonyliv", "zee5"];
  console.log(
    `films ${catalog.movies.length} | no TMDB id ${noId} | failed ${failed} | with India data ${withIndia}`,
  );
  console.log(
    `with one of our services: ${Object.keys(films).length} (subscription ${Object.values(films).filter((f) => f.s).length})`,
  );
  for (const s of services)
    console.log(
      `  ${s.padEnd(11)} subscription ${String(count("s", s)).padStart(5)} | rent ${count("r", s)}`,
    );
  const top = [...other.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  console.log(
    `other subscription services in India (provider: films): ${top.map(([n, c]) => `${n}: ${c}`).join(", ")}`,
  );
  console.log(`wrote ${path.relative(root, out)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
