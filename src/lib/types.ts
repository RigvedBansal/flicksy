// Shared types used by both server and browser code.

export const LANGUAGES = {
  hi: "Hindi",
  en: "English",
} as const;
export type LanguageCode = keyof typeof LANGUAGES | (string & {});

export const MOODS = {
  laugh: "Something hilarious",
  thrill: "Keep me on edge",
  feelgood: "Feel-good",
  think: "Make me think",
  scare: "Scare me",
} as const;

export const MOOD_GLYPHS: Record<keyof typeof MOODS, string> = {
  laugh: "😂",
  thrill: "😬",
  feelgood: "🥹",
  think: "🤔",
  scare: "😱",
};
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

/** Release eras. A film with an unknown year never matches an era filter. */
export const ERAS = {
  new: { label: "2015 onwards", from: 2015, to: 9999 },
  modern: { label: "2000 to 2014", from: 2000, to: 2014 },
  classic: { label: "Before 2000", from: 0, to: 1999 },
} as const;
export type Era = keyof typeof ERAS;

/** Genres offered in the filters, with friendly names. */
export const GENRE_LABELS: Partial<Record<Genre, string>> = {
  comedy: "Comedy",
  drama: "Drama",
  romance: "Romance",
  thriller: "Thriller",
  crime: "Crime",
  mystery: "Mystery",
  action: "Action",
  adventure: "Adventure",
  horror: "Horror",
  "sci-fi": "Sci-fi",
  animation: "Animation",
  family: "Family",
  sports: "Sports",
  musical: "Musical",
};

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
  /** Only films with at least one of these genres. Empty means any. */
  genres: Genre[];
  /** Never films with any of these genres ("not tonight"). */
  avoidGenres: Genre[];
  /** Release eras, any-of. Empty means any. */
  eras: Era[];
  /** "Skip the obvious ones": push harder away from the most-seen films. Soft, never removes a film. */
  skipObvious?: boolean;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  languages: [],
  maxRuntime: null,
  mood: null,
  services: [],
  genres: [],
  avoidGenres: [],
  eras: [],
  skipObvious: false,
};

/** Rooms created before a filter existed store fewer keys; fill in the defaults. */
export function normalizeSettings(s: Partial<RoomSettings> | null | undefined): RoomSettings {
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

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
  /** Every dealt title in exactly one class. Aggregate counts only, never per film or per person. */
  blocks?: { seenOnly: number; noOnly: number; both: number; allFine: number; wantEligible: number };
  /** Titles with at least one Seen skip (seenOnly + both). */
  seenAffected?: number;
}

export interface MemberView {
  id: string;
  label: string;
  /** Seat number in join order; only used for the avatar colour. */
  seat: number;
  isHost: boolean;
  isMe: boolean;
  /** lobby: joined; voting: voting | done */
  progress: "joined" | "voting" | "done" | "removed";
  possiblyDisconnected: boolean;
}

export interface DeckLimit {
  eligibleCount: number;
  /** Which filter is limiting most, if any. */
  filter: "languages" | "maxRuntime" | "services" | "genres" | "avoidGenres" | "eras" | "previous" | null;
  /** How many films would be available if that filter were removed. */
  withoutFilter: number | null;
  message: string;
  /** Cards a round would deal now: 0 below the minimum, else min(eligible, 10). */
  playable: number;
  /** Whether these filters can start a round (participants are checked separately). */
  ready: boolean;
  /** Smallest single change that would make the deck playable, offered as a one-tap preview. */
  suggestion: null | { label: string; settings: RoomSettings; count: number };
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
    /** Titles with any Seen skip. When at least half the deck, offer "less obvious picks". */
    seenAffected: number;
    /** Whether a short rescue round of less familiar films can be dealt. */
    rescueAvailable: boolean;
  };
  decision: null | {
    movie: Movie;
    want: number;
    fine: number;
    rosterSize: number;
    everyoneOpen: boolean;
    followup: null | "yes" | "no" | "later";
    followupReason: string | null;
    /** Host only, when the repeat-use question is switched on: their answer, or "unanswered". */
    priorUse: string | null;
    /** Fresh ways to watch the film in India (D-025), subscriptions first. */
    watch: import("./watch").WatchOption[];
  };
  /** Shown to guests when the host has been gone a while. */
  hostAway: boolean;
  nextInvite: string | null;
  removedNotice: boolean;
}
