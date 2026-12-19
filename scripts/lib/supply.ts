/**
 * Supply counts for `npm run catalog:discover -- --dry-run` (D-022 follow-up, docs/recs/hindi-supply.md).
 *
 * A dry run asks "how many films would this gate add, by genre and runtime?" without writing
 * anything. TMDB content (titles, synopses, posters) must never be printed or shown to an AI
 * system (D-014). So every TMDB result is reduced to a `Candidate` at once: opaque id, rank,
 * vote count, rating, year, runtime, genres and a pass/fail reason. Titles and synopses are read
 * only to answer yes/no checks and are then dropped. Reports print counts only.
 */
import { ERAS, GENRES, RUNTIME_OPTIONS, type Genre } from "../../src/lib/types";
import { mapGenres, shortBlurb } from "../../src/server/importer";
import { parseOnly } from "./merge";

export interface Gate {
  minVotes: number;
  minRating: number;
}

/** The minimum a TMDB discover result needs. Extra fields (title, overview) are ignored. */
export interface ListResult {
  id: number;
  release_date?: string;
  vote_count: number;
  vote_average: number;
  title?: string;
}

/** The minimum a TMDB details answer needs. */
export interface DetailsLike {
  status: string;
  runtime: number | null;
  overview: string | null;
  genres: { id: number }[];
  poster_path?: string | null;
}

/** One film from TMDB's vote-ordered list, stripped of all TMDB text. */
export interface Candidate {
  tmdbId: number;
  /** 1-based position in TMDB's vote-ordered list for the language. */
  rank: number;
  votes: number;
  rating: number;
  year: number | null;
  runtime: number | null;
  genres: Genre[];
  /** Whether TMDB has a poster (yes/no only; films without one show as text cards). */
  poster?: boolean;
  /**
   * undefined: details not fetched (the film failed every gate). null: passes the checks a real
   * run applies. A string: the reason a real run would drop it.
   */
  drop?: string | null;
}

/**
 * The checks a real discovery run applies to a film's details (D-015): released, not a TV film,
 * at least one genre, runtime 60–300 minutes, a usable synopsis, a sensible title. Shared by the
 * real run and the dry run so they cannot disagree.
 */
export function filmCheck(
  title: string | undefined,
  d: DetailsLike | null,
): { drop: string | null; genres: Genre[] } {
  if (!d) return { drop: "details unavailable", genres: [] };
  if (d.status !== "Released") return { drop: "not released", genres: [] };
  const { genres, tvMovie } = mapGenres(d.genres.map((g) => g.id));
  if (tvMovie) return { drop: "TV film", genres };
  if (!genres.length) return { drop: "no genre", genres };
  if (!d.runtime || d.runtime < 60 || d.runtime > 300) return { drop: "runtime missing or unusual", genres };
  if (!shortBlurb(d.overview)) return { drop: "no synopsis", genres };
  const t = (title ?? "").trim();
  if (!t || t.length > 120) return { drop: "title", genres };
  return { drop: null, genres };
}

/** Reduces a list result (and, once fetched, its details) to a text-free candidate. */
export function toCandidate(r: ListResult, rank: number, d?: DetailsLike | null): Candidate {
  const c: Candidate = {
    tmdbId: r.id,
    rank,
    votes: r.vote_count,
    rating: r.vote_average,
    year: Number(r.release_date?.slice(0, 4)) || null,
    runtime: null,
    genres: [],
  };
  if (d !== undefined) {
    const { drop, genres } = filmCheck(r.title, d);
    c.drop = drop;
    c.genres = genres;
    c.runtime = d?.runtime ?? null;
    c.poster = Boolean(d?.poster_path);
  }
  return c;
}

export const passes = (c: { votes: number; rating: number }, g: Gate) =>
  c.votes >= g.minVotes && c.rating >= g.minRating;

/** The loosest gate covering all of them: a film failing it fails every gate. */
export const loosest = (gates: Gate[]): Gate => ({
  minVotes: Math.min(...gates.map((g) => g.minVotes)),
  minRating: Math.min(...gates.map((g) => g.minRating)),
});

/** "20:6.0,50:6.5" → two gates (minimum votes : minimum average rating). */
export function parseGates(spec: string): Gate[] {
  const gates = spec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(\d+):(\d+(?:\.\d+)?)$/);
      if (!m) throw new Error(`Bad gate "${s}". Use votes:rating, for example 20:6.0`);
      const g = { minVotes: Number(m[1]), minRating: Number(m[2]) };
      if (g.minRating > 10) throw new Error(`Bad gate "${s}": the rating is out of 10`);
      return g;
    });
  if (!gates.length) throw new Error("No gates given");
  return gates;
}

export interface DiscoverOptions {
  dryRun: boolean;
  /** Real run: the most-voted N per language (D-015). */
  targets: Record<string, number>;
  /** Real run: rank to which the well-rated pass reaches (D-019); 0 turns it off. */
  deep: Record<string, number>;
  /** Real run: the well-rated gate per language. `--hi-deep-min-votes` overrides `--deep-min-votes`. */
  deepGate: Record<string, Gate>;
  /** Real run: refresh only these languages and keep the others' rows as they are (`--only hi`). */
  only: string[] | null;
  /** Dry run: languages to measure. */
  langs: string[];
  /** Dry run: gates to compare. */
  gates: Gate[];
  /** Dry run: how far down the vote-ordered list to look. */
  toRank: number;
}

/** Parses the discovery script's arguments. Defaults reproduce D-015 and D-019 exactly. */
export function parseDiscoverArgs(argv: string[]): DiscoverOptions {
  const has = (name: string) => argv.includes(`--${name}`);
  const str = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const num = (name: string, d: number) => {
    const v = str(name);
    if (v === undefined) return d;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} needs a number, got "${v}"`);
    return n;
  };
  const targets = { hi: num("hi", 500), en: num("en", 1000) };
  const deep = { hi: num("hi-deep", 2000), en: num("en-deep", 4000) };
  const baseVotes = num("deep-min-votes", 50);
  const baseRating = num("deep-min-rating", 6.5);
  const deepGate: Record<string, Gate> = {};
  for (const lang of Object.keys(targets)) {
    deepGate[lang] = {
      minVotes: num(`${lang}-deep-min-votes`, baseVotes),
      minRating: num(`${lang}-deep-min-rating`, baseRating),
    };
  }
  const langs = (str("lang") ?? Object.keys(targets).join(","))
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const l of langs)
    if (!/^[a-z]{2}$/.test(l)) throw new Error(`--lang takes ISO 639-1 codes, got "${l}"`);
  const gatesSpec = str("gates");
  const gates = gatesSpec
    ? parseGates(gatesSpec)
    : [{ minVotes: num("min-votes", 20), minRating: num("min-rating", 6.0) }];
  const only = parseOnly(argv, Object.keys(targets));
  return {
    dryRun: has("dry-run"),
    targets,
    deep,
    deepGate,
    only,
    langs,
    gates,
    toRank: num("to-rank", 4000),
  };
}

/** TMDB ids already in the real catalogue, from catalog.json, discovered.json and tmdb-facts.json. */
export function knownTmdbIds(sources: {
  catalog?: { movies: { id: string }[] };
  discovered?: { films: { tmdbId: number }[] };
  facts?: Record<string, { tmdbId?: number | null }>;
}): Set<number> {
  const ids = new Set<number>();
  for (const m of sources.catalog?.movies ?? []) {
    const hit = /^tmdb-(\d+)$/.exec(m.id);
    if (hit) ids.add(Number(hit[1]));
  }
  for (const f of sources.discovered?.films ?? []) ids.add(f.tmdbId);
  for (const f of Object.values(sources.facts ?? {})) if (f?.tmdbId) ids.add(f.tmdbId);
  return ids;
}

/** Cumulative runtime columns, matching the app's "up to" filter steps (inclusive). */
export const BANDS: (number | null)[] = [...RUNTIME_OPTIONS, null];
export const BAND_LABELS = ["≤ 1 h 40", "≤ 2 h", "≤ 2 h 30", "Any length"];

type Film = { runtime: number | null; genres: readonly Genre[] };

/** Counts per cumulative runtime band. Runtime limits are inclusive, as in the app. */
export function bandCounts(films: Film[]): number[] {
  return BANDS.map(
    (max) => films.filter((f) => max === null || (f.runtime !== null && f.runtime <= max)).length,
  );
}

/** Rows of the counts table: all, comedy (anywhere, as the genre filter matches), comedy first, then each genre. */
export function genreRows(films: Film[]): Record<string, number[]> {
  const rows: Record<string, number[]> = {
    "All genres": bandCounts(films),
    "Comedy (filter match)": bandCounts(films.filter((f) => f.genres.includes("comedy"))),
    "Comedy as first genre": bandCounts(films.filter((f) => f.genres[0] === "comedy")),
  };
  for (const g of GENRES) {
    if (g === "comedy") continue;
    const n = bandCounts(films.filter((f) => f.genres.includes(g)));
    if (n[n.length - 1] > 0) rows[g] = n;
  }
  return rows;
}

/** Labels v by the band it falls in: [start, edges[0] − 1], [edges[0], edges[1] − 1], …, [last, ∞). */
const bucket = (v: number, start: number, edges: number[]) => {
  let lo = start;
  for (const e of edges) {
    if (v < e) return range(lo, e - 1);
    lo = e;
  }
  return range(lo, null);
};
const range = (lo: number, hi: number | null) =>
  hi === null
    ? `${lo.toLocaleString("en-IN")}+`
    : `${lo.toLocaleString("en-IN")}–${hi.toLocaleString("en-IN")}`;
const tally = (keys: string[]) =>
  keys.reduce<Record<string, number>>((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {});

export interface SupplyReport {
  lang: string;
  gate: Gate;
  /** Ranks fetched from TMDB's vote-ordered list (may be fewer than asked if the list ends). */
  scanned: number;
  notInCatalogue: number;
  passGate: number;
  dropped: Record<string, number>;
  added: number;
  /** Of the added films, how many have a TMDB poster. */
  withPoster: number;
  rows: Record<string, number[]>;
  byRank: Record<string, number>;
  byVotes: Record<string, number>;
  byEra: Record<string, number>;
}

/**
 * What a gate would add: films in the scanned list that are not in the catalogue, pass the gate
 * (inclusive) and pass the real run's checks. Every gate-passing candidate must have been checked.
 */
export function supplyReport(
  lang: string,
  scanned: Candidate[],
  known: Set<number>,
  gate: Gate,
): SupplyReport {
  const fresh = scanned.filter((c) => !known.has(c.tmdbId));
  const gated = fresh.filter((c) => passes(c, gate));
  const dropped: Record<string, number> = {};
  const added: Candidate[] = [];
  for (const c of gated) {
    if (c.drop === undefined)
      throw new Error(`Candidate at rank ${c.rank} passes the gate but was never checked`);
    if (c.drop === null) added.push(c);
    else dropped[c.drop] = (dropped[c.drop] ?? 0) + 1;
  }
  const era = (y: number | null) =>
    y === null
      ? "Unknown year"
      : (Object.values(ERAS).find((e) => y >= e.from && y <= e.to)?.label ?? "Unknown year");
  return {
    lang,
    gate,
    scanned: scanned.length,
    notInCatalogue: fresh.length,
    passGate: gated.length,
    dropped,
    added: added.length,
    withPoster: added.filter((c) => c.poster).length,
    rows: genreRows(added),
    byRank: tally(added.map((c) => bucket(c.rank, 1, [501, 1001, 2001, 3001, 4001, 6001]))),
    byVotes: tally(added.map((c) => bucket(c.votes, 0, [10, 20, 30, 50, 100, 500]))),
    byEra: tally(added.map((c) => era(c.year))),
  };
}

const n = (v: number) => v.toLocaleString("en-IN");
/** Oldest first: Before 2000, 2000 to 2014, 2015 onwards. */
const ERA_ORDER = ["classic", "modern", "new"]
  .map((k) => ERAS[k as keyof typeof ERAS].label as string)
  .concat("Unknown year");
/** "k n, k n" in a fixed order, by band start ("501–1,000" sorts by 501), or by count. */
const ord = (rec: Record<string, number>, order: string[] | "band" | "count") => {
  const key = (k: string) =>
    order === "band" ? parseInt(k.replace(/,/g, ""), 10) : Array.isArray(order) ? order.indexOf(k) : 0;
  const entries = Object.entries(rec).sort(([a, x], [b, y]) => (order === "count" ? y - x : key(a) - key(b)));
  return entries.map(([k, v]) => `${k} ${n(v)}`).join(", ") || "none";
};

/**
 * Markdown for one gate: counts only, never a title, synopsis or poster. `baseline` is the same
 * genre table for the language's films in the catalogue today.
 */
export function formatSupply(r: SupplyReport, baseline: Record<string, number[]>): string {
  const head = `| | ${BAND_LABELS.join(" | ")} |\n|---|${BAND_LABELS.map(() => "---:").join("|")}|`;
  const lines = [
    `### ${r.lang} · at least ${n(r.gate.minVotes)} votes, average ${r.gate.minRating.toFixed(1)} or more`,
    "",
    `Scanned ranks 1–${n(r.scanned)} of TMDB's vote-ordered ${r.lang} list. Not in the catalogue: ${n(r.notInCatalogue)}. ` +
      `Pass the gate: ${n(r.passGate)}. Pass the catalogue checks: **${n(r.added)}**, ${n(r.withPoster)} of them with a poster.`,
    `Dropped by the checks: ${ord(r.dropped, "count")}.`,
    "",
    "Films this gate would add:",
    "",
    head,
    ...Object.entries(r.rows).map(([k, v]) => `| ${k} | ${v.map(n).join(" | ")} |`),
    "",
    "Catalogue now → after:",
    "",
    head,
    ...["All genres", "Comedy (filter match)", "Comedy as first genre"].map(
      (k) =>
        `| ${k} | ${(baseline[k] ?? BANDS.map(() => 0))
          .map((b, i) => `${n(b)} → ${n(b + (r.rows[k]?.[i] ?? 0))}`)
          .join(" | ")} |`,
    ),
    "",
    `Added films by rank: ${ord(r.byRank, "band")}.`,
    `By TMDB votes: ${ord(r.byVotes, "band")}.`,
    `By era: ${ord(r.byEra, ERA_ORDER)}.`,
    "",
  ];
  return lines.join("\n");
}
