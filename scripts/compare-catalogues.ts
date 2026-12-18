/**
 * Before/after for the catalogue expansion (D-019).
 *
 *   npx tsx scripts/compare-catalogues.ts <old-catalog.json> <old-signals.json>
 *
 * Percentile measures in compare.md are relative to whichever catalogue is loaded, so they can't
 * compare two catalogues. This uses absolute measures instead: the share of dealt cards that were
 * already in the old catalogue (the most-voted films), the median TMDB vote count of a dealt card,
 * and its mean TMDB rating. Counts only, no titles (D-014).
 */
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type Movie, type RoomSettings } from "../src/lib/types";
import { buildDeckDetailed, eligibleMovies, type DeckPolicy } from "../src/server/deck";
import { computeSignals, type RawSignal } from "../src/server/signals";
import newCat from "../catalog/real/catalog.json";
import newSig from "../catalog/real/signals.json";

const [oldCatPath, oldSigPath] = process.argv.slice(2);
const oldCat = JSON.parse(readFileSync(oldCatPath, "utf8")) as { movies: Movie[] };
const oldSig = JSON.parse(readFileSync(oldSigPath, "utf8")) as { films: Record<string, RawSignal> };
const NOW = Date.parse("2026-12-19T12:00:00Z");
const RUNS = 200;
const oldIds = new Set(oldCat.movies.map((m) => m.id));
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });

const SCENARIOS: [string, RoomSettings][] = [
  ["Defaults", s({})],
  ["Surprise us, English", s({ languages: ["en"] })],
  ["English comedy", s({ languages: ["en"], genres: ["comedy"], mood: "laugh" })],
  ["English comedy, ≤ 2 h", s({ languages: ["en"], genres: ["comedy"], mood: "laugh", maxRuntime: 120 })],
  ["Hindi comedy", s({ languages: ["hi"], genres: ["comedy"], mood: "laugh" })],
  ["Hindi, ≤ 100 min", s({ languages: ["hi"], maxRuntime: 100 })],
  ["Feel-good, no horror", s({ mood: "feelgood", avoidGenres: ["horror"] })],
  ["Thriller, no horror", s({ genres: ["thriller"], mood: "thrill", avoidGenres: ["horror"] })],
];

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};

function run(movies: Movie[], raw: Record<string, RawSignal>, settings: RoomSettings, policy: DeckPolicy) {
  const signals = computeSignals(movies, raw, "standard");
  const pool = eligibleMovies(movies, settings, new Set(), NOW).length;
  let cards = 0;
  let fromOld = 0;
  const votes: number[] = [];
  let ratingSum = 0;
  for (let i = 0; i < RUNS; i++) {
    const { deck } = buildDeckDetailed(movies, settings, `room-${i}:1`, new Set(), NOW, 10, {
      policy,
      signals,
    });
    for (const m of deck) {
      cards++;
      if (oldIds.has(m.id)) fromOld++;
      votes.push(raw[m.id]?.votes ?? 0);
      ratingSum += raw[m.id]?.rating ?? 0;
    }
  }
  return {
    pool,
    old: Math.round((100 * fromOld) / Math.max(1, cards)),
    votes: median(votes),
    rating: (ratingSum / Math.max(1, cards)).toFixed(1),
  };
}

const rows: string[] = [
  "| Scenario | Pool before → after | Dealt cards from the old 1,500: B before → B after (A after) | Median votes of a dealt card: B before → B after | Mean rating: B before → B after |",
  "|---|---|---|---|---|",
];
for (const [name, settings] of SCENARIOS) {
  const ob = run(oldCat.movies, oldSig.films, settings, "b");
  const nb = run(
    newCat.movies as Movie[],
    (newSig as { films: Record<string, RawSignal> }).films,
    settings,
    "b",
  );
  const na = run(
    newCat.movies as Movie[],
    (newSig as { films: Record<string, RawSignal> }).films,
    settings,
    "a",
  );
  rows.push(
    `| ${name} | ${ob.pool} → ${nb.pool} | ${ob.old}% → ${nb.old}% (${na.old}%) | ${ob.votes.toLocaleString("en-IN")} → ${nb.votes.toLocaleString("en-IN")} | ${ob.rating} → ${nb.rating} |`,
  );
}
console.log(rows.join("\n"));
