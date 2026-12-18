/**
 * Catalogue import helpers. Pure functions so they can be unit-tested without the network.
 * The script in scripts/import-catalog.ts does the file and TMDB work.
 */

/** Minimal RFC 4180 CSV parser: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some((f) => f.trim() !== "")) rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

const list = (s: string | undefined) =>
  (s ?? "")
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);

/** One curated row, as written by a human, before any TMDB facts are added. */
export interface CuratedRow {
  id: string;
  title: string;
  year: number | null;
  language: string | null;
  genres: string[];
  moods: string[];
  tags: string[];
  blurb: string;
  franchise: string | null;
}

export function toCurated(r: Record<string, string>): CuratedRow {
  return {
    id: r.id ?? "",
    title: r.title ?? "",
    year: r.year ? Number(r.year) : null,
    language: r.language || null,
    genres: list(r.genres),
    moods: list(r.moods),
    tags: list(r.tags),
    blurb: r.blurb ?? "",
    franchise: r.franchise || null,
  };
}

export interface TmdbCandidate {
  id: number;
  title: string;
  original_title: string;
  original_language: string;
  release_date: string;
  vote_count?: number;
}

export type MatchResult =
  | { status: "matched"; tmdbId: number }
  | { status: "not_found" }
  | { status: "ambiguous"; count: number }
  | { status: "mismatch"; reason: string };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Picks the TMDB record for a curated row. Requires the same original language and a release year
 * within one year. Prefers an exact title match. Anything unclear is left for a human to review.
 */
export function pickMatch(row: CuratedRow, results: TmdbCandidate[]): MatchResult {
  if (!results.length) return { status: "not_found" };
  const yearOf = (c: TmdbCandidate) => Number(c.release_date?.slice(0, 4)) || null;
  const close = results.filter((c) => {
    const y = yearOf(c);
    return row.year === null || (y !== null && Math.abs(y - row.year) <= 1);
  });
  if (!close.length) return { status: "mismatch", reason: "no result within a year of the curated year" };
  const sameLang = close.filter((c) => !row.language || c.original_language === row.language);
  if (!sameLang.length)
    return { status: "mismatch", reason: "original language differs from the curated language" };
  const want = norm(row.title);
  const exact = sameLang.filter((c) => norm(c.title) === want || norm(c.original_title) === want);
  const pool = exact.length ? exact : sameLang;
  if (pool.length === 1) return { status: "matched", tmdbId: pool[0].id };
  const exactYear = pool.filter((c) => yearOf(c) === row.year);
  if (exactYear.length === 1) return { status: "matched", tmdbId: exactYear[0].id };
  // Same title and year (sequels, shorts, remakes): accept the clearly best-known one, else ask a person.
  const ranked = [...(exactYear.length ? exactYear : pool)].sort(
    (a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0),
  );
  const [first, second] = ranked;
  if ((first.vote_count ?? 0) >= 50 && (first.vote_count ?? 0) >= 5 * Math.max(1, second?.vote_count ?? 0)) {
    return { status: "matched", tmdbId: first.id };
  }
  return { status: "ambiguous", count: pool.length };
}

export const TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w500";

/** TMDB facts may be cached for at most six months (TMDB API terms §1.C). We refresh well before. */
export const TMDB_MAX_AGE_DAYS = 150;
