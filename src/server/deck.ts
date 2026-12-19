import { ERAS, normalizeSettings, type DeckLimit, type Movie, type RoomSettings } from "@/lib/types";
import { isAvailabilityFresh } from "./catalog";
import { signalOf, type FilmSignal } from "./signals";
import { semanticOf, type SemanticIndex } from "./semantic";
import { selectDeck, type Cue, type ScoreParts } from "./recs";
import type { TagIndex } from "./tags";

export const DECK_SIZE = 10;
export const MIN_DECK = 5;
export const MAX_PER_FRANCHISE = 2;

/** Deterministic PRNG so the same room seed and round always give the same deck. */
function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type FilterKey =
  "languages" | "maxRuntime" | "services" | "genres" | "avoidGenres" | "eras" | "previous";

/** Hard filters. Unknown values never pass a filter that is switched on. */
export function passes(
  m: Movie,
  raw: RoomSettings,
  exclude: Set<string>,
  now: number,
  skip?: FilterKey,
): boolean {
  const s = normalizeSettings(raw);
  if (skip !== "previous" && exclude.has(m.id)) return false;
  if (skip !== "languages" && s.languages.length > 0) {
    if (!m.language || !s.languages.includes(m.language)) return false;
  }
  if (skip !== "maxRuntime" && s.maxRuntime !== null) {
    if (m.runtime === null || m.runtime > s.maxRuntime) return false;
  }
  if (skip !== "genres" && s.genres.length > 0) {
    if (!m.genres.some((g) => s.genres.includes(g))) return false;
  }
  if (skip !== "avoidGenres" && s.avoidGenres.length > 0) {
    if (m.genres.some((g) => s.avoidGenres.includes(g))) return false;
  }
  if (skip !== "eras" && s.eras.length > 0) {
    const y = m.year;
    if (y === null || !s.eras.some((e) => y >= ERAS[e].from && y <= ERAS[e].to)) return false;
  }
  if (skip !== "services" && s.services.length > 0) {
    const ok = m.availability.some(
      (a) => a.kind === "subscription" && s.services.includes(a.service) && isAvailabilityFresh(a, now),
    );
    if (!ok) return false;
  }
  return true;
}

export function eligibleMovies(
  movies: Movie[],
  s: RoomSettings,
  exclude: Set<string>,
  now: number,
  skip?: FilterKey,
): Movie[] {
  // Deduplicate by stable id before counting: a repeated record must never count twice.
  const seen = new Set<string>();
  return movies.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return passes(m, s, exclude, now, skip);
  });
}

const FILTER_WORDS: Record<FilterKey, string> = {
  languages: "language",
  maxRuntime: "maximum runtime",
  services: "streaming services",
  genres: "the genres you picked",
  avoidGenres: "the genres you ruled out",
  eras: "release years",
  previous: "films you already rated in this room",
};

/** Cards a round would deal for a pool of this size: 0 below MIN_DECK, else up to DECK_SIZE. */
export const playableCount = (eligible: number) => (eligible < MIN_DECK ? 0 : Math.min(eligible, DECK_SIZE));

const RUNTIME_STEPS = [100, 120, 150];
const runtimeLabel = (m: number | null) =>
  m === null ? "Any length" : m === 150 ? "Up to 2½ h" : m === 120 ? "Up to 2 h" : "Up to 1 h 40";

/**
 * Candidate one-step relaxations, smallest first. Each is shown to the host as a preview they can
 * apply or ignore. Nothing here is ever applied silently.
 */
function relaxations(s: RoomSettings): { cost: number; label: string; settings: RoomSettings }[] {
  const out: { cost: number; label: string; settings: RoomSettings }[] = [];
  if (s.maxRuntime !== null) {
    const next = RUNTIME_STEPS.find((r) => r > s.maxRuntime!) ?? null;
    out.push({ cost: 1, label: runtimeLabel(next), settings: { ...s, maxRuntime: next } });
    if (next !== null) out.push({ cost: 2, label: "Any length", settings: { ...s, maxRuntime: null } });
  }
  for (const g of s.avoidGenres) {
    out.push({
      cost: 1,
      label: `Allow ${g}`,
      settings: { ...s, avoidGenres: s.avoidGenres.filter((x) => x !== g) },
    });
  }
  if (s.genres.length) {
    out.push({ cost: 2, label: "Any genre", settings: { ...s, genres: [] } });
  }
  if (s.eras.length) out.push({ cost: 2, label: "Any year", settings: { ...s, eras: [] } });
  if (s.services.length) out.push({ cost: 3, label: "Any service", settings: { ...s, services: [] } });
  if (s.languages.length) out.push({ cost: 3, label: "Any language", settings: { ...s, languages: [] } });
  return out;
}

/** Explains how many films the current settings allow, what a round would deal and what limits it. */
export function describeLimit(
  movies: Movie[],
  raw: RoomSettings,
  exclude: Set<string>,
  now: number,
): DeckLimit {
  const s = normalizeSettings(raw);
  const eligibleCount = eligibleMovies(movies, s, exclude, now).length;
  const playable = playableCount(eligibleCount);
  if (eligibleCount >= MIN_DECK) {
    return {
      eligibleCount,
      filter: null,
      withoutFilter: null,
      playable,
      ready: true,
      suggestion: null,
      message: `${playable} film${playable === 1 ? "" : "s"} ready`,
    };
  }
  const active: FilterKey[] = [];
  if (s.languages.length) active.push("languages");
  if (s.maxRuntime !== null) active.push("maxRuntime");
  if (s.services.length) active.push("services");
  if (s.genres.length) active.push("genres");
  if (s.avoidGenres.length) active.push("avoidGenres");
  if (s.eras.length) active.push("eras");
  if (exclude.size) active.push("previous");
  let best: { filter: FilterKey; count: number } | null = null;
  for (const f of active) {
    const count = eligibleMovies(movies, s, exclude, now, f).length;
    if (!best || count > best.count) best = { filter: f, count };
  }
  // Smallest change that reaches a playable deck; ties go to the larger pool.
  let pick: { label: string; settings: RoomSettings; count: number; cost: number } | null = null;
  for (const r of relaxations(s)) {
    const count = eligibleMovies(movies, r.settings, exclude, now).length;
    if (count < MIN_DECK) continue;
    if (!pick || r.cost < pick.cost || (r.cost === pick.cost && count > pick.count)) pick = { ...r, count };
  }
  const suggestion = pick ? { label: pick.label, settings: pick.settings, count: pick.count } : null;
  const only =
    eligibleCount === 0
      ? "No films match"
      : `Only ${eligibleCount} film${eligibleCount === 1 ? " matches" : "s match"}`;
  const need = `A round needs at least ${MIN_DECK}.`;
  const common = { eligibleCount, playable: 0, ready: false, suggestion };
  if (best?.filter === "previous" && !suggestion) {
    return {
      ...common,
      filter: "previous",
      withoutFilter: null,
      message: `${only} that you haven't already rated. ${need} Change a filter or end the room.`,
    };
  }
  if (best && best.filter !== "previous" && best.count > eligibleCount) {
    return {
      ...common,
      filter: best.filter,
      withoutFilter: best.count,
      message: `${only}. ${need} The tightest filter is ${FILTER_WORDS[best.filter]}.`,
    };
  }
  return { ...common, filter: null, withoutFilter: null, message: `${only}. ${need} Try different filters.` };
}

const decade = (m: Movie) => (m.year === null ? "unknown" : String(Math.floor(m.year / 10)));

/**
 * Builds the shared deck: hard filters first, mood matches preferred, then a
 * seeded spread across genres and decades, at most two per franchise where possible.
 * Returns an empty deck when fewer than MIN_DECK films qualify.
 */
export function buildDeckA(
  movies: Movie[],
  s: RoomSettings,
  seed: string,
  exclude: Set<string>,
  now: number,
  size = DECK_SIZE,
): Movie[] {
  const pool = eligibleMovies(movies, s, exclude, now);
  if (pool.length < MIN_DECK) return [];

  const rand = seededRandom(seed);
  // Seeded shuffle (Fisher-Yates) on a stable base order.
  const shuffled = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const picked: Movie[] = [];
  const genreCount = new Map<string, number>();
  const decadeCount = new Map<string, number>();
  const franchiseCount = new Map<string, number>();
  const remaining = shuffled.map((m, idx) => ({ m, idx }));

  const pick = (allowFranchiseOverflow: boolean) => {
    let bestI = -1;
    let bestScore = Infinity;
    remaining.forEach(({ m, idx }, i) => {
      if (
        !allowFranchiseOverflow &&
        m.franchise &&
        (franchiseCount.get(m.franchise) ?? 0) >= MAX_PER_FRANCHISE
      )
        return;
      const moodTier = s.mood && !m.moods.includes(s.mood) ? 1 : 0;
      const genrePenalty =
        m.genres.reduce((acc, g) => acc + (genreCount.get(g) ?? 0), 0) / Math.max(1, m.genres.length);
      const decadePenalty = decadeCount.get(decade(m)) ?? 0;
      const score = moodTier * 1000 + genrePenalty * 3 + decadePenalty * 2 + idx / 1000;
      if (score < bestScore) {
        bestScore = score;
        bestI = i;
      }
    });
    if (bestI === -1) return false;
    const [{ m }] = remaining.splice(bestI, 1);
    picked.push(m);
    m.genres.forEach((g) => genreCount.set(g, (genreCount.get(g) ?? 0) + 1));
    decadeCount.set(decade(m), (decadeCount.get(decade(m)) ?? 0) + 1);
    if (m.franchise) franchiseCount.set(m.franchise, (franchiseCount.get(m.franchise) ?? 0) + 1);
    return true;
  };

  while (picked.length < size && remaining.length > 0) {
    if (!pick(false) && !pick(true)) break;
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Deck policies (Flicksy-Next.md §3–4, DECISIONS.md D-018)
//
// A: the original selector above, unchanged (uniform seeded sample + spread).
// B: discovery baseline. Same hard filters, then relevance and shrunk quality, with a deliberate
//    exposure mix: at most two titles from the most exposed tenth, about two well-supported less
//    familiar ones, the rest from the middle. Hits are kept out of the first three cards.
// C: B plus offline semantic fit and a redundancy penalty, when a matching semantic index exists.
//    Otherwise C is exactly B.
// D: fit first, fewer obvious picks (src/server/recs.ts, D-022). Upper-tail exposure penalty that
//    grows with the group, slot-by-slot diversity, seeded near-tie sampling.
// E: D plus reviewed local tags (src/server/tags.ts). Without a valid tag artifact E is exactly D.
// ---------------------------------------------------------------------------

export const DECK_POLICIES = ["a", "b", "c", "d", "e"] as const;
export type DeckPolicy = (typeof DECK_POLICIES)[number];

/** The policy used when FLICKSY_DECK is unset or invalid (D-022). Roll back with FLICKSY_DECK=b. */
export const DEFAULT_DECK_POLICY: DeckPolicy = "d";

/** One server-side setting picks the policy: FLICKSY_DECK=a|b|c|d|e. Default d. */
export function activeDeckPolicy(env: string | undefined = process.env.FLICKSY_DECK): DeckPolicy {
  const v = (env ?? "").trim().toLowerCase();
  return (DECK_POLICIES as readonly string[]).includes(v) ? (v as DeckPolicy) : DEFAULT_DECK_POLICY;
}

/** Exposure percentile at or above which a film counts as a well-known hit. */
export const HIT_EXPOSURE = 0.9;
/** Exposure below which a film counts as less familiar. */
export const DISCOVERY_EXPOSURE = 0.4;
/** Less familiar films must also be well supported (quality percentile in their language). */
export const DISCOVERY_MIN_QUALITY = 0.4;
/** Below this quality a film is only used to backfill, never to meet a quota. */
export const JUNK_QUALITY = 0.15;
/** How much a film's estimated exposure counts against it (0..1 scale, like quality). */
export const FAMILIARITY_WEIGHT = 0.5;
/** Seeded noise so rooms sample among good candidates rather than all getting the same list. */
export const JITTER = 0.45;

export interface DeckOptions {
  policy?: DeckPolicy;
  signals?: Map<string, FilmSignal>;
  semantic?: SemanticIndex | null;
  /** Films the group liked but couldn't use because someone had seen them (private, this room only). */
  seeds?: Movie[];
  /** "Same mood, less obvious picks": no hits, more discovery. */
  rescue?: boolean;
  /** People in the round (policies D and E). */
  groupSize?: number;
  /** Reviewed tags (policy E). */
  tags?: TagIndex | null;
  /** Explicit cues for offline tests (policy E). */
  cues?: Cue[];
}

export interface DeckSlot {
  movie: Movie;
  band: "hit" | "middle" | "discovery" | "weak";
  reason: string;
  exposure: number;
  quality: number;
  /** Score components (policies D and E). Local traces only, never sent anywhere. */
  parts?: ScoreParts;
}

export interface DeckBuild {
  deck: Movie[];
  slots: DeckSlot[];
  policy: DeckPolicy;
  /** The policy that actually dealt: C without an index runs as B, E without tags as D. */
  ranAs: DeckPolicy;
  /** Why C ran as B or E as D, when it did. */
  fallback: string | null;
  poolSize: number;
}

const jaccard = (a: readonly string[], b: readonly string[]) => {
  if (!a.length && !b.length) return 0;
  const sa = new Set(a);
  const inter = b.filter((x) => sa.has(x)).length;
  return inter / (sa.size + b.length - inter);
};

/** Metadata similarity used by B for near-miss seeds: genres, moods, tags, language. 0..1. */
export function metaSimilarity(a: Movie, b: Movie): number {
  return (
    0.5 * jaccard(a.genres, b.genres) +
    0.2 * jaccard(a.moods, b.moods) +
    0.15 *
      jaccard(
        a.tags.map((t) => t.toLowerCase()),
        b.tags.map((t) => t.toLowerCase()),
      ) +
    0.15 * (a.language && a.language === b.language ? 1 : 0)
  );
}

export function buildDeck(
  movies: Movie[],
  s: RoomSettings,
  seed: string,
  exclude: Set<string>,
  now: number,
  size = DECK_SIZE,
  opts: DeckOptions = {},
): Movie[] {
  return buildDeckDetailed(movies, s, seed, exclude, now, size, opts).deck;
}

export function buildDeckDetailed(
  movies: Movie[],
  raw: RoomSettings,
  seed: string,
  exclude: Set<string>,
  now: number,
  size = DECK_SIZE,
  opts: DeckOptions = {},
): DeckBuild {
  const policy = opts.policy ?? "a";
  const pool = eligibleMovies(movies, raw, exclude, now);
  if (policy === "a") {
    const deck = buildDeckA(movies, raw, seed, exclude, now, size);
    const signals = opts.signals ?? new Map();
    return {
      deck,
      slots: deck.map((m) => {
        const sig = signalOf(signals, m.id);
        return { movie: m, band: bandOf(sig), reason: "A: seeded sample", ...sig };
      }),
      policy,
      ranAs: policy,
      fallback: null,
      poolSize: pool.length,
    };
  }
  if (pool.length < MIN_DECK)
    return { deck: [], slots: [], policy, ranAs: policy, fallback: null, poolSize: pool.length };
  if (policy === "d" || policy === "e") return buildDeckD(pool, raw, seed, size, policy, opts);

  const s = normalizeSettings(raw);
  const signals = opts.signals ?? new Map<string, FilmSignal>();
  let fallback: string | null = null;
  let semantic: SemanticIndex | null = null;
  if (policy === "c") {
    semantic = opts.semantic ?? null;
    if (!semantic) fallback = "no semantic index";
    else if (!pool.some((m) => semanticOf(semantic!, m.id))) {
      fallback = "semantic index has no vectors for this pool";
      semantic = null;
    }
  }

  const n = Math.min(size, pool.length);
  const hitCap = opts.rescue ? 0 : Math.round(n * 0.2);
  const discoveryTarget = Math.round(n * (opts.rescue ? 0.4 : 0.2));
  const rand = seededRandom(`${seed}:${policy}`);
  const seeds = (opts.seeds ?? []).slice(0, 5);

  // Relevance: mood as a preference, shrunk quality, a capped pull toward near-miss seeds,
  // then seeded jitter so rooms sample among good candidates instead of all getting the same list.
  const base = [...pool]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => {
      const sig = signalOf(signals, m.id);
      const moodFit = s.mood ? (m.moods.includes(s.mood) ? 1 : 0) : 0.5;
      const sem = semantic ? semanticOf(semantic, m.id) : null;
      const semFit = sem && s.mood ? (sem.moods[s.mood] ?? 0) : null;
      const seedPull = seeds.length
        ? Math.max(
            ...seeds.map((x) => (sem && semantic ? semanticSim(semantic, x.id, m.id) : metaSimilarity(x, m))),
          )
        : 0;
      // Quality works as a floor, not a race to the top: above the 75th percentile it stops adding,
      // because the best-rated films are mostly the most-seen ones. Familiarity counts against a film.
      const quality = Math.min(sig.quality, 0.75) / 0.75;
      const relevance =
        0.6 * moodFit +
        0.3 * quality -
        FAMILIARITY_WEIGHT * sig.exposure +
        (semFit !== null ? 0.25 * semFit : 0) +
        0.15 * Math.min(1, seedPull);
      return { m, sig, band: bandOf(sig), score: relevance + rand() * JITTER };
    });

  const slots: DeckSlot[] = [];
  const genreCount = new Map<string, number>();
  const decadeCount = new Map<string, number>();
  const franchiseCount = new Map<string, number>();
  const count = { hit: 0, middle: 0, discovery: 0, weak: 0 };
  const remaining = [...base];

  type Pass = { label: string; allow: (band: DeckSlot["band"]) => boolean; franchise: boolean };
  const passes: Pass[] = [
    {
      label: "quota",
      franchise: false,
      allow: (b) =>
        b === "hit"
          ? count.hit < hitCap
          : b === "discovery"
            ? count.discovery < discoveryTarget
            : b === "middle"
              ? count.middle + count.hit < n - discoveryTarget
              : false,
    },
    {
      label: "backfill: next strongest film",
      franchise: false,
      allow: (b) => b !== "weak" && (b !== "hit" || count.hit < hitCap),
    },
    { label: "backfill: more well-known films than planned", franchise: false, allow: (b) => b !== "weak" },
    { label: "backfill: weakly rated film", franchise: false, allow: () => true },
    { label: "backfill: franchise repeat", franchise: true, allow: () => true },
  ];

  while (slots.length < n && remaining.length) {
    let chosen = -1;
    let chosenPass = "";
    for (const pass of passes) {
      let best = -Infinity;
      remaining.forEach((c, i) => {
        if (!pass.allow(c.band)) return;
        if (!pass.franchise && c.m.franchise && (franchiseCount.get(c.m.franchise) ?? 0) >= MAX_PER_FRANCHISE)
          return;
        const genrePenalty =
          c.m.genres.reduce((a, g) => a + (genreCount.get(g) ?? 0), 0) / Math.max(1, c.m.genres.length);
        const decadePenalty = decadeCount.get(decade(c.m)) ?? 0;
        const redundancy =
          semantic && slots.length
            ? Math.max(...slots.map((x) => semanticSim(semantic!, x.movie.id, c.m.id)))
            : 0;
        const v = c.score - genrePenalty * 0.08 - decadePenalty * 0.05 - redundancy * 0.3;
        if (v > best) {
          best = v;
          chosen = i;
        }
      });
      if (chosen !== -1) {
        chosenPass = pass.label;
        break;
      }
    }
    if (chosen === -1) break;
    const [c] = remaining.splice(chosen, 1);
    count[c.band]++;
    c.m.genres.forEach((g) => genreCount.set(g, (genreCount.get(g) ?? 0) + 1));
    decadeCount.set(decade(c.m), (decadeCount.get(decade(c.m)) ?? 0) + 1);
    if (c.m.franchise) franchiseCount.set(c.m.franchise, (franchiseCount.get(c.m.franchise) ?? 0) + 1);
    slots.push({
      movie: c.m,
      band: c.band,
      reason: chosenPass === "quota" ? `${c.band} slot` : chosenPass,
      exposure: c.sig.exposure,
      quality: c.sig.quality,
    });
  }

  // Order: seeded, with well-known hits kept out of the first three cards where possible.
  const ordered = [...slots];
  for (let i = ordered.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  }
  const front = ordered.filter((x) => x.band !== "hit");
  const hits = ordered.filter((x) => x.band === "hit");
  const final = [...front.slice(0, 3), ...hits, ...front.slice(3)];
  // Spread hits through the rest instead of bunching them at card four.
  const head = final.slice(0, 3);
  const tail = final.slice(3);
  for (let i = tail.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [tail[i], tail[j]] = [tail[j], tail[i]];
  }
  const out = [...head, ...tail];
  return {
    deck: out.map((x) => x.movie),
    slots: out,
    policy,
    ranAs: fallback ? "b" : policy,
    fallback,
    poolSize: pool.length,
  };
}

function buildDeckD(
  pool: Movie[],
  raw: RoomSettings,
  seed: string,
  size: number,
  policy: "d" | "e",
  opts: DeckOptions,
): DeckBuild {
  const signals = opts.signals ?? new Map<string, FilmSignal>();
  let tags: TagIndex | null = null;
  let fallback: string | null = null;
  if (policy === "e") {
    tags = opts.tags ?? null;
    if (!tags) fallback = "no valid tag artifact";
    else if (!pool.some((m) => tags!.films[m.id])) {
      fallback = "no tagged films in this pool";
      tags = null;
    }
  }
  const picked = selectDeck(pool, raw, seed, size, signals, {
    groupSize: opts.groupSize,
    rescue: opts.rescue,
    seeds: opts.seeds,
    tags,
    cues: opts.cues,
  });
  const slots: DeckSlot[] = picked.map((p) => {
    const sig = signalOf(signals, p.movie.id);
    return {
      movie: p.movie,
      band: bandOf(sig),
      reason: p.reason,
      exposure: sig.exposure,
      quality: sig.quality,
      parts: p.parts,
    };
  });
  return {
    deck: slots.map((x) => x.movie),
    slots,
    policy,
    ranAs: fallback ? "d" : policy,
    fallback,
    poolSize: pool.length,
  };
}

export function bandOf(sig: FilmSignal): DeckSlot["band"] {
  if (!sig.known) return "middle";
  if (sig.quality < JUNK_QUALITY) return "weak";
  if (sig.exposure >= HIT_EXPOSURE) return "hit";
  if (sig.exposure < DISCOVERY_EXPOSURE) return sig.quality >= DISCOVERY_MIN_QUALITY ? "discovery" : "weak";
  return "middle";
}

function semanticSim(idx: SemanticIndex, a: string, b: string): number {
  const na = semanticOf(idx, a)?.neighbours ?? [];
  const i = na.indexOf(b);
  return i === -1 ? 0 : 1 - i / Math.max(1, na.length);
}
