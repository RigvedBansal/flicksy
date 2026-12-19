// Shared by server and browser: the single-screen pilot, Quick Pick and Movie Battle (DECISIONS.md D-024).
import { GENRE_LABELS, LANGUAGES, type Genre } from "./types";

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
  /** A verified viewing link, only when the catalogue has a fresh, safe one. */
  watch: { service: string; url: string } | null;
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
