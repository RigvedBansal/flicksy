import { describe, expect, it } from "vitest";
import {
  checkedLabel,
  isAvailabilityFresh,
  isSafeProviderLink,
  searchUrl,
  streamingLine,
  watchOptions,
} from "@/lib/watch";
import { serviceFor, tmdbIdOf, toEntry } from "../../scripts/lib/providers";
import {
  getCatalog,
  hasServiceData,
  withProviders,
  type Catalog,
  type ProvidersFile,
} from "@/server/catalog";
import type { Availability, Movie } from "@/lib/types";

// Where to watch (DECISIONS.md D-025): TMDB India provider data (by JustWatch), fresh for seven days,
// linking to each service's own search for the title.

const NOW = Date.parse("2026-12-19T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(ms).toISOString();
const sub = (service: Availability["service"], checkedAt = at(NOW - DAY)): Availability => ({
  service,
  kind: "subscription",
  checkedAt,
});

describe("service search links", () => {
  it("fill in the title on each service's own search, on an allowed host", () => {
    const title = "Kabhi Khushi Kabhie Gham & Co: Part 2?";
    for (const s of ["netflix", "prime", "jiohotstar", "sonyliv", "zee5"] as const) {
      const url = searchUrl(s, title);
      expect(isSafeProviderLink(s, url), s).toBe(true);
      // The title can never break out of its query value.
      const u = new URL(url);
      expect([...u.searchParams.values()]).toContain(title);
    }
    expect(searchUrl("netflix", "Up")).toBe("https://www.netflix.com/search?q=Up");
    expect(searchUrl("prime", "Up")).toBe("https://www.primevideo.com/search?phrase=Up");
    expect(searchUrl("jiohotstar", "Up")).toBe("https://www.hotstar.com/in/explore?search_query=Up");
    expect(searchUrl("sonyliv", "Up")).toBe("https://www.sonyliv.com/search?q=Up");
    expect(searchUrl("zee5", "Up")).toBe("https://www.zee5.com/search?q=Up");
  });

  it("refuse unsafe or foreign links", () => {
    expect(isSafeProviderLink("netflix", "http://www.netflix.com/search?q=x")).toBe(false);
    expect(isSafeProviderLink("netflix", "https://user:pw@www.netflix.com/")).toBe(false);
    expect(isSafeProviderLink("netflix", "https://www.netflix.com.evil.test/")).toBe(false);
    expect(isSafeProviderLink("netflix", "https://www.primevideo.com/")).toBe(false);
    expect(isSafeProviderLink("unknown", "https://www.netflix.com/")).toBe(false);
    expect(isSafeProviderLink("netflix", "javascript:alert(1)")).toBe(false);
  });
});

describe("freshness", () => {
  it("treats data older than seven days, or from the future, as unknown", () => {
    expect(isAvailabilityFresh({ checkedAt: at(NOW - 6.9 * DAY) }, NOW)).toBe(true);
    expect(isAvailabilityFresh({ checkedAt: at(NOW - 7.1 * DAY) }, NOW)).toBe(false);
    expect(isAvailabilityFresh({ checkedAt: at(NOW + 2 * DAY) }, NOW)).toBe(false);
    expect(isAvailabilityFresh({ checkedAt: "not a date" }, NOW)).toBe(false);
    expect(isAvailabilityFresh({ checkedAt: "demo" }, NOW)).toBe(true);
  });
});

describe("watch options", () => {
  it("lists fresh subscriptions first in a fixed order, then rentals not already covered", () => {
    const opts = watchOptions(
      [
        { service: "zee5", kind: "rent", checkedAt: at(NOW - DAY) },
        sub("prime"),
        sub("netflix"),
        { service: "prime", kind: "rent", checkedAt: at(NOW - DAY) },
        { service: "sonyliv", kind: "subscription", checkedAt: at(NOW - 9 * DAY) },
      ],
      "Up",
      NOW,
    );
    expect(opts.map((o) => `${o.kind}:${o.service}`)).toEqual([
      "subscription:netflix",
      "subscription:prime",
      "rent:zee5",
    ]);
    expect(streamingLine(opts)).toBe("Netflix · Prime Video");
    expect(checkedLabel(opts)).toBe("checked 18 Dec");
  });

  it("is empty when nothing is known or everything is stale, so screens fall back to copying the title", () => {
    expect(watchOptions([], "Up", NOW)).toEqual([]);
    expect(watchOptions([sub("netflix", at(NOW - 8 * DAY))], "Up", NOW)).toEqual([]);
    expect(streamingLine([])).toBe("");
    expect(checkedLabel([])).toBeNull();
  });

  it("keeps a reviewed direct link when it is safe, and never an unsafe one", () => {
    const good = watchOptions([{ ...sub("netflix"), url: "https://www.netflix.com/title/1" }], "Up", NOW);
    expect(good[0].url).toBe("https://www.netflix.com/title/1");
    const bad = watchOptions([{ ...sub("netflix"), url: "https://evil.test/" }], "Up", NOW);
    expect(bad[0].url).toBe("https://www.netflix.com/search?q=Up");
  });
});

describe("TMDB provider mapping", () => {
  it("maps India provider names to our services, ads plans included", () => {
    expect(serviceFor("Netflix", "subscription")).toBe("netflix");
    expect(serviceFor("Netflix basic with Ads", "subscription")).toBe("netflix");
    expect(serviceFor("Amazon Prime Video", "subscription")).toBe("prime");
    expect(serviceFor("Amazon Prime Video with Ads", "subscription")).toBe("prime");
    expect(serviceFor("Amazon Video", "subscription")).toBeNull();
    expect(serviceFor("Amazon Video", "rent")).toBe("prime");
    expect(serviceFor("JioHotstar", "subscription")).toBe("jiohotstar");
    expect(serviceFor("Disney Plus Hotstar", "subscription")).toBe("jiohotstar");
    expect(serviceFor("Hotstar", "subscription")).toBe("jiohotstar");
    expect(serviceFor("Sony Liv", "subscription")).toBe("sonyliv");
    expect(serviceFor("SonyLIV", "subscription")).toBe("sonyliv");
    expect(serviceFor("Zee5", "subscription")).toBe("zee5");
    expect(serviceFor("Apple TV", "subscription")).toBeNull();
    expect(serviceFor("MUBI", "subscription")).toBeNull();
  });

  it("turns one country's entry into sorted subscription and rental lists", () => {
    const p = (provider_name: string) => ({ provider_id: 1, provider_name });
    expect(
      toEntry({
        flatrate: [p("Netflix"), p("JioHotstar")],
        ads: [p("Netflix basic with Ads")],
        rent: [p("Amazon Video"), p("Netflix")],
        buy: [p("Amazon Video"), p("Apple TV")],
      }),
    ).toEqual({ s: ["jiohotstar", "netflix"], r: ["prime"] });
    expect(toEntry({ rent: [p("Apple TV")] })).toBeNull();
    expect(toEntry(undefined)).toBeNull();
  });

  it("finds a film's TMDB id from its id or the hand-picked facts", () => {
    expect(tmdbIdOf("tmdb-27205", {})).toBe(27205);
    expect(tmdbIdOf("hi-some-film", { "hi-some-film": { tmdbId: 42 } })).toBe(42);
    expect(tmdbIdOf("hi-some-film", { "hi-some-film": { tmdbId: null } })).toBeNull();
    expect(tmdbIdOf("hi-unknown", {})).toBeNull();
  });
});

describe("loading provider data into the catalogue", () => {
  const copy = (): Catalog => {
    const c = getCatalog();
    const movies: Movie[] = c.movies.slice(0, 3).map((m) => ({ ...m, availability: [] }));
    return { ...c, movies, byId: new Map(movies.map((m) => [m.id, m])) };
  };
  const file = (over: Partial<ProvidersFile>): ProvidersFile => ({
    version: 1,
    region: "IN",
    checkedAt: at(NOW - DAY),
    source: "test",
    films: {},
    ...over,
  });

  it("sets each listed film's availability, ignoring unknown films and services", () => {
    const c = copy();
    const [a, b] = c.movies;
    const n = withProviders(
      c,
      file({
        films: {
          [a.id]: { s: ["netflix", "nope"], r: ["prime"] },
          [b.id]: { s: [] },
          ghost: { s: ["zee5"] },
        },
      }),
    );
    expect(n).toBe(1);
    expect(a.availability).toEqual([
      { service: "netflix", kind: "subscription", checkedAt: at(NOW - DAY) },
      { service: "prime", kind: "rent", checkedAt: at(NOW - DAY) },
    ]);
    expect(b.availability).toEqual([]);
    expect(hasServiceData(c, NOW)).toBe(true);
    // A week later the same data is unknown: no filter, no links.
    expect(hasServiceData(c, NOW + 8 * DAY)).toBe(false);
  });

  it("adds nothing from a file that was never fetched or is for another country", () => {
    const c = copy();
    const id = c.movies[0].id;
    expect(withProviders(c, file({ checkedAt: null, films: { [id]: { s: ["netflix"] } } }))).toBe(0);
    expect(withProviders(c, file({ region: "US", films: { [id]: { s: ["netflix"] } } }))).toBe(0);
    expect(c.movies[0].availability).toEqual([]);
  });
});
