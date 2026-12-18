/**
 * Offline deck comparison (Flicksy-Next.md §2–4).
 *
 *   npm run decks:compare               # real catalogue, 100 seeded rooms per scenario and policy
 *   npm run decks:compare -- --runs 300 --out docs/discovery/compare.md
 *
 * Every policy sees the same immutable catalogue, the same filters and the same room seeds.
 * Prints and writes aggregate numbers only. No titles: the real catalogue holds TMDB data, and
 * TMDB's terms bar using it with AI systems (D-014). Use `npm run decks:blind` for a human review.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DEFAULT_SETTINGS, type Movie, type RoomSettings } from "../src/lib/types";
import { buildDeckDetailed, eligibleMovies, HIT_EXPOSURE, type DeckPolicy } from "../src/server/deck";
import { computeSignals, type RawSignal, type FilmSignal } from "../src/server/signals";
import { loadSemanticIndex } from "../src/server/semantic";
import catalogFile from "../catalog/real/catalog.json";
import signalsFile from "../catalog/real/signals.json";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const RUNS = Number(opt("runs", "100"));
const OUT = path.resolve(opt("out", "docs/discovery/compare.md"));
const NOW = Date.parse("2026-12-19T12:00:00Z");

const movies = (catalogFile as { movies: Movie[] }).movies;
const version = (catalogFile as { version: string }).version;
const raw = (signalsFile as { films: Record<string, RawSignal> }).films;
const signalsStd = computeSignals(movies, raw, "standard");
const signalsLight = computeSignals(movies, raw, "light");
const semantic = loadSemanticIndex(version, false);

const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });

// The most crowded franchise cell, chosen from data so the scenario isn't hand-picked.
function franchiseCell(): RoomSettings {
  const byF = new Map<string, Movie[]>();
  for (const m of movies) if (m.franchise) byF.set(m.franchise, [...(byF.get(m.franchise) ?? []), m]);
  const [, films] = [...byF].sort((a, b) => b[1].length - a[1].length)[0];
  const genre = films[0].genres[0];
  return s({ languages: [films[0].language!], genres: [genre], maxRuntime: 150 });
}

const SCENARIOS: { name: string; settings: RoomSettings; round2?: boolean }[] = [
  { name: "Defaults", settings: s({}), round2: true },
  { name: "Surprise us, English", settings: s({ languages: ["en"] }) },
  { name: "English comedy", settings: s({ languages: ["en"], genres: ["comedy"], mood: "laugh" }) },
  {
    name: "English comedy, ≤ 2 h",
    settings: s({ languages: ["en"], genres: ["comedy"], mood: "laugh", maxRuntime: 120 }),
  },
  {
    name: "Hindi comedy",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh" }),
    round2: true,
  },
  {
    name: "Hindi comedy, ≤ 2 h",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh", maxRuntime: 120 }),
  },
  { name: "Hindi, ≤ 100 min", settings: s({ languages: ["hi"], maxRuntime: 100 }) },
  {
    name: "Hindi comedy, ≤ 100 min",
    settings: s({ languages: ["hi"], genres: ["comedy"], maxRuntime: 100 }),
  },
  { name: "Feel-good, no horror", settings: s({ mood: "feelgood", avoidGenres: ["horror"] }) },
  {
    name: "Thriller, no horror",
    settings: s({ genres: ["thriller"], mood: "thrill", avoidGenres: ["horror"] }),
  },
  { name: "Largest franchise cell", settings: franchiseCell() },
];

interface Variant {
  label: string;
  policy: DeckPolicy;
  signals: Map<string, FilmSignal>;
}
const VARIANTS: Variant[] = [
  { label: "A (current)", policy: "a", signals: signalsStd },
  { label: "B (m = median)", policy: "b", signals: signalsStd },
  { label: "B (m = ¼ median)", policy: "b", signals: signalsLight },
  { label: semantic ? "C (semantic)" : "C (no index → B)", policy: "c", signals: signalsStd },
];

const isHit = (sig: Map<string, FilmSignal>, id: string) => (sig.get(id)?.exposure ?? 0) >= HIT_EXPOSURE;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;

function measure(v: Variant, settings: RoomSettings, round2: boolean) {
  const decks: Movie[][] = [];
  const times: number[] = [];
  let fallback = 0;
  for (let i = 0; i < RUNS; i++) {
    const seed = `room-${i}`;
    let exclude = new Set<string>();
    if (round2) {
      const first = buildDeckDetailed(movies, settings, `${seed}:1`, exclude, NOW, 10, {
        policy: v.policy,
        signals: v.signals,
        semantic,
      });
      exclude = new Set(first.deck.map((m) => m.id));
    }
    const t0 = performance.now();
    const b = buildDeckDetailed(movies, settings, `${seed}:${round2 ? 2 : 1}`, exclude, NOW, 10, {
      policy: v.policy,
      signals: v.signals,
      semantic,
    });
    times.push(performance.now() - t0);
    if (b.fallback) fallback++;
    decks.push(b.deck);
  }
  const pool = eligibleMovies(movies, settings, new Set(), NOW);
  // Exposure is judged with the same (standard) signals for every variant, so numbers compare.
  const slots = decks.flat();
  const hitShare = mean(slots.map((m) => (isHit(signalsStd, m.id) ? 1 : 0)));
  const first3 = mean(decks.flatMap((d) => d.slice(0, 3).map((m) => (isHit(signalsStd, m.id) ? 1 : 0))));
  const quality = mean(slots.map((m) => signalsStd.get(m.id)?.quality ?? 0.5));
  const exposure = mean(slots.map((m) => signalsStd.get(m.id)?.exposure ?? 0.5));
  const unique = new Set(slots.map((m) => m.id)).size;
  let overlap = 0;
  let pairs = 0;
  for (let i = 0; i < decks.length; i++) {
    for (let j = i + 1; j < Math.min(decks.length, i + 21); j++) {
      const a = new Set(decks[i].map((m) => m.id));
      const inter = decks[j].filter((m) => a.has(m.id)).length;
      const union = a.size + decks[j].length - inter;
      overlap += union ? inter / union : 0;
      pairs++;
    }
  }
  const collisions = mean(
    decks.map((d) => {
      const c = new Map<string, number>();
      d.forEach((m) => m.franchise && c.set(m.franchise, (c.get(m.franchise) ?? 0) + 1));
      return [...c.values()].filter((n) => n > 1).length;
    }),
  );
  const moodFit = settings.mood ? mean(slots.map((m) => (m.moods.includes(settings.mood!) ? 1 : 0))) : null;
  return {
    poolSize: pool.length,
    poolHitShare: mean(pool.map((m) => (isHit(signalsStd, m.id) ? 1 : 0))),
    returned: mean(decks.map((d) => d.length)),
    unique,
    hitShare,
    first3,
    quality,
    exposure,
    overlap: pairs ? overlap / pairs : 0,
    collisions,
    moodFit,
    ms: mean(times),
    fallback,
  };
}

const lines: string[] = [];
const say = (l = "") => {
  lines.push(l);
  console.log(l);
};
say(`# Deck comparison: A vs B vs C`);
say();
say(
  `Real catalogue ${version} (${movies.length} films), ${RUNS} seeded rooms per row, same seeds for every policy. ` +
    `Generated ${new Date().toISOString().slice(0, 10)} by \`npm run decks:compare\`. Synthetic decks, no votes: ` +
    `this measures what each policy *deals*, not what groups choose.`,
);
say();
say(
  `**Hits** = share of dealt cards in the most exposed tenth of their language and era (TMDB vote count and popularity, ` +
    `a weak proxy for "already seen"). **First 3** = hits among the first three cards. **Exposure** = mean exposure percentile (50% = a random catalogue film). **Quality** = mean shrunk-rating ` +
    `percentile. **Overlap** = mean Jaccard overlap between independent rooms' decks. **Collisions** = same-franchise ` +
    `pairs per deck. Selector time is local, on a MacBook, not real-user latency.`,
);
say();
for (const sc of SCENARIOS) {
  const results = VARIANTS.map((v) => ({ v, r: measure(v, sc.settings, false) }));
  const r0 = results[0].r;
  say(`## ${sc.name}`);
  say();
  say(
    `Eligible pool ${r0.poolSize}; ${pct(r0.poolHitShare)} of the pool are hits.` +
      (r0.poolSize < 10
        ? ` **Catalogue limitation:** fewer than ten films fit, so every policy deals the same pool.`
        : ""),
  );
  say();
  say(
    `| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |`,
  );
  say(`|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const { v, r } of results) {
    say(
      `| ${v.label}${r.fallback ? ` (fallback ×${r.fallback})` : ""} | ${r.returned.toFixed(1)} | ${r.unique} | ${pct(r.hitShare)} | ${pct(r.first3)} | ${pct(r.exposure)} | ${pct(r.quality)} | ${pct(r.overlap)} | ${r.collisions.toFixed(2)} | ${r.moodFit === null ? "–" : pct(r.moodFit)} | ${r.ms.toFixed(2)} |`,
    );
  }
  if (sc.round2) {
    say();
    say(`Second round (first deck excluded):`);
    say();
    say(`| Policy | Cards | Hits | First 3 hits | Exposure | Quality |`);
    say(`|---|---|---|---|---|---|`);
    for (const v of VARIANTS) {
      const r = measure(v, sc.settings, true);
      say(
        `| ${v.label} | ${r.returned.toFixed(1)} | ${pct(r.hitShare)} | ${pct(r.first3)} | ${pct(r.exposure)} | ${pct(r.quality)} |`,
      );
    }
  }
  say();
}

// Catalogue composition: where would less familiar, well-rated films come from?
const census = (signalsFile as { censusOutsideCatalogue?: Record<string, Record<string, number>> })
  .censusOutsideCatalogue;
say(`## Catalogue composition`);
say();
for (const lang of ["hi", "en"]) {
  const films = movies.filter((m) => m.language === lang);
  const byGenre = new Map<string, number>();
  for (const m of films) for (const g of m.genres) byGenre.set(g, (byGenre.get(g) ?? 0) + 1);
  const outside = census?.[lang] ?? {};
  const cells = [...byGenre].sort((a, b) => b[1] - a[1]);
  say(
    `**${lang === "hi" ? "Hindi" : "English"}**: ${films.length} films in the catalogue. ` +
      `${outside._total ?? 0} more well-rated films (≥ 50 votes, ≥ 6.5) exist on TMDB within the next ${lang === "hi" ? "1,500" : "3,000"} by vote count.`,
  );
  say();
  say(`| Genre | In catalogue | Well-rated, not carried |`);
  say(`|---|---|---|`);
  for (const [g, n] of cells) say(`| ${g} | ${n} | ${outside[g] ?? 0} |`);
  say();
}

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, lines.join("\n") + "\n");
console.error(`\nWrote ${path.relative(process.cwd(), OUT)}`);
