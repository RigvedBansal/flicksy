/**
 * One diagnostic command for today's recommendation work (Flicksy-Recs-Today.md stages 0, 1 and 4).
 *
 *   npm run recs:compare                       # real catalogue, 100 paired seeds per room
 *   npm run recs:compare -- --runs 300
 *   npm run recs:compare -- --catalog demo     # fictional catalogue (anyone may read the output)
 *
 * Every variant sees the same immutable catalogue snapshot, the same filters, group size and seeds.
 * Output is aggregate numbers plus decks shown as opaque ids (#3fa9c1 = first characters of a hash
 * of the film id). No titles, synopses or genres per film: the real catalogue holds TMDB data, which
 * may not be used with AI systems (D-014). `npm run recs:blind` writes the titled version for a
 * human, to a git-ignored file.
 *
 * Writes docs/recs/compare.md (or --out). Synthetic decks, no votes: this measures what each
 * variant deals, not what groups choose. Exposure is a proxy for "already seen", nothing more.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type Genre,
  type Movie,
  type RoomSettings,
} from "../src/lib/types";
import {
  buildDeckDetailed,
  describeLimit,
  eligibleMovies,
  type DeckBuild,
  type DeckPolicy,
} from "../src/server/deck";
import { computeSignals, type FilmSignal, type RawSignal } from "../src/server/signals";
import { OBVIOUS } from "../src/server/recs";
import { acceptTagIndex, type TagIndex } from "../src/server/tags";
import realCatalog from "../catalog/real/catalog.json";
import demoCatalog from "../catalog/demo-catalog.json";
import signalsFile from "../catalog/real/signals.json";
import discoveredFile from "../catalog/real/discovered.json";
import realTags from "../catalog/real/tags.json";
import demoTags from "../catalog/tags-demo.json";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const RUNS = Number(opt("runs", "100"));
const DEMO = opt("catalog", "real") === "demo";
const OUT = path.resolve(opt("out", DEMO ? "docs/recs/compare-demo.md" : "docs/recs/compare.md"));
const NOW = Date.parse("2026-12-19T12:00:00Z");

const catalogFile = (DEMO ? demoCatalog : realCatalog) as { version: string; movies: Movie[] };
const movies = catalogFile.movies;
const version = catalogFile.version;
const raw = DEMO ? {} : (signalsFile as { films: Record<string, RawSignal> }).films;
const signals = computeSignals(movies, raw, "standard");
const signalsLight = computeSignals(movies, raw, "light");
const byId = new Map(movies.map((m) => [m.id, m]));
const tags: TagIndex | null = acceptTagIndex(DEMO ? demoTags : realTags, { version, byId });

/** Opaque reference for a film: never its title or slug. */
const ref = (id: string) => `#${createHash("sha1").update(id).digest("hex").slice(0, 6)}`;
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });

interface Scenario {
  name: string;
  settings: RoomSettings;
  group: number;
  retry?: boolean;
  show?: boolean;
}
const SCENARIOS: Scenario[] = [
  { name: "Defaults, 2 people", settings: s({}), group: 2 },
  { name: "Defaults, 5 people", settings: s({}), group: 5 },
  {
    name: "English comedy after exams, 5 people",
    settings: s({ languages: ["en"], genres: ["comedy"], mood: "laugh" }),
    group: 5,
    show: true,
  },
  {
    name: "Hindi comedy, any length, 5 people",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh" }),
    group: 5,
    show: true,
  },
  {
    name: "Hindi comedy, up to 2 h, 5 people",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh", maxRuntime: 120 }),
    group: 5,
  },
  {
    name: "Hindi comedy, up to 1 h 40, 4 people",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh", maxRuntime: 100 }),
    group: 4,
  },
  {
    name: "Thriller, no horror, 3 people",
    settings: s({ genres: ["thriller"], mood: "thrill", avoidGenres: ["horror"] }),
    group: 3,
  },
  {
    name: "Hindi + English, 6 people, with a fresh retry",
    settings: s({ languages: ["en", "hi"] }),
    group: 6,
    retry: true,
  },
  {
    name: "English comedy, Skip the obvious ones, 5 people",
    settings: s({ languages: ["en"], genres: ["comedy"], mood: "laugh", skipObvious: true }),
    group: 5,
  },
  {
    name: "Hindi comedy, Skip the obvious ones, 5 people",
    settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh", skipObvious: true }),
    group: 5,
  },
];

interface Variant {
  key: string;
  label: string;
  policy: DeckPolicy;
  signals: Map<string, FilmSignal>;
}
const VARIANTS: Variant[] = [
  { key: "A", label: "A · current (policy b)", policy: "b", signals },
  { key: "B", label: "B · new (policy d)", policy: "d", signals },
  { key: "B¼", label: "B, weaker prior (m = ¼ median)", policy: "d", signals: signalsLight },
  {
    key: "C",
    label: tags ? "C · d + local tags (policy e)" : "C · no tag artifact → runs as B",
    policy: "e",
    signals,
  },
];

const build = (v: Variant, sc: Scenario, seed: string, exclude = new Set<string>()): DeckBuild =>
  buildDeckDetailed(movies, sc.settings, seed, exclude, NOW, 10, {
    policy: v.policy,
    signals: v.signals,
    groupSize: sc.group,
    tags,
  });

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const exp = (id: string) => signals.get(id)?.exposure ?? 0.5;
/** Films from TMDB's most-voted 500 Hindi / 1,000 English (D-015). Hand-picked films count as such. */
const deepIds = new Set(
  (discoveredFile as { films: { tmdbId: number; source: string }[] }).films
    .filter((f) => f.source === "deep")
    .map((f) => `tmdb-${f.tmdbId}`),
);
const mostVoted = (id: string) => !DEMO && !deepIds.has(id);
const qual = (id: string) => signals.get(id)?.quality ?? 0.5;

/** "Strong" fit: the film's first genre is one the host asked for (or its first mood is the mood). */
function strongFit(m: Movie, st: RoomSettings): boolean | null {
  const x = normalizeSettings(st);
  if (x.genres.length) return x.genres.includes(m.genres[0]);
  if (x.mood) return m.moods[0] === x.mood;
  return null;
}
const CLASH: Record<string, Genre[]> = {
  laugh: ["horror"],
  feelgood: ["horror", "thriller", "crime"],
  thrill: ["family", "animation", "musical"],
  scare: ["family", "animation", "musical"],
  think: [],
};
const clashes = (m: Movie, st: RoomSettings) =>
  st.mood ? m.genres.some((g) => CLASH[st.mood!].includes(g)) : false;
/** A film's "interpretation": its genres other than the requested ones. */
const facet = (m: Movie, st: RoomSettings) =>
  m.genres
    .filter((g) => !st.genres.includes(g))
    .sort()
    .join("+") || "pure";

function measure(v: Variant, sc: Scenario) {
  const decks: Movie[][] = [];
  const times: number[] = [];
  let fallback = 0;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    const b = build(v, sc, `room-${i}:1`);
    times.push(performance.now() - t0);
    if (b.fallback) fallback++;
    decks.push(b.deck);
  }
  const slots = decks.flat();
  const freq = new Map<string, number>();
  const freq3 = new Map<string, number>();
  decks.forEach((d) => {
    d.forEach((m) => freq.set(m.id, (freq.get(m.id) ?? 0) + 1));
    d.slice(0, 3).forEach((m) => freq3.set(m.id, (freq3.get(m.id) ?? 0) + 1));
  });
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
  const strong = slots.map((m) => strongFit(m, sc.settings)).filter((x): x is boolean => x !== null);
  const sortedT = [...times].sort((a, b) => a - b);
  return {
    pool: eligibleMovies(movies, sc.settings, new Set(), NOW).length,
    cards: mean(decks.map((d) => d.length)),
    distinct: new Set(slots.map((m) => m.id)).size,
    exp3: mean(decks.flatMap((d) => d.slice(0, 3).map((m) => exp(m.id)))),
    expAll: mean(slots.map((m) => exp(m.id))),
    obvious: mean(slots.map((m) => (exp(m.id) >= OBVIOUS ? 1 : 0))),
    obvious3: mean(decks.flatMap((d) => d.slice(0, 3).map((m) => (exp(m.id) >= OBVIOUS ? 1 : 0)))),
    quality: mean(slots.map((m) => qual(m.id))),
    obscure: mean(slots.map((m) => (signals.get(m.id)?.known && exp(m.id) < 0.2 ? 1 : 0))),
    topSet: mean(slots.map((m) => (mostVoted(m.id) ? 1 : 0))),
    strong: strong.length ? mean(strong.map((x) => (x ? 1 : 0))) : null,
    clash: mean(decks.map((d) => d.filter((m) => clashes(m, sc.settings)).length)),
    facets: mean(decks.map((d) => new Set(d.map((m) => facet(m, sc.settings))).size)),
    overlap: pairs ? overlap / pairs : 0,
    top: decks.length ? Math.max(0, ...freq.values()) / decks.length : 0,
    top3: decks.length ? Math.max(0, ...freq3.values()) / decks.length : 0,
    collisions: mean(
      decks.map((d) => {
        const c = new Map<string, number>();
        d.forEach((m) => m.franchise && c.set(m.franchise, (c.get(m.franchise) ?? 0) + 1));
        return [...c.values()].filter((n) => n > 1).length;
      }),
    ),
    ms: mean(times),
    p95: sortedT[Math.floor(0.95 * (sortedT.length - 1))] ?? 0,
    fallback,
  };
}

/** Round 2 excludes round 1; then keep retrying until the pool runs dry. */
function retryCheck(v: Variant, sc: Scenario) {
  let repeats = 0;
  const r2: Movie[][] = [];
  for (let i = 0; i < Math.min(RUNS, 30); i++) {
    const first = build(v, sc, `room-${i}:1`).deck;
    const ex = new Set(first.map((m) => m.id));
    const second = build(v, sc, `room-${i}:2`, ex).deck;
    repeats += second.filter((m) => ex.has(m.id)).length;
    r2.push(second);
  }
  return { repeats, exp: mean(r2.flat().map((m) => exp(m.id))), cards: mean(r2.map((d) => d.length)) };
}
function exhaust(v: Variant, sc: Scenario) {
  const shown = new Set<string>();
  let rounds = 0;
  let repeats = 0;
  let last = 0;
  for (; rounds < 400; rounds++) {
    const d = build(v, sc, `exhaust:${rounds + 1}`, shown).deck;
    if (!d.length) break;
    repeats += d.filter((m) => shown.has(m.id)).length;
    d.forEach((m) => shown.add(m.id));
    last = d.length;
  }
  return { rounds, repeats, last, shown: shown.size };
}

/** Counts after each hard filter, in the order deck.ts applies them. */
function funnel(st: RoomSettings) {
  const x = normalizeSettings(st);
  const steps: [string, (m: Movie) => boolean][] = [
    ["catalogue", () => true],
    ["original language", (m) => !x.languages.length || (!!m.language && x.languages.includes(m.language))],
    ["runtime", (m) => x.maxRuntime === null || (m.runtime !== null && m.runtime <= x.maxRuntime)],
    ["requested genre", (m) => !x.genres.length || m.genres.some((g) => x.genres.includes(g))],
    ["ruled-out genre", (m) => !m.genres.some((g) => x.avoidGenres.includes(g))],
  ];
  let pool = movies;
  return steps.map(([label, f]) => {
    pool = pool.filter(f);
    return `${label} ${pool.length}`;
  });
}

const lines: string[] = [];
const say = (l = "") => {
  lines.push(l);
  console.log(l);
};

say(`# Recommendation comparison: A (current) vs B (new) vs C (B + local tags)`);
say();
say(
  `${DEMO ? "Fictional demo" : "Real"} catalogue \`${version}\` (${movies.length} films), signals for ` +
    `${[...signals.values()].filter((x) => x.known).length}, local tags for ${tags ? Object.keys(tags.films).length : 0}. ` +
    `${RUNS} paired seeds per room, identical for every variant. Generated by \`npm run recs:compare\`` +
    `${DEMO ? " -- --catalog demo" : ""}. Synthetic decks, no votes.`,
);
say();
say(
  "**Exposure** is the film's percentile of TMDB votes and popularity within its language and era (50% = a typical " +
    'catalogue film), a rough stand-in for "people have heard of it". **Obvious** = share of cards in the top tenth. ' +
    "**Very obscure** = share in the bottom fifth. **Most-voted set** = share from TMDB's 500 most-voted Hindi or 1,000 " +
    "most-voted English films (the catalogue before D-019). " +
    "**Strong fit** = the film's first genre is the requested one. **Clash** = cards per deck with a genre that clearly " +
    "contradicts the mood (horror for a comedy night). **Angles** = distinct secondary-genre combinations per deck. " +
    "**Overlap** = mean Jaccard overlap between two independent rooms' decks. **Top title** = share of rooms dealing the " +
    "single most frequent film (first three cards in brackets). **Collisions** = same-franchise pairs per deck. " +
    "Times are local selector runs on a MacBook Air.",
);
say();

const shownDecks: string[] = [];
for (const sc of SCENARIOS) {
  const results = VARIANTS.map((v) => ({ v, r: measure(v, sc) }));
  const r0 = results[0].r;
  say(`## ${sc.name}`);
  say();
  say(
    `Funnel: ${funnel(sc.settings).join(" → ")}. Eligible **${r0.pool}**` +
      (r0.pool < 5
        ? `: fewer than five, so no round can start. The host sees "${describeLimit(movies, sc.settings, new Set(), NOW).message}"` +
          ` and a one-tap preview: ${(() => {
            const sg = describeLimit(movies, sc.settings, new Set(), NOW).suggestion;
            return sg ? `"${sg.label}" → ${sg.count} films` : "none";
          })()}. Nothing changes until they tap it.`
        : r0.pool < 10
          ? `: every variant deals the same ${r0.pool} films.`
          : "."),
  );
  say();
  say(
    `| Variant | Cards | Distinct dealt | Exposure, first 3 / all | Obvious, first 3 / all | Very obscure | Most-voted set | Quality | Strong fit | Clash | Angles | Overlap | Top title | Collisions | ms (p95) |`,
  );
  say(`|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const { v, r } of results) {
    say(
      `| ${v.label}${r.fallback && v.policy === "e" ? "" : ""} | ${r.cards.toFixed(1)} | ${r.distinct} of ${r.pool} | ` +
        `${pct(r.exp3)} / ${pct(r.expAll)} | ${pct(r.obvious3)} / ${pct(r.obvious)} | ${pct(r.obscure)} | ${pct(r.topSet)} | ${pct(r.quality)} | ` +
        `${r.strong === null ? "–" : pct(r.strong)} | ${r.clash.toFixed(2)} | ${r.facets.toFixed(1)} | ${pct(r.overlap)} | ` +
        `${pct(r.top)} (${pct(r.top3)}) | ${r.collisions.toFixed(2)} | ${r.ms.toFixed(2)} (${r.p95.toFixed(2)}) |`,
    );
  }
  if (sc.retry) {
    say();
    say(`Fresh retry (round two excludes round one, 30 rooms) and exhaustion (keep retrying one room):`);
    say();
    say(
      `| Variant | Repeats in round 2 | Round 2 cards | Round 2 exposure | Rounds until dry | Repeats overall |`,
    );
    say(`|---|---|---|---|---|---|`);
    for (const v of VARIANTS.slice(0, 2)) {
      const r = retryCheck(v, sc);
      const narrow: Scenario = { ...sc, settings: SCENARIOS[4].settings };
      const e = exhaust(v, narrow);
      say(
        `| ${v.label} | ${r.repeats} | ${r.cards.toFixed(1)} | ${pct(r.exp)} | ${e.rounds} on "${SCENARIOS[4].name}" (last deck ${e.last}) | ${e.repeats} |`,
      );
    }
  }
  say();
  if (sc.show) {
    const seed = "room-0:1";
    const a = build(VARIANTS[0], sc, seed);
    const b = build(VARIANTS[1], sc, seed);
    const inB = new Set(b.deck.map((m) => m.id));
    const inA = new Set(a.deck.map((m) => m.id));
    const out: string[] = [];
    out.push(`### ${sc.name}: one real room, seed \`${seed}\``);
    out.push("");
    out.push(
      "Opaque ids only. **exp** = exposure percentile, **q** = quality percentile, **fit** = first genre requested (✓) or " +
        "further down (·). Films marked ⇄ appear in only one of the two decks.",
    );
    out.push("");
    out.push(`| # | A · current | B · new | B's reason |`);
    out.push(`|---|---|---|---|`);
    const cell = (m: Movie | undefined, other: Set<string>) =>
      m
        ? `${other.has(m.id) ? "" : "⇄ "}${ref(m.id)} exp ${pct(exp(m.id))} q ${pct(qual(m.id))} ${strongFit(m, sc.settings) ? "✓" : "·"}`
        : "";
    for (let i = 0; i < Math.max(a.deck.length, b.deck.length); i++) {
      out.push(
        `| ${i + 1} | ${cell(a.deck[i], inB)} | ${cell(b.deck[i], inA)} | ${b.slots[i]?.reason ?? ""} |`,
      );
    }
    const dropped = a.deck.filter((m) => !inB.has(m.id));
    const added = b.deck.filter((m) => !inA.has(m.id));
    out.push("");
    out.push(
      `Swapped ${dropped.length} of ${a.deck.length}. Dropped from A: mean exposure ${pct(mean(dropped.map((m) => exp(m.id))))}, ` +
        `obvious ${dropped.filter((m) => exp(m.id) >= OBVIOUS).length}, strong fit ${dropped.filter((m) => strongFit(m, sc.settings)).length}. ` +
        `Added by B: mean exposure ${pct(mean(added.map((m) => exp(m.id))))}, obvious ${added.filter((m) => exp(m.id) >= OBVIOUS).length}, ` +
        `strong fit ${added.filter((m) => strongFit(m, sc.settings)).length}, mean quality ${pct(mean(added.map((m) => qual(m.id))))} ` +
        `(dropped: ${pct(mean(dropped.map((m) => qual(m.id))))}).`,
    );
    out.push("");
    shownDecks.push(...out);
  }
}
say(`## Example decks`);
say();
shownDecks.forEach((l) => say(l));

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, lines.join("\n") + "\n");
console.error(`\nWrote ${path.relative(process.cwd(), OUT)}`);
