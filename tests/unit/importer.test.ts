import { describe, expect, it } from "vitest";
import { parseCsv, pickMatch, toCurated, type TmdbCandidate } from "@/server/importer";
import { validateMovies } from "@/server/catalog";
import { readFileSync } from "node:fs";

const c = (id: number, title: string, lang: string, date: string, original = title): TmdbCandidate => ({
  id,
  title,
  original_title: original,
  original_language: lang,
  release_date: date,
});

describe("CSV parsing", () => {
  it("handles quotes, commas and doubled quotes inside fields, CRLF and blank lines", () => {
    const rows = parseCsv('id,title,blurb\r\na,"Hello, world","She said ""hi"""\r\n\r\nb,Plain,x\n');
    expect(rows).toEqual([
      { id: "a", title: "Hello, world", blurb: 'She said "hi"' },
      { id: "b", title: "Plain", blurb: "x" },
    ]);
  });
  it("turns ; lists into arrays", () => {
    const r = toCurated({
      id: "x",
      title: "T",
      year: "2001",
      language: "hi",
      genres: "comedy; drama",
      moods: "",
      tags: "A;B",
      blurb: "b",
      franchise: "",
    });
    expect(r).toMatchObject({
      year: 2001,
      genres: ["comedy", "drama"],
      moods: [],
      tags: ["A", "B"],
      franchise: null,
    });
  });
});

describe("TMDB matching", () => {
  const row = toCurated({ id: "x", title: "Drishyam", year: "2015", language: "hi" });
  it("picks the same-language film from the right year", () => {
    expect(
      pickMatch(row, [c(1, "Drishyam", "ml", "2013-12-19"), c(2, "Drishyam", "hi", "2015-07-31")]),
    ).toEqual({ status: "matched", tmdbId: 2 });
  });
  it("leaves unclear cases for a person", () => {
    expect(pickMatch(row, [])).toEqual({ status: "not_found" });
    expect(pickMatch(row, [c(1, "Drishyam", "ml", "2013-12-19")]).status).toBe("mismatch");
    expect(
      pickMatch(row, [c(1, "Drishyam", "hi", "2015-01-01"), c(2, "Drishyam", "hi", "2015-06-01")]),
    ).toEqual({ status: "ambiguous", count: 2 });
  });
  it("breaks same-title ties only when one film is clearly the well-known one", () => {
    const a = { ...c(5, "Drishyam", "hi", "2015-01-01"), vote_count: 900 };
    const b = { ...c(6, "Drishyam", "hi", "2015-06-01"), vote_count: 12 };
    expect(pickMatch(row, [b, a])).toEqual({ status: "matched", tmdbId: 5 });
    expect(
      pickMatch(row, [
        { ...a, vote_count: 100 },
        { ...b, vote_count: 60 },
      ]).status,
    ).toBe("ambiguous");
  });
  it("accepts a one-year difference and prefers an exact title", () => {
    expect(
      pickMatch(row, [c(3, "Drishyam Returns", "hi", "2016-01-01"), c(4, "Drishyam", "hi", "2014-12-30")]),
    ).toEqual({ status: "matched", tmdbId: 4 });
  });
});

describe("curated real selection", () => {
  it("every curated row is valid, Hindi or English, with an original blurb and two tags", () => {
    const rows = parseCsv(readFileSync("catalog/real/selection.csv", "utf8")).map(toCurated);
    const { movies, issues } = validateMovies(rows.map((r) => ({ ...r, poster: null, availability: [] })));
    expect(issues.filter((i) => !i.problem.startsWith("possible duplicate"))).toEqual([]);
    expect(movies.length).toBeGreaterThanOrEqual(60);
    expect(new Set(movies.map((m) => m.language))).toEqual(new Set(["hi", "en"]));
    for (const m of movies) expect(m.tags).toHaveLength(2);
  });
  it("the template validates", () => {
    const rows = parseCsv(readFileSync("catalog/template.csv", "utf8")).map(toCurated);
    expect(validateMovies(rows.map((r) => ({ ...r, poster: null, availability: [] }))).issues).toEqual([]);
  });
});

import { mapGenres, moodsFor, shortBlurb, tagsFor } from "@/server/importer";

describe("scripted discovery mapping", () => {
  it("maps TMDB genres, merges duplicates and flags TV films", () => {
    expect(mapGenres([35, 10749, 14, 12])).toEqual({
      genres: ["comedy", "romance", "adventure"],
      tvMovie: false,
    });
    expect(mapGenres([18, 10770]).tvMovie).toBe(true);
    expect(mapGenres([99999]).genres).toEqual([]);
  });
  it("derives two tags and up to three moods", () => {
    expect(tagsFor(["comedy", "romance", "drama"])).toEqual(["Comedy", "Romance"]);
    expect(tagsFor(["horror"])).toHaveLength(2);
    expect(moodsFor(["mystery", "comedy", "horror", "family"])).toEqual(["thrill", "think", "laugh"]);
  });
  it("keeps descriptions within 160 characters on sentence or word boundaries", () => {
    expect(shortBlurb("Too short.")).toBeNull();
    expect(shortBlurb(null)).toBeNull();
    const two =
      "A cook loses her restaurant in one night. She starts again in a food truck. " + "x ".repeat(80);
    expect(shortBlurb(two)).toBe(
      "A cook loses her restaurant in one night. She starts again in a food truck.",
    );
    const long = "word ".repeat(60);
    const b = shortBlurb(long)!;
    expect(b.length).toBeLessThanOrEqual(160);
    expect(b.endsWith("…")).toBe(true);
    expect(b).not.toMatch(/ …$/);
  });
});
