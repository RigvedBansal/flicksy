/**
 * Offline exposure and quality signals for deck building (Flicksy-Next.md §3, DECISIONS.md D-018).
 *
 * Source: catalog/real/signals.json, written by `npm run catalog:signals` from TMDB vote counts,
 * vote averages and popularity. These numbers never reach the browser. A film without signals gets
 * neutral values, so the demo catalogue and new imports still work.
 *
 * - **Exposure** estimates how likely a group has already seen a film. It is a percentile (0 to 1)
 *   of 0.75 × vote-count percentile + 0.25 × popularity percentile, computed within original language
 *   and broad release era over the *whole* catalogue, before any room filter. So a lone Hindi comedy
 *   never looks like a blockbuster just because it is the only match. Small era cohorts (< 40 films)
 *   fall back to the language cohort.
 * - **Quality** is a shrunk rating, (v × rating + m × cohortMean) / (v + m), turned into a percentile
 *   within the language. m is a documented prior weight relative to the cohort's median vote count.
 *   It is kept separate from exposure and from anyone's Seen feedback.
 */
import type { Movie } from "@/lib/types";
import signalsFile from "../../catalog/real/signals.json";

export interface RawSignal {
  votes: number;
  rating: number;
  popularity: number;
}

export interface FilmSignal {
  /** 0 = least exposed in its cohort, 1 = most. 0.5 when unknown. */
  exposure: number;
  /** 0 = weakest shrunk rating in its language, 1 = strongest. 0.5 when unknown. */
  quality: number;
  known: boolean;
}

/** Prior weight m as a multiple of the cohort's median vote count. Compared in the simulation. */
export const PRIOR_WEIGHTS = { light: 0.25, standard: 1 } as const;
export type PriorWeight = keyof typeof PRIOR_WEIGHTS;

const NEUTRAL: FilmSignal = { exposure: 0.5, quality: 0.5, known: false };
const MIN_COHORT = 40;

const eraOf = (y: number | null) =>
  y === null ? "unknown" : y < 2000 ? "classic" : y < 2015 ? "modern" : "new";

/** Rank-based percentile in [0, 1]; ties share the average rank. */
function percentiles(values: Map<string, number>): Map<string, number> {
  const sorted = [...values].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const out = new Map<string, number>();
  const n = sorted.length;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && sorted[j + 1][1] === sorted[i][1]) j++;
    const p = n === 1 ? 0.5 : (i + j) / 2 / (n - 1);
    for (let k = i; k <= j; k++) out.set(sorted[k][0], p);
    i = j + 1;
  }
  return out;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};

/** Computes signals for a catalogue. Pure, so tests can pass fixture data. */
export function computeSignals(
  movies: Movie[],
  raw: Record<string, RawSignal>,
  prior: PriorWeight = "standard",
): Map<string, FilmSignal> {
  const out = new Map<string, FilmSignal>();
  const withRaw = movies.filter((m) => raw[m.id] && Number.isFinite(raw[m.id].votes));
  const byLang = new Map<string, Movie[]>();
  for (const m of withRaw) {
    const k = m.language ?? "unknown";
    if (!byLang.has(k)) byLang.set(k, []);
    byLang.get(k)!.push(m);
  }

  for (const films of byLang.values()) {
    // Quality: shrink toward the language mean, then rank.
    const votes = films.map((m) => raw[m.id].votes);
    const totalVotes = votes.reduce((a, b) => a + b, 0);
    const mean = totalVotes
      ? films.reduce((a, m) => a + raw[m.id].rating * raw[m.id].votes, 0) / totalVotes
      : 0;
    const mWeight = Math.max(1, median(votes) * PRIOR_WEIGHTS[prior]);
    const shrunk = new Map(
      films.map((m) => {
        const { votes: v, rating } = raw[m.id];
        return [m.id, (v * rating + mWeight * mean) / (v + mWeight)] as [string, number];
      }),
    );
    const quality = percentiles(shrunk);

    // Exposure: percentile within language and era (fallback: language).
    const byEra = new Map<string, Movie[]>();
    for (const m of films) {
      const e = eraOf(m.year);
      if (!byEra.has(e)) byEra.set(e, []);
      byEra.get(e)!.push(m);
    }
    const groups = [...byEra.values()].filter((g) => g.length >= MIN_COHORT);
    const hasSmall = [...byEra.values()].some((g) => g.length < MIN_COHORT);
    const exposure = new Map<string, number>();
    const score = (cohort: Movie[]) => {
      const vp = percentiles(new Map(cohort.map((m) => [m.id, raw[m.id].votes])));
      const pp = percentiles(new Map(cohort.map((m) => [m.id, raw[m.id].popularity])));
      return percentiles(new Map(cohort.map((m) => [m.id, 0.75 * vp.get(m.id)! + 0.25 * pp.get(m.id)!])));
    };
    for (const g of groups) for (const [id, p] of score(g)) exposure.set(id, p);
    if (hasSmall) {
      // Small eras are ranked against the whole language so a handful of films can't all look "rare".
      const whole = score(films);
      for (const m of films) if (!exposure.has(m.id)) exposure.set(m.id, whole.get(m.id)!);
    }
    for (const m of films) {
      out.set(m.id, { exposure: exposure.get(m.id)!, quality: quality.get(m.id)!, known: true });
    }
  }
  return out;
}

let cached: { key: string; signals: Map<string, FilmSignal> } | null = null;

/** Signals for a catalogue, computed once per catalogue version. Films without data stay neutral. */
export function signalsFor(catalogVersion: string, movies: Movie[]): Map<string, FilmSignal> {
  if (cached?.key === catalogVersion) return cached.signals;
  const raw = (signalsFile as { films?: Record<string, RawSignal> }).films ?? {};
  cached = { key: catalogVersion, signals: computeSignals(movies, raw) };
  return cached.signals;
}

/** TMDB vote count for a film, or 0 when unknown (the demo catalogue). Never sent to the browser. */
export function votesFor(id: string): number {
  return (signalsFile as { films?: Record<string, RawSignal> }).films?.[id]?.votes ?? 0;
}

export const SIGNALS_FETCHED_AT = (signalsFile as { fetchedAt?: string }).fetchedAt ?? null;

export const signalOf = (signals: Map<string, FilmSignal>, id: string): FilmSignal =>
  signals.get(id) ?? NEUTRAL;
