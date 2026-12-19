/**
 * Deck policy D, "fit first, fewer obvious picks", and E, D plus reviewed local tags
 * (Flicksy-Recs-Today.md stages 1–3, DECISIONS.md D-022).
 *
 * Runs after the hard filters in deck.ts. Everything here is a soft preference: it only orders the
 * films the room's settings already allow, and it never removes one.
 *
 * Per film, on a 0–1 scale:
 * - **fit**: how specifically the film matches what the host asked for. A film whose first genre is
 *   the requested one beats one where it is the third. A mood that clearly clashes with a genre
 *   (a horror film for "Something hilarious") costs a little. No request means no fit term at all.
 *   With policy E, reviewed tone tags add a capped bonus for supported matches and a small
 *   penalty for clear contradictions. Unknown tags contribute nothing.
 * - **quality**: the shrunk-rating percentile from signals.ts.
 * - **risk**: only the upper tail of exposure counts, `clamp((exposure − 0.65) / 0.35, 0, 1)²`.
 *   Obscurity earns nothing. The penalty grows with the group, because one Seen skip blocks a film
 *   and larger groups are more likely to contain someone who has seen it.
 *
 * `score = 0.65 × fit + 0.35 × quality − λ(group) × risk`, with missing parts dropped.
 *
 * The deck is built one slot at a time. Each new film loses up to 0.12 for being similar to one
 * already chosen (same franchise, same secondary genres, same decade), so a broad request gets a
 * few different interpretations. One film per franchise and at most one well-known hit in the
 * first three cards, unless the pool has nothing comparable. Rooms differ through a small seeded
 * nudge per film and a seeded pick among near-ties; a clearly better film always wins.
 *
 * Exposure comes from TMDB votes and popularity. It is a rough prior for "people have heard of it",
 * never proof that anyone has seen a film, and nothing here is shown to players.
 */
import { normalizeSettings, type Genre, type Mood, type Movie, type RoomSettings } from "@/lib/types";
import type { FilmSignal } from "./signals";
import { tagsOf, type FilmTags, type TagIndex } from "./tags";

export const RECS_VERSION = "d1";

export const FIT_WEIGHT = 0.65;
export const QUALITY_WEIGHT = 0.35;
/**
 * Quality is re-ranked among tonight's eligible films (comedies rate lower than dramas, so a
 * catalogue-wide percentile would leave only a handful of "good" comedies). It counts up to this
 * pool percentile and no further: the top quarter are all well liked, and racing to the very top
 * would deal the same few titles in every room.
 */
export const QUALITY_FLOOR = 0.75;
/** Exposure percentile where the risk penalty starts. */
export const RISK_START = 0.65;
/** Up to this much is taken off a film for resembling one already in the deck. */
export const REDUNDANCY_WEIGHT = 0.12;
/** Seeded per-film nudge (±) that lets rooms differ among comparable films. */
export const ROOM_NUDGE = 0.06;
/** Films within this much of the best candidate count as tied for a slot. */
export const NEAR_TIE = 0.04;
/** Pull towards neighbours of a near miss, in the first few slots of a retry only. */
export const SEED_PULL = 0.3;
/** Exposure percentile at which a film counts as an obvious, well-known pick. */
export const OBVIOUS = 0.9;
/** Most of a deck's cards may come from one franchise in the first pass. */
const FIRST_PASS_FRANCHISE = 1;
const MAX_PER_FRANCHISE = 2;

/** How strongly the upper tail of exposure counts, by group size (test settings from the brief). */
export function lambdaFor(groupSize: number | undefined): number {
  const n = groupSize ?? 4;
  if (n <= 2) return 0.1;
  if (n <= 4) return 0.16;
  return 0.22;
}

/** "Skip the obvious ones" and the Seen rescue push harder on the upper tail and widen the search. */
export const SKIP_OBVIOUS = { riskStart: 0.5, extraLambda: 0.15, nudge: 0.09 } as const;
export const RESCUE = { riskStart: 0.45, extraLambda: 0.25, nudge: 0.09 } as const;

/** A genre that clashes with a mood. Small, explicit list: only clear contradictions. */
const CLASHES: Record<Mood, Genre[]> = {
  laugh: ["horror"],
  feelgood: ["horror", "thriller", "crime"],
  thrill: ["family", "animation", "musical"],
  scare: ["family", "animation", "musical"],
  think: [],
};
const CLASH_PENALTY = 0.4;

const positionFit = (idx: number) => (idx < 0 ? 0.1 : idx === 0 ? 1 : idx === 1 ? 0.85 : 0.65);

/** Genre fit: 1 when the film's first genre is one the host asked for, less when it's further down. */
export function genreFit(m: Movie, wanted: readonly Genre[]): number | null {
  if (!wanted.length) return null;
  const idx = m.genres.findIndex((g) => wanted.includes(g));
  return positionFit(idx);
}

/** Mood fit: moods are listed in the order of the genres they come from, so position matters too. */
export function moodFit(m: Movie, mood: Mood | null): number | null {
  if (!mood) return null;
  return positionFit(m.moods.indexOf(mood));
}

// ---------------------------------------------------------------------------
// Viewing cues: a few explicit preferences that reviewed tags can support or contradict (policy E).
// ---------------------------------------------------------------------------

export const CUES = [
  "playful",
  "light",
  "friends",
  "chaotic",
  "tense",
  "warm",
  "reflective",
  "dark",
] as const;
export type Cue = (typeof CUES)[number];

/** Each mood implies a couple of cues. Hosts can't type free text, so this is the whole vocabulary. */
export const MOOD_CUES: Record<Mood, Cue[]> = {
  laugh: ["playful", "light"],
  thrill: ["tense"],
  feelgood: ["warm", "light"],
  think: ["reflective"],
  scare: ["tense", "dark"],
};

/** +1 supported, −1 clearly contradicted, 0 unknown or neutral. */
export function cueEvidence(cue: Cue, t: FilmTags): number {
  const tone = new Set(t.tone);
  const humour = t.humour.filter((h) => h !== "none");
  switch (cue) {
    case "playful":
      if (tone.has("playful") || tone.has("chaotic") || humour.length) return 1;
      if (t.humour.includes("none") && (tone.has("dark") || tone.has("tense"))) return -1;
      return 0;
    case "light":
      if (t.attention === "light") return 1;
      if (t.attention === "demanding" || (tone.has("dark") && t.pace === "slow")) return -1;
      return 0;
    case "friends":
      return t.dynamics.includes("friends") ? 1 : 0;
    case "chaotic":
      if (
        tone.has("chaotic") ||
        t.stakes === "escalating" ||
        humour.includes("slapstick") ||
        humour.includes("absurd")
      )
        return 1;
      if (t.pace === "slow" && tone.has("reflective")) return -1;
      return 0;
    case "tense":
      if (tone.has("tense") || t.stakes === "high") return 1;
      if (tone.has("playful") && t.stakes === "everyday") return -1;
      return 0;
    case "warm":
      if (tone.has("warm")) return 1;
      if (tone.has("dark")) return -1;
      return 0;
    case "reflective":
      if (tone.has("reflective") || t.attention === "demanding") return 1;
      if (t.attention === "light" && humour.includes("slapstick")) return -1;
      return 0;
    case "dark":
      if (tone.has("dark")) return 1;
      if (tone.has("warm") || tone.has("playful")) return -1;
      return 0;
  }
}

/** Most a tag match can add to fit, and most a contradiction can take away. */
export const TAG_BONUS = 0.15;
export const TAG_PENALTY = 0.08;

/** Tag adjustment to fit for a set of cues. Sparse evidence (fewer than three known fields) is halved. */
export function tagAdjustment(cues: readonly Cue[], t: FilmTags | null): number {
  if (!t || !cues.length) return 0;
  let support = 0;
  let against = 0;
  for (const c of cues) {
    const e = cueEvidence(c, t);
    if (e > 0) support++;
    else if (e < 0) against++;
  }
  const known =
    (t.tone.length ? 1 : 0) +
    (t.pace !== "unknown" ? 1 : 0) +
    (t.humour.length ? 1 : 0) +
    (t.attention !== "unknown" ? 1 : 0) +
    (t.dynamics.length ? 1 : 0) +
    (t.stakes !== "unknown" ? 1 : 0);
  const weight = known >= 3 ? 1 : 0.5;
  return weight * ((TAG_BONUS * support) / cues.length - (TAG_PENALTY * against) / cues.length);
}

// ---------------------------------------------------------------------------
// Similarity between two films, for the redundancy penalty.
// ---------------------------------------------------------------------------

const jaccard = (a: readonly string[], b: readonly string[]) => {
  if (!a.length && !b.length) return 0;
  const sa = new Set(a);
  const inter = b.filter((x) => sa.has(x)).length;
  return inter / (sa.size + b.length - inter);
};
const decade = (m: Movie) => (m.year === null ? null : Math.floor(m.year / 10));

/**
 * 0..1. Same franchise is 1. Otherwise mostly the genres *other than the requested ones*: sharing
 * only the genre the host asked for is weak evidence that two films feel alike.
 */
export function similarity(
  a: Movie,
  b: Movie,
  requested: ReadonlySet<Genre>,
  tags?: TagIndex | null,
): number {
  if (a.franchise && a.franchise === b.franchise) return 1;
  const fa = a.genres.filter((g) => !requested.has(g));
  const fb = b.genres.filter((g) => !requested.has(g));
  // Two films that are only the requested genre are moderately alike, not identical.
  const genre = !fa.length && !fb.length ? 0.6 : jaccard(fa, fb);
  const da = decade(a);
  const sameDecade = da !== null && da === decade(b) ? 1 : 0;
  const ta = tags ? tagsOf(tags, a.id) : null;
  const tb = tags ? tagsOf(tags, b.id) : null;
  if (ta && tb) {
    const la = [...ta.tone, ...ta.humour, ...ta.dynamics];
    const lb = [...tb.tone, ...tb.humour, ...tb.dynamics];
    return 0.5 * genre + 0.15 * sameDecade + 0.35 * jaccard(la, lb);
  }
  return 0.8 * genre + 0.2 * sameDecade;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/** Deterministic 0..1 hash, so a film's nudge depends only on the room seed and its id. */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export interface ScoreParts {
  fit: number | null;
  quality: number | null;
  exposure: number;
  risk: number;
  lambda: number;
  tag: number;
  base: number;
  nudge: number;
  redundancy: number;
  seedBonus: number;
  final: number;
  tied: number;
}

export interface RecsSlot {
  movie: Movie;
  reason: string;
  parts: ScoreParts;
}

export interface RecsOptions {
  /** People in the round's roster. Unknown → treated as 3–4. */
  groupSize?: number;
  /** The Seen rescue round: five cards, no obvious picks if avoidable. */
  rescue?: boolean;
  /** Private near-miss examples from the previous round. At most two are used. */
  seeds?: Movie[];
  /** Reviewed tags (policy E only). */
  tags?: TagIndex | null;
  /** Extra cues, for offline tests. The live app derives cues from the mood only. */
  cues?: Cue[];
}

interface Candidate {
  m: Movie;
  sig: FilmSignal;
  parts: Omit<ScoreParts, "redundancy" | "seedBonus" | "final" | "tied">;
  /** Score before redundancy and seed bonus; candidates are kept sorted by it. */
  pre: number;
}

/** Picks up to `size` films from an already filtered pool. Pure and deterministic for a seed. */
export function selectDeck(
  pool: Movie[],
  raw: RoomSettings,
  seed: string,
  size: number,
  signals: Map<string, FilmSignal>,
  opts: RecsOptions = {},
): RecsSlot[] {
  const s = normalizeSettings(raw);
  const n = Math.min(size, pool.length);
  const mode = opts.rescue ? RESCUE : s.skipObvious ? SKIP_OBVIOUS : null;
  const riskStart = mode?.riskStart ?? RISK_START;
  const lambda = lambdaFor(opts.groupSize) + (mode?.extraLambda ?? 0);
  const nudgeSize = mode?.nudge ?? ROOM_NUDGE;
  const requested = new Set<Genre>(s.genres);
  const tags = opts.tags ?? null;
  const cues = [...new Set([...(s.mood ? MOOD_CUES[s.mood] : []), ...(opts.cues ?? [])])];
  const seeds = (opts.seeds ?? []).slice(0, 2);

  const poolQuality = rankWithin(
    pool.filter((m) => signals.get(m.id)?.known).map((m) => [m.id, signals.get(m.id)!.quality]),
  );
  const candidates: Candidate[] = [...pool]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => {
      const sig = signals.get(m.id) ?? { exposure: 0.5, quality: 0.5, known: false };
      const parts = [genreFit(m, s.genres), moodFit(m, s.mood)].filter((x): x is number => x !== null);
      let fit: number | null = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
      if (fit !== null && s.mood && m.genres.some((g) => CLASHES[s.mood!].includes(g))) fit -= CLASH_PENALTY;
      const tag = tags ? tagAdjustment(cues, tagsOf(tags, m.id)) : 0;
      // With tags and cues in play, every film gets a fit (neutral 0.5 when nothing else is asked),
      // so an untagged film isn't judged on a different scale from a tagged one.
      if (tags && cues.length) fit = (fit ?? 0.5) + tag;
      if (fit !== null) fit = Math.max(0, Math.min(1, fit));
      const quality = sig.known
        ? Math.min(poolQuality.get(m.id) ?? 0.5, QUALITY_FLOOR) / QUALITY_FLOOR
        : null;
      // Drop what we don't know; with nothing at all, every film is neutral.
      const weighted: [number, number][] = [];
      if (fit !== null) weighted.push([FIT_WEIGHT, fit]);
      if (quality !== null) weighted.push([QUALITY_WEIGHT, quality]);
      const wsum = weighted.reduce((a, [w]) => a + w, 0);
      const base = wsum ? weighted.reduce((a, [w, v]) => a + w * v, 0) / wsum : 0.5;
      const exposure = sig.known ? sig.exposure : 0.5;
      const over = Math.max(0, Math.min(1, (exposure - riskStart) / (1 - riskStart)));
      const risk = sig.known ? over * over : 0;
      const nudge = (hash01(`${seed}|${m.id}`) * 2 - 1) * nudgeSize;
      const pre = base - lambda * risk + nudge;
      return { m, sig, parts: { fit, quality, exposure, risk, lambda, tag, base, nudge }, pre };
    })
    .sort((a, b) => b.pre - a.pre || a.m.id.localeCompare(b.m.id));

  const pick = seededPick(`${seed}:d`);
  const chosen: RecsSlot[] = [];
  const franchise = new Map<string, number>();
  const remaining = [...candidates];
  const seedSlots = seeds.length ? Math.min(3, Math.floor(n / 3)) : 0;
  const seedExposure = seeds.map((x) => signals.get(x.id)?.exposure ?? 0.5);

  type Pass = { label: string; franchiseCap: number; obviousFront: boolean };
  const passes: Pass[] = [
    { label: "best fit", franchiseCap: FIRST_PASS_FRANCHISE, obviousFront: false },
    { label: "backfill: second film from a franchise", franchiseCap: MAX_PER_FRANCHISE, obviousFront: false },
    { label: "backfill: well-known film early", franchiseCap: MAX_PER_FRANCHISE, obviousFront: true },
    { label: "backfill: franchise repeat", franchiseCap: Infinity, obviousFront: true },
  ];

  while (chosen.length < n && remaining.length) {
    const slot = chosen.length;
    const obviousInFront = chosen.slice(0, 3).filter((x) => x.parts.exposure >= OBVIOUS).length;
    let result: { i: number; parts: ScoreParts; label: string } | null = null;
    for (const pass of passes) {
      const scored: { i: number; parts: ScoreParts }[] = [];
      // Redundancy takes off at most REDUNDANCY_WEIGHT and a seed adds at most SEED_PULL, so once a
      // candidate's pre-score is that far below the best allowed one it can't win: stop looking.
      const bonusMax = slot < seedSlots ? SEED_PULL : 0;
      let floor = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const c = remaining[i];
        if (c.pre + bonusMax < floor - NEAR_TIE) break;
        const f = c.m.franchise;
        if (f && (franchise.get(f) ?? 0) >= pass.franchiseCap) continue;
        // At most one obvious pick in the opening three, or none in a rescue round.
        const front = slot < 3 || opts.rescue;
        const limit = opts.rescue ? 0 : 1;
        if (
          !pass.obviousFront &&
          front &&
          c.sig.known &&
          c.parts.exposure >= OBVIOUS &&
          obviousInFront >= limit
        )
          continue;
        if (floor === -Infinity) floor = c.pre - REDUNDANCY_WEIGHT;
        const redundancy = chosen.length
          ? REDUNDANCY_WEIGHT * Math.max(...chosen.map((x) => similarity(x.movie, c.m, requested, tags)))
          : 0;
        let seedBonus = 0;
        if (slot < seedSlots) {
          seeds.forEach((sd, k) => {
            // Prefer neighbours that are no more familiar than the example the group liked.
            if (c.parts.exposure > seedExposure[k] + 0.05) return;
            seedBonus = Math.max(seedBonus, SEED_PULL * similarity(sd, c.m, new Set(), tags));
          });
        }
        const final = c.pre - redundancy + seedBonus;
        floor = Math.max(floor, final);
        scored.push({ i, parts: { ...c.parts, redundancy, seedBonus, final, tied: 0 } });
      }
      if (!scored.length) continue;
      const best = Math.max(...scored.map((x) => x.parts.final));
      const tied = scored.filter((x) => x.parts.final >= best - NEAR_TIE);
      const win = tied.length === 1 ? tied[0] : tied[Math.floor(pick() * tied.length)];
      win.parts.tied = tied.length;
      result = { ...win, label: pass.label };
      break;
    }
    if (!result) break;
    const [c] = remaining.splice(result.i, 1);
    if (c.m.franchise) franchise.set(c.m.franchise, (franchise.get(c.m.franchise) ?? 0) + 1);
    const reason =
      result.label !== "best fit"
        ? result.label
        : result.parts.seedBonus > 0
          ? "close to a film the group wanted"
          : result.parts.tied > 1
            ? `best fit (seeded pick among ${result.parts.tied} near-ties)`
            : "best fit";
    chosen.push({ movie: c.m, reason, parts: result.parts });
  }
  return chosen;
}

/** Rank percentile in [0, 1] within a list; ties share the average rank; a single film gets 0.5. */
function rankWithin(entries: [string, number][]): Map<string, number> {
  const sorted = [...entries].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const out = new Map<string, number>();
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1][1] === sorted[i][1]) j++;
    const p = sorted.length === 1 ? 0.5 : (i + j) / 2 / (sorted.length - 1);
    for (let k = i; k <= j; k++) out.set(sorted[k][0], p);
    i = j + 1;
  }
  return out;
}

function seededPick(seed: string): () => number {
  let a = Math.floor(hash01(seed) * 4294967296) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
