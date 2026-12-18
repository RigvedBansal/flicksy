import { describe, expect, it } from "vitest";
import { IncompleteBallotError, rankRound } from "@/server/ranking";
import { describeResult } from "@/lib/describe";
import type { Choice } from "@/lib/types";

const ballots = (rows: Record<string, Record<string, Choice>>) =>
  new Map(Object.entries(rows).map(([m, c]) => [m, new Map(Object.entries(c))]));

// The table from CLAUDE.md, Milestone 3.
const TABLE = {
  a: { A: "want", B: "want", C: "fine", D: "fine", E: "want" },
  b: { A: "want", B: "fine", C: "want", D: "fine", E: "seen" },
  c: { A: "no", B: "want", C: "fine", D: "fine", E: "want" },
} as Record<string, Record<string, Choice>>;
const DECK = ["A", "B", "C", "D", "E"];

describe("rankRound", () => {
  it("matches the CLAUDE.md example", () => {
    const r = rankRound(DECK, ["a", "b", "c"], ballots(TABLE));
    expect(r.ranked.map((t) => t.movieId)).toEqual(["B", "C", "D"]);
    expect(r.ranked[2]).toMatchObject({ want: 0, fine: 3, everyoneOpen: true });
    expect(r).toMatchObject({ eligibleCount: 3, vetoedCount: 1, seenCount: 1, deckSize: 5 });
  });

  it("gives the same result with participants reordered", () => {
    const a = rankRound(DECK, ["a", "b", "c"], ballots(TABLE));
    const b = rankRound(DECK, ["c", "a", "b"], ballots({ c: TABLE.c, a: TABLE.a, b: TABLE.b }));
    expect(b).toEqual(a);
  });

  it("returns nothing when every film is vetoed", () => {
    const all = Object.fromEntries(DECK.map((d) => [d, "no"])) as Record<string, Choice>;
    const r = rankRound(DECK, ["a", "b"], ballots({ a: all, b: { ...all, A: "want" } }));
    expect(r.ranked).toEqual([]);
    expect(r.vetoedCount).toBe(5);
  });

  it("keeps all-Fine titles and breaks exact ties by deck order", () => {
    const fine = Object.fromEntries(DECK.map((d) => [d, "fine"])) as Record<string, Choice>;
    const r = rankRound(DECK, ["a", "b"], ballots({ a: fine, b: fine }));
    expect(r.ranked.map((t) => t.movieId)).toEqual(["A", "B", "C"]);
    expect(r.ranked.every((t) => t.everyoneOpen)).toBe(true);
    expect(r.eligibleCount).toBe(5);
  });

  it("handles exactly one eligible film", () => {
    const a = { A: "no", B: "no", C: "want", D: "seen", E: "no" } as Record<string, Choice>;
    const r = rankRound(DECK, ["a", "b"], ballots({ a, b: { ...a, C: "fine" } }));
    expect(r.ranked).toEqual([{ movieId: "C", want: 1, fine: 1, everyoneOpen: false }]);
  });

  it("refuses incomplete ballots", () => {
    const partial = { ...TABLE.a };
    delete partial.E;
    expect(() => rankRound(DECK, ["a", "b"], ballots({ a: partial, b: TABLE.b }))).toThrow(
      IncompleteBallotError,
    );
  });
});

describe("describeResult", () => {
  it("uses plain counts, never percentages", () => {
    expect(describeResult({ want: 3, fine: 2 })).toBe("Three want this and two are happy with it.");
    expect(describeResult({ want: 1, fine: 1 })).toBe("One wants this and one is happy with it.");
    expect(describeResult({ want: 0, fine: 4 })).toBe("Everyone is open to this.");
    expect(describeResult({ want: 2, fine: 0 })).toBe("Both of you want this.");
    expect(describeResult({ want: 5, fine: 0 })).toBe("All five want this.");
  });
});
