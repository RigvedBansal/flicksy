// Shared types used by both server and browser code.

export const LANGUAGES = {
  hi: "Hindi",
  en: "English",
} as const;
export type LanguageCode = keyof typeof LANGUAGES | (string & {});

export const MOODS = {
  laugh: "Something funny",
  thrill: "Edge of my seat",
  feelgood: "Feel-good",
  think: "Something to think about",
  scare: "Scary",
} as const;
export type Mood = keyof typeof MOODS;

export const SERVICES = {
  netflix: "Netflix",
  prime: "Prime Video",
  jiohotstar: "JioHotstar",
  sonyliv: "SonyLIV",
  zee5: "ZEE5",
} as const;
export type Service = keyof typeof SERVICES;

export const GENRES = [
  "comedy",
  "drama",
  "thriller",
  "horror",
  "romance",
  "action",
  "sci-fi",
  "animation",
  "crime",
  "family",
  "documentary",
  "mystery",
  "adventure",
  "musical",
  "sports",
] as const;
export type Genre = (typeof GENRES)[number];

export const RUNTIME_OPTIONS = [100, 120, 150] as const;

export type Choice = "no" | "fine" | "want" | "seen";
export const CHOICES: Choice[] = ["no", "fine", "want", "seen"];

export interface Availability {
  service: Service;
  kind: "subscription" | "rent";
  /** ISO date the availability was checked, or "demo" for fictional data. */
  checkedAt: string;
  /** Optional verified https link to the title page. */
  url?: string;
}

export interface Movie {
  id: string;
  title: string;
  year: number | null;
  language: string | null;
  runtime: number | null;
  genres: Genre[];
  tags: string[];
  moods: Mood[];
  blurb: string;
  franchise: string | null;
  poster: string | null;
  availability: Availability[];
}

export interface RoomSettings {
  /** Original languages, any-of. Empty means any. */
  languages: string[];
  /** Inclusive maximum runtime in minutes. Null means any. */
  maxRuntime: number | null;
  /** Soft preference. */
  mood: Mood | null;
  /** Subscription services on the shared screen, any-of. Empty means any. */
  services: Service[];
}

export const DEFAULT_SETTINGS: RoomSettings = { languages: [], maxRuntime: null, mood: null, services: [] };

export type Phase = "lobby" | "voting" | "reveal" | "recovery" | "decided" | "expired" | "closed";

export interface RankedTitle {
  movieId: string;
  want: number;
  fine: number;
  /** Nobody chose Want, everyone chose Fine. */
  everyoneOpen: boolean;
}

export interface RoundResult {
  ranked: RankedTitle[];
  eligibleCount: number;
  deckSize: number;
  /** Titles with at least one No (aggregate only). */
  vetoedCount: number;
  /** Titles someone had seen (and nobody vetoed). */
  seenCount: number;
}

export interface MemberView {
  id: string;
  label: string;
  isHost: boolean;
  isMe: boolean;
  /** lobby: joined; voting: voting | done */
  progress: "joined" | "voting" | "done" | "removed";
  possiblyDisconnected: boolean;
}

export interface DeckLimit {
  eligibleCount: number;
  /** Which filter is limiting most, if any. */
  filter: "languages" | "maxRuntime" | "services" | "previous" | null;
  /** How many films would be available if that filter were removed. */
  withoutFilter: number | null;
  message: string;
}

export interface RoomSnapshot {
  serverNow: number;
  revision: number;
  phase: Phase;
  createdAt: number;
  expiresAt: number;
  demo: boolean;
  /** False when no fresh streaming data exists, so the services filter is hidden. */
  servicesAvailable: boolean;
  inviteUrl: string;
  hostLabel: string;
  me: {
    id: string;
    label: string;
    isHost: boolean;
    status: "active" | "withdrawn" | "removed";
  } | null;
  /** Why a non-member cannot join, or null if they can. */
  joinBlocked: null | "full" | "started" | "finished";
  members: MemberView[];
  maxMembers: number;
  settings: RoomSettings;
  /** Host-only preview of the deck the current settings would produce. */
  deckPreview: DeckLimit | null;
  round: null | {
    number: number;
    movies: Movie[];
    rosterSize: number;
    submittedCount: number;
    myChoices: Record<string, Choice>;
    mySubmitted: boolean;
    inRoster: boolean;
  };
  result: null | (RoundResult & { roundNumber: number });
  recovery: null | {
    reason: "no_match" | "host_rejected";
    freshDeckAvailable: boolean;
    vetoedCount: number;
    seenCount: number;
    deckSize: number;
  };
  decision: null | {
    movie: Movie;
    want: number;
    fine: number;
    rosterSize: number;
    everyoneOpen: boolean;
    followup: null | "yes" | "no" | "later";
    followupReason: string | null;
    watchLink: { service: string; url: string } | null;
  };
  /** Shown to guests when the host has been gone a while. */
  hostAway: boolean;
  nextInvite: string | null;
  removedNotice: boolean;
}
