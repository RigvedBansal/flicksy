/**
 * Film choices for the single-screen pilot (DECISIONS.md D-024): Quick Pick's three, and Movie Battle's
 * search, wildcards and field check.
 *
 * Everything goes through the room's hard filters (deck.ts) and its selector (recs.ts: policy D, or E
 * when valid local tags exist). Nothing here knows about people, votes or a headcount. A shared screen
 * has an unknown audience, so the selector runs at its default group size.
 */
import {
  DEFAULT_SETTINGS,
  ERAS,
  LANGUAGES,
  normalizeSettings,
  type Genre,
  type Movie,
  type RoomSettings,
} from "@/lib/types";
import {
  FIELD_SIZE,
  genreName,
  languageName,
  MAX_QUERY,
  MIN_QUERY,
  runtimeText,
  type Origin,
  type PilotFilm,
  type SearchHit,
} from "@/lib/pilot";
import { isAvailabilityFresh, isSafeProviderLink, type Catalog } from "./catalog";
import { activeDeckPolicy, eligibleMovies, passes, type FilterKey } from "./deck";
import { OBVIOUS, REDUNDANCY_WEIGHT, selectDeck, similarity } from "./recs";
import { signalsFor, type FilmSignal } from "./signals";
import { loadTagIndex, type TagIndex } from "./tags";

export interface PickContext {
  movies: Movie[];
  signals: Map<string, FilmSignal>;
  tags: TagIndex | null;
  now: number;
}

export function pickContext(catalog: Catalog, now: number): PickContext {
  return {
    movies: catalog.movies,
    signals: signalsFor(catalog.version, catalog.movies),
    tags: activeDeckPolicy() === "e" ? loadTagIndex(catalog) : null,
    now,
  };
}

const obvious = (ctx: PickContext, m: Movie) => {
  const s = ctx.signals.get(m.id);
  return !!s?.known && s.exposure >= OBVIOUS;
};

export interface Selection {
  films: Movie[];
  /** Films the settings allow, ignoring what this session has already shown. */
  eligible: number;
  /** Films still unseen after this selection. */
  left: number;
}

/**
 * Up to `count` new films the settings allow, never one in `exclude`.
 *
 * With nothing on screen this is the room selector as it stands: one slot at a time, a different take
 * on the request each time, one film per franchise and at most one well-known hit up front. With films
 * already on screen (`around`), the selector's own shortlist is re-ranked so the newcomer differs from
 * them too: no second film from a franchise already showing, at most one well-known hit in view, and
 * less resemblance in genres, decade and tone.
 */
export function selectFilms(
  ctx: PickContext,
  settings: RoomSettings,
  seed: string,
  count: number,
  exclude: Set<string>,
  around: Movie[] = [],
): Selection {
  const eligible = eligibleMovies(ctx.movies, settings, new Set(), ctx.now).length;
  const pool = eligibleMovies(ctx.movies, settings, exclude, ctx.now);
  const want = Math.max(0, Math.min(count, pool.length));
  if (!want) return { films: [], eligible, left: pool.length };
  if (!around.length) {
    const films = selectDeck(pool, settings, seed, want, ctx.signals, { tags: ctx.tags }).map((p) => p.movie);
    return { films, eligible, left: pool.length - films.length };
  }
  const shortlist = selectDeck(pool, settings, seed, Math.min(pool.length, want + 9), ctx.signals, {
    tags: ctx.tags,
  });
  const requested = new Set<Genre>(normalizeSettings(settings).genres);
  const chosen: Movie[] = [];
  const remaining = [...shortlist];
  while (chosen.length < want && remaining.length) {
    const others = [...around, ...chosen];
    const hitsInView = others.filter((m) => obvious(ctx, m)).length;
    let best = -Infinity;
    let at = 0;
    remaining.forEach((r, i) => {
      const p = r.parts;
      const pre = p.base - p.lambda * p.risk + p.nudge;
      const sim = Math.max(...others.map((o) => similarity(o, r.movie, requested, ctx.tags)));
      const sameFranchise = !!r.movie.franchise && others.some((o) => o.franchise === r.movie.franchise);
      const extraHit = obvious(ctx, r.movie) && hitsInView >= 1;
      const v = pre - REDUNDANCY_WEIGHT * sim - (sameFranchise ? 1 : 0) - (extraHit ? 0.5 : 0);
      if (v > best) {
        best = v;
        at = i;
      }
    });
    chosen.push(remaining.splice(at, 1)[0].movie);
  }
  return { films: chosen, eligible, left: pool.length - chosen.length };
}

// ---------------------------------------------------------------------------
// One-line reasons
// ---------------------------------------------------------------------------

const NUMBER_WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight"];

/** "thriller", "sci-fi film": reads after "The only …". */
const GENRE_NOUN: Record<Genre, string> = {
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

interface Fact {
  key: string;
  text: string;
  weight: number;
}

function factsFor(m: Movie, set: Movie[], s: RoomSettings, ctx: PickContext): Fact[] {
  const n = set.length;
  const others = set.filter((x) => x.id !== m.id);
  const of = `of the ${NUMBER_WORDS[n] ?? n}`;
  const facts: Fact[] = [];
  const sig = (x: Movie) => ctx.signals.get(x.id);
  if (others.length) {
    if (set.every((x) => sig(x)?.known)) {
      const q = sig(m)!.quality;
      const e = sig(m)!.exposure;
      if (others.every((o) => sig(o)!.quality < q - 0.05))
        facts.push({ key: "rated", text: `The best-rated ${of}.`, weight: 4 });
      if (others.every((o) => sig(o)!.exposure > e + 0.1) && q >= 0.6)
        facts.push({ key: "known", text: `The least-known ${of}, and well rated.`, weight: 3.2 });
    }
    const g = m.genres[0];
    if (g && others.every((o) => !o.genres.includes(g)))
      facts.push({ key: "genre", text: `The only ${GENRE_NOUN[g]} here.`, weight: 3 });
    if (m.runtime !== null && others.every((o) => o.runtime !== null && o.runtime > m.runtime! + 5))
      facts.push({ key: "short", text: `The shortest ${of}, at ${runtimeText(m.runtime)}.`, weight: 2.6 });
    if (m.language && others.every((o) => o.language && o.language !== m.language))
      facts.push({ key: "lang", text: `The only ${languageName(m.language)} film here.`, weight: 2.4 });
    if (m.year !== null && others.every((o) => o.year !== null && o.year > m.year! + 4))
      facts.push({ key: "old", text: `The oldest ${of}, from ${m.year}.`, weight: 1.8 });
    if (m.year !== null && others.every((o) => o.year !== null && o.year < m.year!))
      facts.push({ key: "new", text: `The newest ${of}, from ${m.year}.`, weight: 1.6 });
    if (
      m.runtime !== null &&
      m.runtime >= 140 &&
      others.every((o) => o.runtime !== null && o.runtime < m.runtime! - 10)
    )
      facts.push({ key: "long", text: `The longest ${of}, at ${runtimeText(m.runtime)}.`, weight: 1.2 });
  }
  if (s.mood && m.moods[0] === s.mood)
    facts.push({ key: "mood", text: "Fits the mood you picked.", weight: 2.2 });
  if (m.runtime !== null && m.runtime <= 100)
    facts.push({ key: "quick", text: `Short: ${runtimeText(m.runtime)}.`, weight: 1 });
  return facts;
}

const genreSentence = (m: Movie) => {
  const names = m.genres.slice(0, 2).map((g, i) => (i ? genreName(g).toLowerCase() : genreName(g)));
  return names.length ? `${names.join(" and ")}.` : "A feature film.";
};

/**
 * One spoiler-free sentence per film, true of these films together: "The shortest of the three, at
 * 1 h 34 min", "The only thriller here", "The best-rated of the eight". Built only from catalogue
 * metadata. Each film gets a different kind of fact where possible, so the cards don't repeat.
 */
export function reasonsFor(set: Movie[], settings: RoomSettings, ctx: PickContext): Map<string, string> {
  const s = normalizeSettings(settings);
  const out = new Map<string, string>();
  const pending = set.map((m, i) => ({ m, i, facts: factsFor(m, set, s, ctx) }));
  const used = new Set<string>();
  while (pending.length) {
    let best: { p: number; f: Fact } | null = null;
    pending.forEach((x, p) => {
      for (const f of x.facts) {
        if (used.has(f.key)) continue;
        if (!best || f.weight > best.f.weight) best = { p, f };
      }
    });
    if (!best) break;
    const { p, f } = best as { p: number; f: Fact };
    out.set(pending[p].m.id, f.text);
    used.add(f.key);
    pending.splice(p, 1);
  }
  for (const x of pending) out.set(x.m.id, genreSentence(x.m));
  return out;
}

// ---------------------------------------------------------------------------
// Display data
// ---------------------------------------------------------------------------

export function watchLinkOf(m: Movie, now: number): PilotFilm["watch"] {
  const link = m.availability.find(
    (a) =>
      a.kind === "subscription" &&
      a.url &&
      isAvailabilityFresh(a, now) &&
      isSafeProviderLink(a.service, a.url),
  );
  return link ? { service: link.service, url: link.url! } : null;
}

export function toPilotFilm(m: Movie, reason: string, now: number): PilotFilm {
  return {
    id: m.id,
    title: m.title,
    year: m.year,
    language: m.language,
    runtime: m.runtime,
    genres: m.genres.slice(0, 2),
    blurb: m.blurb,
    poster: m.poster,
    reason,
    watch: watchLinkOf(m, now),
  };
}

// ---------------------------------------------------------------------------
// Movie Battle: search, settings conflicts, field check
// ---------------------------------------------------------------------------

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Title search over the permitted catalogue. Every word must start a word of the title, in any order
 * ("dark knight", "knight dark"), or the whole query must appear inside it. A four-digit year narrows
 * the results to that year. Same-name films stay separate results, told apart by year and language.
 * The query is never logged or stored.
 */
export function searchFilms(ctx: PickContext, q: string, settings: RoomSettings, limit = 8): SearchHit[] {
  const query = norm(q.slice(0, MAX_QUERY));
  if (query.replace(/\s/g, "").length < MIN_QUERY) return [];
  const tokens = query.split(" ");
  const years = tokens.filter((t) => /^(18|19|20)\d\d$/.test(t)).map(Number);
  const words = tokens.filter((t) => !/^(18|19|20)\d\d$/.test(t));
  const text = words.join(" ");
  const scored: { m: Movie; score: number }[] = [];
  const seen = new Set<string>();
  for (const m of ctx.movies) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (years.length && (m.year === null || !years.includes(m.year))) continue;
    const t = norm(m.title);
    const tw = t.split(" ");
    let score = 0;
    if (!words.length) score = 10;
    else if (t === text) score = 100;
    else if (t.startsWith(text)) score = 80;
    else if (words.every((w) => tw.some((x) => x.startsWith(w)))) score = 60;
    else if (text.length >= 3 && t.includes(text)) score = 40;
    if (!score) continue;
    scored.push({ m, score });
  }
  const exposure = (m: Movie) => ctx.signals.get(m.id)?.exposure ?? 0;
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        exposure(b.m) - exposure(a.m) ||
        a.m.title.localeCompare(b.m.title) ||
        (b.m.year ?? 0) - (a.m.year ?? 0),
    )
    .slice(0, limit)
    .map(({ m }) => ({
      id: m.id,
      title: m.title,
      year: m.year,
      language: m.language,
      runtime: m.runtime,
      poster: m.poster,
      conflicts: conflictsFor(m, settings, ctx.now),
    }));
}

const HARD_FILTERS: Exclude<FilterKey, "previous">[] = [
  "languages",
  "maxRuntime",
  "services",
  "genres",
  "avoidGenres",
  "eras",
];

const list = (xs: string[], joiner: "or" | "and") =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${joiner} ${xs[xs.length - 1]}`;

const MAX_RUNTIME_WORDS: Record<number, string> = { 100: "1 h 40", 120: "2 hours", 150: "2½ hours" };

/**
 * Which of the current settings a film breaks, in plain words. Each filter is checked on its own with
 * exactly the room's rules, so a nominee is flagged for the same reasons a room would leave it out.
 */
export function conflictsFor(m: Movie, raw: RoomSettings, now: number): string[] {
  const s = normalizeSettings(raw);
  const out: string[] = [];
  for (const key of HARD_FILTERS) {
    const only = { ...DEFAULT_SETTINGS, [key]: s[key] } as RoomSettings;
    if (passes(m, only, new Set(), now)) continue;
    switch (key) {
      case "languages":
        out.push(
          m.language
            ? `Not in ${list(
                s.languages.map((l) => (LANGUAGES as Record<string, string>)[l] ?? l),
                "or",
              )}`
            : "Language unknown",
        );
        break;
      case "maxRuntime":
        out.push(
          m.runtime === null
            ? "Length unknown"
            : `Longer than ${MAX_RUNTIME_WORDS[s.maxRuntime!] ?? `${s.maxRuntime} min`}`,
        );
        break;
      case "services":
        out.push("Not checked on your services");
        break;
      case "genres":
        out.push(
          `Not ${list(
            s.genres.map((g) => genreName(g).toLowerCase()),
            "or",
          )}`,
        );
        break;
      case "avoidGenres": {
        const hit = m.genres.filter((g) => s.avoidGenres.includes(g)).map((g) => genreName(g).toLowerCase());
        out.push(`${list(hit, "and").replace(/^./, (c) => c.toUpperCase())}, which you ruled out`);
        break;
      }
      case "eras":
        out.push(
          m.year === null
            ? "Year unknown"
            : `From ${m.year}, outside ${list(
                s.eras.map((e) => ERAS[e].label.toLowerCase()),
                "or",
              )}`,
        );
        break;
    }
  }
  return out;
}

export interface FieldEntry {
  id: string;
  origin: Origin;
  /** The operator chose to keep this film although it breaks a current setting. */
  kept: boolean;
}

/** Checks a field before the battle starts. Returns the films in the order given, or why it can't start. */
export function checkField(
  ctx: PickContext,
  settings: RoomSettings,
  entries: FieldEntry[],
): { films: Movie[] } | { error: string } {
  if (entries.length !== FIELD_SIZE) return { error: `A battle needs ${FIELD_SIZE} films.` };
  if (new Set(entries.map((e) => e.id)).size !== entries.length)
    return { error: "Each film can only be in the battle once." };
  const byId = new Map(ctx.movies.map((m) => [m.id, m]));
  const films: Movie[] = [];
  for (const e of entries) {
    const m = byId.get(e.id);
    if (!m) return { error: "One of these films isn't in the catalogue any more. Swap it for another." };
    if (!e.kept && !passes(m, settings, new Set(), ctx.now))
      return { error: "Some films don't match your settings. Keep them or swap them first." };
    films.push(m);
  }
  return { films };
}
