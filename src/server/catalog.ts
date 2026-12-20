import { readFileSync } from "node:fs";
import path from "node:path";
import { GENRES, MOODS, SERVICES, type Availability, type Movie } from "@/lib/types";
import { isAvailabilityFresh, isSafeProviderLink } from "@/lib/watch";
import demoCatalog from "../../catalog/demo-catalog.json";
import realCatalog from "../../catalog/real/catalog.json";
import realProviders from "../../catalog/real/providers.json";
import { votesFor } from "./signals";

export interface Catalog {
  version: string;
  demo: boolean;
  source: string;
  movies: Movie[];
  byId: Map<string, Movie>;
}

export const SUPPORTED_LANGUAGES = ["hi", "en", "ta", "te", "ml", "kn", "bn", "mr", "pa", "gu"];

// Link safety and freshness live in src/lib/watch.ts so the browser can use them too (D-025).
export {
  ALLOWED_LINK_HOSTS,
  PROVIDER_FRESH_DAYS,
  isAvailabilityFresh,
  isSafeProviderLink,
} from "@/lib/watch";

export interface ValidationIssue {
  row: number;
  id: string | null;
  field: string;
  problem: string;
}

/** Validates raw movie-like objects; returns clean movies plus a report of problems. */
export function validateMovies(raw: unknown[]): { movies: Movie[]; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const movies: Movie[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Map<string, string>();
  const thisYear = new Date().getFullYear();

  raw.forEach((r, i) => {
    const row = i + 1;
    const o = (r ?? {}) as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id.trim() : "";
    const add = (field: string, problem: string) => issues.push({ row, id: id || null, field, problem });
    let ok = true;

    if (!id || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
      add("id", "missing or invalid id (letters, numbers, - and _ only)");
      ok = false;
    } else if (seenIds.has(id)) {
      add("id", "duplicate id");
      ok = false;
    }
    const title = typeof o.title === "string" ? o.title.trim() : "";
    if (!title || title.length > 120) {
      add("title", "missing or too long");
      ok = false;
    }
    const year = o.year === null || o.year === undefined || o.year === "" ? null : Number(o.year);
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > thisYear + 1)) {
      add("year", "invalid year");
      ok = false;
    }
    const titleKey = `${title.toLowerCase()}|${year ?? ""}`;
    if (title && seenTitles.has(titleKey)) add("title", `possible duplicate of ${seenTitles.get(titleKey)}`);

    const language =
      typeof o.language === "string" && o.language.trim() ? o.language.trim().toLowerCase() : null;
    if (language !== null && !SUPPORTED_LANGUAGES.includes(language)) {
      add("language", `unsupported language "${language}"`);
      ok = false;
    }
    const runtime =
      o.runtime === null || o.runtime === undefined || o.runtime === "" ? null : Number(o.runtime);
    if (runtime !== null && (!Number.isInteger(runtime) || runtime < 40 || runtime > 300)) {
      add("runtime", "invalid runtime (expected whole minutes between 40 and 300)");
      ok = false;
    }
    const genres = Array.isArray(o.genres) ? o.genres.map(String) : [];
    for (const g of genres) {
      if (!(GENRES as readonly string[]).includes(g)) {
        add("genres", `unsupported genre "${g}"`);
        ok = false;
      }
    }
    const moods = Array.isArray(o.moods) ? o.moods.map(String) : [];
    for (const m of moods) {
      if (!(m in MOODS)) {
        add("moods", `unsupported mood "${m}"`);
        ok = false;
      }
    }
    const tags = Array.isArray(o.tags) ? o.tags.map((t) => String(t).trim()).filter(Boolean) : [];
    if (tags.some((t) => t.length > 24)) {
      add("tags", "tag longer than 24 characters");
      ok = false;
    }
    const blurb = typeof o.blurb === "string" ? o.blurb.trim() : "";
    if (!blurb || blurb.length > 160) {
      add("blurb", "missing or longer than 160 characters");
      ok = false;
    }
    const poster = typeof o.poster === "string" && o.poster.trim() ? o.poster.trim() : null;
    if (poster && !(poster.startsWith("/posters/") || poster.startsWith("https://"))) {
      add("poster", "poster must be a local /posters/ path or an https URL you have rights to use");
      ok = false;
    }
    const availability: Availability[] = [];
    if (Array.isArray(o.availability)) {
      for (const a of o.availability as Record<string, unknown>[]) {
        const service = String(a?.service ?? "");
        const kind = String(a?.kind ?? "");
        const checkedAt = String(a?.checkedAt ?? "");
        const url = typeof a?.url === "string" && a.url ? a.url : undefined;
        if (!(service in SERVICES)) {
          add("availability", `unsupported service "${service}"`);
          ok = false;
          continue;
        }
        if (kind !== "subscription" && kind !== "rent") {
          add("availability", `kind must be subscription or rent, got "${kind}"`);
          ok = false;
          continue;
        }
        if (checkedAt !== "demo" && Number.isNaN(Date.parse(checkedAt))) {
          add("availability", "checkedAt must be an ISO date");
          ok = false;
          continue;
        }
        if (url && !isSafeProviderLink(service, url)) {
          add("availability", `unsafe or unrecognised link for ${service}: ${url}`);
          ok = false;
          continue;
        }
        availability.push({
          service: service as Availability["service"],
          kind,
          checkedAt,
          ...(url ? { url } : {}),
        });
      }
    }
    if (!ok) return;
    seenIds.add(id);
    seenTitles.set(titleKey, id);
    movies.push({
      id,
      title,
      year,
      language,
      runtime,
      genres: genres as Movie["genres"],
      tags: tags.slice(0, 2),
      moods: moods as Movie["moods"],
      blurb,
      franchise:
        typeof o.franchise === "string" && o.franchise.trim() ? o.franchise.trim().toLowerCase() : null,
      poster,
      availability,
    });
  });
  return { movies, issues };
}

function build(data: { version: string; demo: boolean; source: string; movies: unknown[] }): Catalog {
  const { movies, issues } = validateMovies(data.movies);
  if (issues.some((i) => i.problem !== "" && !i.problem.startsWith("possible duplicate"))) {
    throw new Error(`Catalogue ${data.version} failed validation: ${JSON.stringify(issues.slice(0, 5))}`);
  }
  return {
    version: data.version,
    demo: data.demo,
    source: data.source,
    movies,
    byId: new Map(movies.map((m) => [m.id, m])),
  };
}

let cached: Catalog | null = null;

export function getCatalog(): Catalog {
  if (cached) return cached;
  // Default is the reviewed real catalogue. Tests pin "demo" (fictional films, labelled as such).
  const choice = process.env.FLICKSY_CATALOG || "real";
  if (choice === "demo") {
    cached = build(demoCatalog as never);
  } else if (choice === "real") {
    cached = build({ ...(realCatalog as never as Parameters<typeof build>[0]), demo: false });
    withProviders(cached, realProviders as ProvidersFile);
  } else {
    const file = path.resolve(process.cwd(), choice);
    const data = JSON.parse(readFileSync(file, "utf8"));
    cached = build({ ...data, demo: false });
  }
  return cached;
}

/** India streaming data written by `npm run catalog:providers` (D-025). */
export interface ProvidersFile {
  version: number;
  region: string;
  /** ISO time of the fetch, or null before the first run. */
  checkedAt: string | null;
  source: string;
  /** Film id → subscription services (s) and rental services (r). */
  films: Record<string, { s?: string[]; r?: string[] }>;
}

/**
 * Replaces each film's availability with the fetched India data. Unknown services are ignored, and a
 * file without a date adds nothing. Freshness is judged where the data is used, so stale data simply
 * stops showing.
 */
export function withProviders(catalog: Catalog, file: ProvidersFile): number {
  if (!file?.checkedAt || Number.isNaN(Date.parse(file.checkedAt)) || file.region !== "IN") return 0;
  const checkedAt = file.checkedAt;
  let n = 0;
  for (const [id, entry] of Object.entries(file.films ?? {})) {
    const m = catalog.byId.get(id);
    if (!m) continue;
    const availability: Availability[] = [];
    for (const [kind, list] of [
      ["subscription", entry.s],
      ["rent", entry.r],
    ] as const) {
      for (const service of list ?? []) {
        if (service in SERVICES)
          availability.push({ service: service as keyof typeof SERVICES, kind, checkedAt });
      }
    }
    if (availability.length) {
      m.availability = availability;
      n++;
    }
  }
  return n;
}

/** True when at least one film has fresh subscription data, so the services filter is meaningful. */
export function hasServiceData(catalog: Catalog, now: number): boolean {
  return catalog.movies.some((m) =>
    m.availability.some((a) => a.kind === "subscription" && isAvailabilityFresh(a, now)),
  );
}

export interface FeaturedFilm {
  id: string;
  title: string;
  year: number | null;
  poster: string;
}

/** Fisher–Yates on a copy, with an injectable random source for tests. */
function shuffled<T>(xs: T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Posters for the home page's rotating fan. Takes the `top` most-voted films with a poster in each
 * original language (TMDB vote counts from signals.json, D-018), so the art is films people know,
 * then samples `perLanguage` of them at random and interleaves the languages. Called per request,
 * so every visit gets a different line-up. Films without vote data (the demo catalogue) keep
 * catalogue order before sampling.
 */
export function heroPool(
  catalog: Catalog,
  {
    top = 40,
    perLanguage = 12,
    rng = Math.random,
  }: { top?: number; perLanguage?: number; rng?: () => number } = {},
): FeaturedFilm[] {
  const byLang = new Map<string, Movie[]>();
  for (const m of catalog.movies) {
    if (!m.poster || m.poster.includes("does-not-exist")) continue;
    const k = m.language ?? "other";
    byLang.set(k, [...(byLang.get(k) ?? []), m]);
  }
  const lists = [...byLang.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([, films]) => {
      const ranked = films
        .map((m, i) => ({ m, i, votes: votesFor(m.id) }))
        .sort((a, b) => b.votes - a.votes || a.i - b.i)
        .slice(0, top)
        .map((x) => x.m);
      return shuffled(ranked, rng).slice(0, perLanguage);
    });
  if (lists.length > 1 && rng() < 0.5) lists.reverse();
  const out: FeaturedFilm[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const m = l[i];
      if (m) out.push({ id: m.id, title: m.title, year: m.year, poster: m.poster! });
    }
  }
  return out;
}
