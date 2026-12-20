/**
 * Pure helpers for `npm run catalog:providers` (DECISIONS.md D-025). No network, so they can be tested.
 * TMDB's watch-provider data comes from JustWatch and must be credited to JustWatch wherever it's shown.
 */
import type { Service } from "@/lib/types";

export interface TmdbProvider {
  provider_id: number;
  provider_name: string;
}

/** One country's entry from /movie/{id}/watch/providers. */
export interface TmdbRegion {
  link?: string;
  flatrate?: TmdbProvider[];
  ads?: TmdbProvider[];
  free?: TmdbProvider[];
  rent?: TmdbProvider[];
  buy?: TmdbProvider[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Maps a TMDB provider name to one of our services. Plans with ads count as the same service, because
 * a household with that plan watches on the same app. "Amazon Video" is the Prime Video store, so it
 * counts only for rentals.
 */
export function serviceFor(name: string, kind: "subscription" | "rent"): Service | null {
  const n = norm(name);
  if (n.startsWith("netflix")) return "netflix";
  if (n.startsWith("amazonprimevideo")) return "prime";
  if (n === "amazonvideo") return kind === "rent" ? "prime" : null;
  if (/^(jiohotstar|hotstar|disneyplushotstar|jiocinema)/.test(n)) return "jiohotstar";
  if (n.startsWith("sonyliv")) return "sonyliv";
  if (n.startsWith("zee5")) return "zee5";
  return null;
}

export interface FilmProviders {
  s?: Service[];
  r?: Service[];
}

/** Our services for one film in one region, or null when none apply. Sorted for stable diffs. */
export function toEntry(region: TmdbRegion | undefined): FilmProviders | null {
  if (!region) return null;
  const pick = (lists: (TmdbProvider[] | undefined)[], kind: "subscription" | "rent") =>
    [...new Set(lists.flatMap((l) => l ?? []).map((p) => serviceFor(p.provider_name, kind)))]
      .filter((x): x is Service => !!x)
      .sort();
  const s = pick([region.flatrate, region.ads], "subscription");
  const r = pick([region.rent, region.buy], "rent").filter((x) => !s.includes(x));
  if (!s.length && !r.length) return null;
  return { ...(s.length ? { s } : {}), ...(r.length ? { r } : {}) };
}

/** TMDB id for a catalogue film: from a "tmdb-123" id, or from the hand-picked facts file. */
export function tmdbIdOf(id: string, facts: Record<string, { tmdbId?: number | null }>): number | null {
  const m = id.match(/^tmdb-(\d+)$/);
  if (m) return Number(m[1]);
  const f = facts[id]?.tmdbId;
  return typeof f === "number" && f > 0 ? f : null;
}

/** Provider names (not titles) that matched none of our services, most common first. */
export function unmatched(region: TmdbRegion | undefined, into: Map<string, number>) {
  for (const p of [...(region?.flatrate ?? []), ...(region?.ads ?? [])]) {
    if (!serviceFor(p.provider_name, "subscription"))
      into.set(p.provider_name, (into.get(p.provider_name) ?? 0) + 1);
  }
}
