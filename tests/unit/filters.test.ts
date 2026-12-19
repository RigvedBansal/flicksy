import { describe, expect, it } from "vitest";
import { buildDeck, describeLimit, eligibleMovies } from "@/server/deck";
import { parseSettings } from "@/server/settings";
import { DEFAULT_SETTINGS, normalizeSettings, type Movie, type RoomSettings } from "@/lib/types";

const film = (id: string, genres: Movie["genres"], year: number | null): Movie => ({
  id,
  title: id,
  year,
  language: "hi",
  runtime: 110,
  genres,
  tags: [],
  moods: [],
  blurb: "b",
  franchise: null,
  poster: null,
  availability: [],
});
const movies = [
  film("c1", ["comedy"], 2018),
  film("c2", ["comedy", "horror"], 2018),
  film("h1", ["horror"], 2010),
  film("d1", ["drama"], 1995),
  film("d2", ["drama", "romance"], 2005),
  film("u1", ["thriller"], null),
];
const s = (p: Partial<RoomSettings>) => ({ ...DEFAULT_SETTINGS, ...p });
const ids = (p: Partial<RoomSettings>) => eligibleMovies(movies, s(p), new Set(), 0).map((m) => m.id);

describe("genre and era filters", () => {
  it("'Only these genres' keeps films with any picked genre", () => {
    expect(ids({ genres: ["comedy", "romance"] })).toEqual(["c1", "c2", "d2"]);
  });
  it("'Not tonight' removes any film that has the genre, even partly", () => {
    expect(ids({ avoidGenres: ["horror"] })).toEqual(["c1", "d1", "d2", "u1"]);
    expect(ids({ genres: ["comedy"], avoidGenres: ["horror"] })).toEqual(["c1"]);
  });
  it("eras are alternatives, inclusive at the edges, and unknown years never pass", () => {
    expect(ids({ eras: ["classic"] })).toEqual(["d1"]);
    expect(ids({ eras: ["new", "classic"] })).toEqual(["c1", "c2", "d1"]);
    expect(ids({ eras: ["modern"] })).toEqual(["h1", "d2"]);
    expect(eligibleMovies([film("e", ["drama"], 2015)], s({ eras: ["new"] }), new Set(), 0)).toHaveLength(1);
    expect(eligibleMovies([film("e", ["drama"], 2014)], s({ eras: ["new"] }), new Set(), 0)).toHaveLength(0);
  });
  it("names the filter that is limiting most", () => {
    const lim = describeLimit(movies, s({ avoidGenres: ["comedy", "drama"], eras: ["new"] }), new Set(), 0);
    expect(lim.eligibleCount).toBe(0);
    expect(lim.message).toMatch(/^No films match\. A round needs at least 5\. The tightest filter/);
  });
  it("never builds a deck that breaks the avoid list", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      film(`m${i}`, i % 3 ? ["comedy"] : ["horror", "comedy"], 2000 + (i % 20)),
    );
    const deck = buildDeck(many, s({ avoidGenres: ["horror"] }), "seed", new Set(), 0);
    expect(deck.length).toBe(10);
    expect(deck.every((m) => !m.genres.includes("horror"))).toBe(true);
  });
});

describe("settings validation", () => {
  it("accepts the new filters and fills defaults for old rooms", () => {
    expect(parseSettings({ genres: ["comedy"], avoidGenres: ["horror"], eras: ["new"] })).toMatchObject({
      genres: ["comedy"],
      avoidGenres: ["horror"],
      eras: ["new"],
    });
    expect(normalizeSettings({ languages: ["hi"] } as never)).toEqual({
      ...DEFAULT_SETTINGS,
      languages: ["hi"],
    });
  });
  it("rejects unknown values and a genre that is both wanted and avoided", () => {
    expect(parseSettings({ genres: ["western"] })).toBeNull();
    expect(parseSettings({ eras: ["1980s"] })).toBeNull();
    expect(parseSettings({ genres: ["horror"], avoidGenres: ["horror"] })).toBeNull();
  });
});
