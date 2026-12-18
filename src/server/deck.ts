import { ERAS, normalizeSettings, type DeckLimit, type Movie, type RoomSettings } from "@/lib/types";
import { isAvailabilityFresh } from "./catalog";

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

type FilterKey = "languages" | "maxRuntime" | "services" | "genres" | "avoidGenres" | "eras" | "previous";

/** Hard filters. Unknown values never pass a filter that is switched on. */
function passes(m: Movie, raw: RoomSettings, exclude: Set<string>, now: number, skip?: FilterKey): boolean {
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
  return movies.filter((m) => passes(m, s, exclude, now, skip));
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

/** Explains how many films the current settings allow and what limits them. */
export function describeLimit(
  movies: Movie[],
  s: RoomSettings,
  exclude: Set<string>,
  now: number,
): DeckLimit {
  const eligibleCount = eligibleMovies(movies, s, exclude, now).length;
  if (eligibleCount >= MIN_DECK) {
    return {
      eligibleCount,
      filter: null,
      withoutFilter: null,
      message: `${Math.min(eligibleCount, DECK_SIZE)} films ready`,
    };
  }
  const active: FilterKey[] = [];
  if (s.languages.length) active.push("languages");
  if (s.maxRuntime !== null) active.push("maxRuntime");
  if (s.services.length) active.push("services");
  const n = normalizeSettings(s);
  if (n.genres.length) active.push("genres");
  if (n.avoidGenres.length) active.push("avoidGenres");
  if (n.eras.length) active.push("eras");
  if (exclude.size) active.push("previous");
  let best: { filter: FilterKey; count: number } | null = null;
  for (const f of active) {
    const count = eligibleMovies(movies, s, exclude, now, f).length;
    if (!best || count > best.count) best = { filter: f, count };
  }
  const only =
    eligibleCount === 0
      ? "No films match"
      : `Only ${eligibleCount} film${eligibleCount === 1 ? "" : "s"} match`;
  if (best && best.filter !== "previous" && best.count > eligibleCount) {
    return {
      eligibleCount,
      filter: best.filter,
      withoutFilter: best.count,
      message: `${only}. Loosening ${FILTER_WORDS[best.filter]} would allow ${best.count}.`,
    };
  }
  if (best?.filter === "previous") {
    return {
      eligibleCount,
      filter: "previous",
      withoutFilter: null,
      message: `${only} that you haven't already rated. Try different filters or end the room.`,
    };
  }
  return { eligibleCount, filter: null, withoutFilter: null, message: `${only}. Try different filters.` };
}

const decade = (m: Movie) => (m.year === null ? "unknown" : String(Math.floor(m.year / 10)));

/**
 * Builds the shared deck: hard filters first, mood matches preferred, then a
 * seeded spread across genres and decades, at most two per franchise where possible.
 * Returns an empty deck when fewer than MIN_DECK films qualify.
 */
export function buildDeck(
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
