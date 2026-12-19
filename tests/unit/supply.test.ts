import { describe, expect, it } from "vitest";
import {
  bandCounts,
  filmCheck,
  formatSupply,
  genreRows,
  knownTmdbIds,
  loosest,
  parseDiscoverArgs,
  parseGates,
  supplyReport,
  toCandidate,
  type Candidate,
  type DetailsLike,
  type ListResult,
} from "../../scripts/lib/supply";
import { mergeLanguages, oldestFetch, parseOnly } from "../../scripts/lib/merge";

/** Fictional TMDB-shaped answers. Titles and synopses are marked so a leak would show. */
const SECRET_TITLE = "SECRET-TITLE";
const SECRET_SYNOPSIS = "SECRET-SYNOPSIS sentence that is long enough to count as a synopsis.";
const COMEDY = 35;
const DRAMA = 18;
const HORROR = 27;
const TV = 10770;

const result = (
  id: number,
  votes: number,
  rating: number,
  year = 2010,
): ListResult & Record<string, unknown> => ({
  id,
  vote_count: votes,
  vote_average: rating,
  release_date: `${year}-05-01`,
  title: `${SECRET_TITLE}-${id}`,
  overview: SECRET_SYNOPSIS,
  poster_path: "/secret-poster.jpg",
});
const details = (runtime: number | null, genreIds: number[], o: Partial<DetailsLike> = {}): DetailsLike => ({
  status: "Released",
  runtime,
  overview: SECRET_SYNOPSIS,
  genres: genreIds.map((id) => ({ id })),
  poster_path: "/secret-poster.jpg",
  ...o,
});

describe("dry-run arguments", () => {
  it("defaults reproduce D-015 and D-019 and are not a dry run", () => {
    const o = parseDiscoverArgs([]);
    expect(o.dryRun).toBe(false);
    expect(o.targets).toEqual({ hi: 500, en: 1000 });
    expect(o.deep).toEqual({ hi: 2000, en: 4000 });
    expect(o.deepGate).toEqual({
      hi: { minVotes: 50, minRating: 6.5 },
      en: { minVotes: 50, minRating: 6.5 },
    });
  });

  it("reads the dry-run form from the brief", () => {
    const o = parseDiscoverArgs(
      "--dry-run --lang hi --min-votes 20 --min-rating 6.0 --to-rank 4000".split(" "),
    );
    expect(o).toMatchObject({
      dryRun: true,
      langs: ["hi"],
      toRank: 4000,
      gates: [{ minVotes: 20, minRating: 6 }],
    });
  });

  it("compares several gates in one run, and lets one language have its own deep gate", () => {
    const o = parseDiscoverArgs(["--dry-run", "--gates", "50:6.5, 20:6.0", "--hi-deep-min-votes", "20"]);
    expect(o.gates).toEqual([
      { minVotes: 50, minRating: 6.5 },
      { minVotes: 20, minRating: 6 },
    ]);
    expect(o.deepGate.hi).toEqual({ minVotes: 20, minRating: 6.5 });
    expect(o.deepGate.en).toEqual({ minVotes: 50, minRating: 6.5 });
    expect(loosest(o.gates)).toEqual({ minVotes: 20, minRating: 6 });
  });

  it("rejects bad input instead of guessing", () => {
    expect(() => parseGates("20-6")).toThrow(/votes:rating/);
    expect(() => parseGates("20:11")).toThrow(/out of 10/);
    expect(() => parseDiscoverArgs(["--to-rank", "lots"])).toThrow(/number/);
    expect(() => parseDiscoverArgs(["--lang", "hindi"])).toThrow(/ISO/);
  });
});

describe("the checks a real run applies", () => {
  it("passes a released feature film with a genre, a runtime and a synopsis", () => {
    expect(filmCheck("A title", details(110, [COMEDY, DRAMA]))).toEqual({
      drop: null,
      genres: ["comedy", "drama"],
    });
  });

  it("gives the same reasons as the real run", () => {
    expect(filmCheck("t", null).drop).toBe("details unavailable");
    expect(filmCheck("t", details(110, [COMEDY], { status: "Post Production" })).drop).toBe("not released");
    expect(filmCheck("t", details(110, [COMEDY, TV])).drop).toBe("TV film");
    expect(filmCheck("t", details(110, [])).drop).toBe("no genre");
    expect(filmCheck("t", details(45, [COMEDY])).drop).toBe("runtime missing or unusual");
    expect(filmCheck("t", details(null, [COMEDY])).drop).toBe("runtime missing or unusual");
    expect(filmCheck("t", details(110, [COMEDY], { overview: "Too short." })).drop).toBe("no synopsis");
    expect(filmCheck("  ", details(110, [COMEDY])).drop).toBe("title");
  });

  it("keeps no TMDB text on a candidate", () => {
    const c = toCandidate(result(7, 30, 6.4), 812, details(118, [COMEDY]));
    expect(c).toEqual({
      tmdbId: 7,
      rank: 812,
      votes: 30,
      rating: 6.4,
      year: 2010,
      runtime: 118,
      genres: ["comedy"],
      poster: true,
      drop: null,
    });
    expect(JSON.stringify(c)).not.toMatch(/SECRET/);
    expect(toCandidate(result(8, 5, 5), 900).drop).toBeUndefined();
  });
});

describe("supply counts", () => {
  const known = knownTmdbIds({
    catalog: { movies: [{ id: "tmdb-1" }, { id: "hi-hand-picked" }] },
    discovered: { films: [{ tmdbId: 2 }] },
    facts: { "hi-hand-picked": { tmdbId: 3 }, "hi-unmatched": { tmdbId: null } },
  });

  // rank, votes, rating, runtime, genres, no poster
  const rows: [number, number, number, number | null, number[], boolean?][] = [
    [1, 900, 7.5, 140, [COMEDY]], // id 1: already in the catalogue
    [2, 800, 7.0, 100, [COMEDY]], // id 2: already in the catalogue
    [3, 700, 6.8, 95, [DRAMA]], // id 3: hand-picked, already in
    [4, 600, 7.1, 100, [COMEDY, DRAMA]], // ≤ 1 h 40 (inclusive), comedy first
    [5, 120, 6.5, 101, [DRAMA, COMEDY]], // ≤ 2 h, comedy but not first
    [6, 50, 6.0, 120, [COMEDY], true], // exactly on the 50:6.0 gate; no poster
    [7, 49, 6.9, 150, [COMEDY]], // one vote short of 50
    [8, 25, 5.9, 90, [COMEDY]], // rating just under 6.0
    [9, 20, 6.0, 170, [HORROR]], // passes 20:6.0, any length only
    [10, 60, 6.6, 45, [COMEDY]], // dropped: runtime
    [11, 70, 6.6, 110, [COMEDY, TV]], // dropped: TV film
    [12, 3, 4.0, 110, [COMEDY]], // fails every gate, never checked
  ];
  const wide = { minVotes: 20, minRating: 6.0 };
  const scanned: Candidate[] = rows.map(([rank, votes, rating, runtime, genres, noPoster]) => {
    const r = result(rank, votes, rating, rank % 2 ? 1995 : 2018);
    const c = toCandidate(r, rank);
    const checked = !known.has(c.tmdbId) && votes >= wide.minVotes && rating >= wide.minRating;
    return checked
      ? toCandidate(r, rank, details(runtime, genres, noPoster ? { poster_path: null } : {}))
      : c;
  });

  it("finds catalogue films by TMDB id from all three files", () => {
    expect([...known].sort()).toEqual([1, 2, 3]);
  });

  it("counts only new films that pass the gate and the checks, with inclusive runtime bands", () => {
    const r = supplyReport("hi", scanned, known, { minVotes: 50, minRating: 6.0 });
    expect(r).toMatchObject({ scanned: 12, notInCatalogue: 9, passGate: 5, added: 3, withPoster: 2 });
    expect(r.dropped).toEqual({ "runtime missing or unusual": 1, "TV film": 1 });
    expect(r.rows["All genres"]).toEqual([1, 3, 3, 3]);
    expect(r.rows["Comedy (filter match)"]).toEqual([1, 3, 3, 3]);
    expect(r.rows["Comedy as first genre"]).toEqual([1, 2, 2, 2]);
    expect(r.rows.drama).toEqual([1, 2, 2, 2]);
    expect(r.byRank).toEqual({ "1–500": 3 });
    expect(r.byVotes).toEqual({ "50–99": 1, "100–499": 1, "500+": 1 });
    expect(r.byEra).toEqual({ "2015 onwards": 2, "Before 2000": 1 });
  });

  it("a looser gate only adds, and every gate shares one fetch", () => {
    const strict = supplyReport("hi", scanned, known, { minVotes: 50, minRating: 6.0 });
    const loose = supplyReport("hi", scanned, known, wide);
    expect(loose.added).toBe(5); // + rank 7 (49 votes) and rank 9 (horror, 170 min)
    expect(loose.rows["Comedy (filter match)"]).toEqual([1, 3, 4, 4]);
    expect(loose.rows.horror).toEqual([0, 0, 0, 1]);
    loose.rows["All genres"].forEach((v, i) =>
      expect(v).toBeGreaterThanOrEqual(strict.rows["All genres"][i]),
    );
  });

  it("refuses a gate looser than the one the details were fetched for", () => {
    expect(() => supplyReport("hi", scanned, known, { minVotes: 1, minRating: 0 })).toThrow(/never checked/);
  });

  it("prints counts only: no title, synopsis or poster, and the before → after line adds up", () => {
    const baseline = genreRows([
      { runtime: 95, genres: ["comedy"] },
      { runtime: 130, genres: ["drama", "comedy"] },
    ]);
    expect(baseline["Comedy (filter match)"]).toEqual([1, 1, 2, 2]);
    const text = formatSupply(supplyReport("hi", scanned, known, wide), baseline);
    expect(text).not.toMatch(/SECRET|poster\.jpg/);
    expect(text).toContain("Pass the catalogue checks: **5**, 4 of them with a poster.");
    expect(text).toContain("| Comedy (filter match) | 1 → 2 | 1 → 4 | 2 → 6 | 2 → 6 |");
    expect(text).toContain("By era: Before 2000 3, 2015 onwards 2.");
    expect(text).toContain("By TMDB votes: 20–29 1, 30–49 1, 50–99 1, 100–499 1, 500+ 1.");
  });

  it("bands count unknown runtimes only under any length", () => {
    expect(
      bandCounts([
        { runtime: null, genres: [] },
        { runtime: 100, genres: [] },
      ]),
    ).toEqual([1, 1, 1, 2]);
  });
});

describe("refreshing one language only (--only hi)", () => {
  it("parses --only and refuses languages the script doesn't know", () => {
    expect(parseOnly([], ["hi", "en"])).toBeNull();
    expect(parseOnly(["--only", "hi"], ["hi", "en"])).toEqual(["hi"]);
    expect(() => parseOnly(["--only", "ta"], ["hi", "en"])).toThrow(/knows hi, en/);
    expect(() => parseOnly(["--only"], ["hi", "en"])).toThrow(/needs a language/);
    expect(parseDiscoverArgs(["--only", "hi", "--hi-deep-min-votes", "20"])).toMatchObject({
      dryRun: false,
      only: ["hi"],
      deepGate: { hi: { minVotes: 20, minRating: 6.5 }, en: { minVotes: 50, minRating: 6.5 } },
    });
    expect(parseDiscoverArgs([]).only).toBeNull();
  });

  it("keeps every other language's rows unchanged and in place", () => {
    type Row = { id: number; language: string; v: string };
    const old: Row[] = [
      { id: 1, language: "hi", v: "old" },
      { id: 2, language: "hi", v: "old" },
      { id: 3, language: "en", v: "old" },
      { id: 4, language: "en", v: "old" },
      { id: 5, language: "ta", v: "old" },
    ];
    const fresh: Row[] = [
      { id: 2, language: "hi", v: "new" },
      { id: 6, language: "hi", v: "new" },
    ];
    const out = mergeLanguages({ order: ["hi", "en"], only: ["hi"], fresh, old, langOf: (r) => r.language });
    expect(out.map((r) => `${r.id}:${r.v}`)).toEqual(["2:new", "6:new", "3:old", "4:old", "5:old"]);
    // The English rows are the very same objects, so nothing about them can change.
    expect(out[2]).toBe(old[2]);
    expect(out[3]).toBe(old[3]);
  });

  it("dates the file by its stalest rows", () => {
    expect(oldestFetch("2026-12-18T21:00:00Z", "2026-12-19T12:00:00Z")).toBe("2026-12-18T21:00:00Z");
    expect(oldestFetch(undefined, "2026-12-19T12:00:00Z")).toBe("2026-12-19T12:00:00Z");
  });
});
