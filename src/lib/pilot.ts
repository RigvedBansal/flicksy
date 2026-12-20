// Shared by server and browser: the single-screen pilot, Quick Pick and Movie Battle (DECISIONS.md D-024).
import { GENRE_LABELS, LANGUAGES, type Genre } from "./types";
import type { WatchOption } from "./watch";

/** A film as the single-screen modes show it. Display data only: never ratings, votes or signals. */
export interface PilotFilm {
  id: string;
  title: string;
  year: number | null;
  language: string | null;
  runtime: number | null;
  /** First two genres. */
  genres: Genre[];
  blurb: string;
  poster: string | null;
  /** One spoiler-free sentence built from metadata, relative to the films shown alongside it. */
  reason: string;
  /** Fresh ways to watch it in India (D-025), subscriptions first. Empty when unknown or stale. */
  watch: WatchOption[];
}

export type Origin = "nominee" | "wildcard";
export interface FieldFilm extends PilotFilm {
  origin: Origin;
}

/** A search result: enough to tell same-name films apart, plus any clash with the current settings. */
export interface SearchHit {
  id: string;
  title: string;
  year: number | null;
  language: string | null;
  runtime: number | null;
  poster: string | null;
  conflicts: string[];
}

/** The current short session lifetime, the same two hours a room lives. */
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const FIELD_SIZE = 8;
export const QUICK_SIZE = 3;
export const FILM_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
export const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const MIN_QUERY = 2;
export const MAX_QUERY = 60;

export type PilotMode = "quick" | "battle";

/** Transitions a single-screen session can report. Each counts at most once per session. */
export const SOLO_EVENTS = [
  "entry",
  "start",
  "first_match",
  "champion",
  "confirm",
  "fun",
  "playback",
  "empty",
  "provider",
] as const;
export type SoloEvent = (typeof SOLO_EVENTS)[number];
export type Playback = "yes" | "no" | "later";

export const runtimeText = (min: number | null) =>
  min === null ? null : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;

export const languageName = (code: string | null) =>
  code ? ((LANGUAGES as Record<string, string>)[code] ?? code.toUpperCase()) : null;

export const genreName = (g: Genre) => GENRE_LABELS[g] ?? g.charAt(0).toUpperCase() + g.slice(1);

/** "2019 · 1 h 52 min · Hindi", leaving out whatever is unknown. */
export const metaLine = (f: { year: number | null; runtime: number | null; language: string | null }) =>
  [f.year, runtimeText(f.runtime), languageName(f.language)].filter(Boolean).join(" · ");

/** How a reason names a film by genre: "The only thriller here", "The comedy of the two". */
export const GENRE_NOUN: Record<Genre, string> = {
  comedy: "comedy",
  drama: "drama",
  thriller: "thriller",
  horror: "horror film",
  romance: "romance",
  action: "action film",
  "sci-fi": "sci-fi film",
  animation: "animated film",
  crime: "crime film",
  family: "family film",
  documentary: "documentary",
  mystery: "mystery",
  adventure: "adventure",
  musical: "musical",
  sports: "sports film",
};

/**
 * One reason per side for a head-to-head, each a fact about that film against the other one, built
 * from metadata alone. A side with nothing that sets it apart keeps the reason it was given for the
 * whole field.
 */
export function pairReasons(a: PilotFilm, b: PilotFilm): [string, string] {
  type Fact = { key: string; text: string; w: number };
  const facts = (m: PilotFilm, o: PilotFilm): Fact[] => {
    const out: Fact[] = [];
    const g = m.genres.find((x) => !o.genres.includes(x));
    if (g && o.genres.length) out.push({ key: "genre", text: `The ${GENRE_NOUN[g]} of the two.`, w: 3 });
    if (m.runtime !== null && o.runtime !== null) {
      const d = o.runtime - m.runtime;
      if (d >= 15) out.push({ key: "time", text: `Shorter by ${runtimeText(d)}.`, w: 2.6 });
      else if (d <= -15)
        out.push({ key: "time", text: `The longer one, at ${runtimeText(m.runtime)}.`, w: 1.2 });
    }
    if (m.year !== null && o.year !== null) {
      if (o.year - m.year >= 5) out.push({ key: "year", text: `The older one, from ${m.year}.`, w: 1.8 });
      else if (m.year - o.year >= 5)
        out.push({ key: "year", text: `The newer one, from ${m.year}.`, w: 1.6 });
    }
    if (m.language && o.language && m.language !== o.language)
      out.push({ key: "lang", text: `The ${languageName(m.language)} one.`, w: 1 });
    return out;
  };
  // Each side's strongest fact. Mirrored facts read well together: "The thriller of the two" against
  // "The comedy of the two", "Shorter by 40 min" against "The longer one, at 2 h 35 min".
  const top = (fs: Fact[]) => fs.sort((x, y) => y.w - x.w)[0]?.text;
  return [top(facts(a, b)) ?? a.reason, top(facts(b, a)) ?? b.reason];
}
