/**
 * Where to watch (DECISIONS.md D-025). Shared by the server and the browser.
 *
 * Availability comes from TMDB's India watch-provider data, which JustWatch supplies. An offline script
 * writes it with the date it was fetched. Data older than seven days counts as unknown (CLAUDE.md), so
 * its links and the services filter disappear rather than pointing at a film that may have left.
 *
 * TMDB gives no direct link to a film's page on each service, so a button opens that service's own
 * search with the title filled in. Each search address was checked by hand on 19 Dec 2026.
 */
import { SERVICES, type Availability, type Service } from "./types";

export const PROVIDER_FRESH_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Outbound links must be https and on a known host for that service. */
export const ALLOWED_LINK_HOSTS: Record<string, string[]> = {
  netflix: ["www.netflix.com", "netflix.com"],
  prime: ["www.primevideo.com", "primevideo.com", "www.amazon.in"],
  jiohotstar: ["www.hotstar.com", "hotstar.com", "www.jiohotstar.com", "jiohotstar.com"],
  sonyliv: ["www.sonyliv.com", "sonyliv.com"],
  zee5: ["www.zee5.com", "zee5.com"],
};

const SEARCH: Record<Service, (q: string) => string> = {
  netflix: (q) => `https://www.netflix.com/search?q=${q}`,
  prime: (q) => `https://www.primevideo.com/search?phrase=${q}`,
  jiohotstar: (q) => `https://www.hotstar.com/in/explore?search_query=${q}`,
  sonyliv: (q) => `https://www.sonyliv.com/search?q=${q}`,
  zee5: (q) => `https://www.zee5.com/search?q=${q}`,
};

/** The service's own search page with the title filled in. */
export function searchUrl(service: Service, title: string): string {
  return SEARCH[service](encodeURIComponent(title.trim()));
}

export function isSafeProviderLink(service: string, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  return (ALLOWED_LINK_HOSTS[service] ?? []).includes(parsed.hostname.toLowerCase());
}

/**
 * Provider facts older than seven days are treated as unknown. Fictional demo data ("demo") counts as
 * fresh because it is clearly labelled as fake. A date more than a day in the future is rejected.
 */
export function isAvailabilityFresh(a: Pick<Availability, "checkedAt">, now: number): boolean {
  if (a.checkedAt === "demo") return true;
  const t = Date.parse(a.checkedAt);
  if (Number.isNaN(t)) return false;
  return now - t <= PROVIDER_FRESH_DAYS * DAY_MS && t <= now + DAY_MS;
}

export interface WatchOption {
  service: Service;
  name: string;
  kind: "subscription" | "rent";
  url: string;
  /** ISO date, or "demo". */
  checkedAt: string;
}

const ORDER = Object.keys(SERVICES) as Service[];

/**
 * Fresh, safe ways to watch a film, subscriptions first, in a fixed service order. A rental is left out
 * when the same service already has the film on its subscription.
 */
export function watchOptions(availability: Availability[], title: string, now: number): WatchOption[] {
  const out: WatchOption[] = [];
  const seen = new Set<string>();
  for (const kind of ["subscription", "rent"] as const) {
    for (const service of ORDER) {
      const a = availability.find(
        (x) => x.service === service && x.kind === kind && isAvailabilityFresh(x, now),
      );
      if (!a || seen.has(service)) continue;
      const url = a.url && isSafeProviderLink(service, a.url) ? a.url : searchUrl(service, title);
      if (!isSafeProviderLink(service, url)) continue;
      seen.add(service);
      out.push({ service, name: SERVICES[service], kind, url, checkedAt: a.checkedAt });
    }
  }
  return out;
}

/** "Netflix · Prime Video" for a card, subscriptions only. Empty when nothing fresh is known. */
export function streamingLine(options: WatchOption[]): string {
  return options
    .filter((o) => o.kind === "subscription")
    .map((o) => o.name)
    .join(" · ");
}

/** "checked 19 Dec" for the JustWatch credit. */
export function checkedLabel(options: WatchOption[]): string | null {
  const dates = options.map((o) => o.checkedAt).filter((d) => d !== "demo");
  if (!dates.length) return null;
  const latest = dates.sort().at(-1)!;
  const d = new Date(latest);
  return `checked ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
}
