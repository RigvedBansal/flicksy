import { describe, expect, it } from "vitest";
import {
  activeDeckPolicy,
  buildDeckDetailed,
  describeLimit,
  eligibleMovies,
  HIT_EXPOSURE,
  playableCount,
} from "@/server/deck";
import { computeSignals, type FilmSignal, type RawSignal } from "@/server/signals";
import { acceptIndex, DESCRIPTOR_VERSION, type SemanticIndex } from "@/server/semantic";
import { nearMisses, rankRound } from "@/server/ranking";
import { DEFAULT_SETTINGS, type Choice, type Genre, type Movie, type RoomSettings } from "@/lib/types";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });

/** Fictional fixture films with controllable signals. */
function film(i: number, o: Partial<Movie> = {}): Movie {
  return {
    id: `f${String(i).padStart(3, "0")}`,
    title: `Fixture ${i}`,
    year: 1990 + (i % 30),
    language: i % 3 === 0 ? "hi" : "en",
    runtime: 90 + (i % 50),
    genres: [(["comedy", "drama", "thriller", "romance", "action"] as Genre[])[i % 5]],
    tags: [],
    moods: i % 2 ? ["laugh"] : ["think"],
    blurb: "A fixture.",
    franchise: null,
    poster: null,
    availability: [],
    ...o,
  };
}
const fixtures = Array.from({ length: 120 }, (_, i) => film(i));
/** Signals where exposure rises with id and quality is high for most films. */
const signalMap = (movies: Movie[], fn: (i: number) => FilmSignal) =>
  new Map(movies.map((m, i) => [m.id, fn(i)]));
const sig = signalMap(fixtures, (i) => ({
  exposure: i / 119,
  quality: 0.3 + ((i * 7) % 70) / 100,
  known: true,
}));

describe("Seen classification (Flicksy-Next.md §6 regression fixture)", () => {
  const deck = ["c1", "c2", "c3", "c4", "c5", "c6"];
  const votes: Record<string, string> = {
    c1: "WWFS",
    c2: "SSFW",
    c3: "WNFW",
    c4: "WSNF",
    c5: "FFFF",
    c6: "WFFW",
  };
  const code: Record<string, Choice> = { W: "want", F: "fine", S: "seen", N: "no" };
  const choicesFor = (order: number[]) => {
    const m = new Map<string, Map<string, Choice>>();
    order.forEach((p) => {
      const mine = new Map<string, Choice>();
      for (const c of deck) mine.set(c, code[votes[c][p]]);
      m.set(`p${p}`, mine);
    });
    return m;
  };

  it("classifies each dealt film exactly once", () => {
    const r = rankRound(deck, ["p0", "p1", "p2", "p3"], choicesFor([0, 1, 2, 3]));
    expect(r.blocks).toEqual({ seenOnly: 2, noOnly: 1, both: 1, allFine: 1, wantEligible: 1 });
    expect(r.seenAffected).toBe(3);
    expect(r.ranked[0].movieId).toBe("c6");
  });

  it("does not depend on member order or repeated submission", () => {
    const a = rankRound(deck, ["p3", "p1", "p0", "p2"], choicesFor([3, 1, 0, 2]));
    const b = rankRound(deck, ["p0", "p1", "p2", "p3"], choicesFor([0, 1, 2, 3, 0]));
    expect(a.blocks).toEqual(b.blocks);
    expect(a.ranked).toEqual(b.ranked);
  });

  it("near misses are wanted, Seen-blocked and never vetoed or declined", () => {
    const roster = ["p0", "p1", "p2", "p3"];
    expect(nearMisses(deck, roster, choicesFor([0, 1, 2, 3]))).toEqual(["c1", "c2"]);
    expect(nearMisses(deck, roster, choicesFor([0, 1, 2, 3]), new Set(["c1"]))).toEqual(["c2"]);
  });
});

describe("signals", () => {
  it("ranks exposure before room filters, so a lone match isn't a blockbuster", () => {
    const movies = Array.from({ length: 60 }, (_, i) => film(i, { language: "hi", year: 2010 }));
    const raw: Record<string, RawSignal> = Object.fromEntries(
      movies.map((m, i) => [m.id, { votes: 100 + i * 10, rating: 6.5, popularity: 5 + i }]),
    );
    const out = computeSignals(movies, raw);
    // f000 is the least-voted film in its cohort even if a filter leaves it alone.
    expect(out.get("f000")!.exposure).toBe(0);
    expect(out.get("f059")!.exposure).toBe(1);
  });

  it("shrinks small-sample ratings toward the cohort mean", () => {
    const movies = [film(1), film(2), film(4), film(5)].map((m) => ({ ...m, language: "en" }));
    const raw: Record<string, RawSignal> = {
      f001: { votes: 3, rating: 10, popularity: 1 },
      f002: { votes: 5000, rating: 8.2, popularity: 1 },
      f004: { votes: 4000, rating: 6, popularity: 1 },
      f005: { votes: 4500, rating: 7, popularity: 1 },
    };
    const q = computeSignals(movies, raw);
    expect(q.get("f002")!.quality).toBeGreaterThan(q.get("f001")!.quality);
  });

  it("films without data stay neutral", () => {
    const q = computeSignals([film(1)], {});
    expect(q.get("f001")).toBeUndefined();
  });
});

describe("deck policy B", () => {
  const opts = { policy: "b" as const, signals: sig };

  it("is stable for the same seed, varies between rooms and respects hard filters", () => {
    const a = buildDeckDetailed(fixtures, s({ languages: ["en"] }), "room-1:1", new Set(), NOW, 10, opts);
    const b = buildDeckDetailed(fixtures, s({ languages: ["en"] }), "room-1:1", new Set(), NOW, 10, opts);
    const c = buildDeckDetailed(fixtures, s({ languages: ["en"] }), "room-2:1", new Set(), NOW, 10, opts);
    expect(a.deck.map((m) => m.id)).toEqual(b.deck.map((m) => m.id));
    expect(c.deck.map((m) => m.id)).not.toEqual(a.deck.map((m) => m.id));
    expect(a.deck).toHaveLength(10);
    expect(a.deck.every((m) => m.language === "en")).toBe(true);
  });

  it("caps well-known hits at two and keeps them out of the first three cards", () => {
    for (let r = 0; r < 30; r++) {
      const d = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, `room-${r}:1`, new Set(), NOW, 10, opts);
      const hits = d.deck.filter((m) => sig.get(m.id)!.exposure >= HIT_EXPOSURE);
      expect(hits.length).toBeLessThanOrEqual(2);
      expect(d.deck.slice(0, 3).some((m) => sig.get(m.id)!.exposure >= HIT_EXPOSURE)).toBe(false);
    }
  });

  it("deals fewer well-known films on average than A on the same seeds", () => {
    let a = 0;
    let b = 0;
    for (let r = 0; r < 50; r++) {
      const seed = `room-${r}:1`;
      const da = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, seed, new Set(), NOW, 10, {
        ...opts,
        policy: "a",
      });
      const db = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, seed, new Set(), NOW, 10, opts);
      a += da.deck.reduce((x, m) => x + sig.get(m.id)!.exposure, 0);
      b += db.deck.reduce((x, m) => x + sig.get(m.id)!.exposure, 0);
    }
    expect(b).toBeLessThan(a);
  });

  it("deals exactly the pool for 5–9 films, nothing below five, ten above", () => {
    const few = fixtures.slice(0, 8);
    expect(buildDeckDetailed(few, DEFAULT_SETTINGS, "x", new Set(), NOW, 10, opts).deck).toHaveLength(8);
    expect(
      buildDeckDetailed(fixtures.slice(0, 4), DEFAULT_SETTINGS, "x", new Set(), NOW, 10, opts).deck,
    ).toHaveLength(0);
    expect(playableCount(4)).toBe(0);
    expect(playableCount(5)).toBe(5);
    expect(playableCount(9)).toBe(9);
    expect(playableCount(40)).toBe(10);
  });

  it("never repeats prior dealt films and deduplicates repeated ids", () => {
    const first = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "r:1", new Set(), NOW, 10, opts);
    const shown = new Set(first.deck.map((m) => m.id));
    const second = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "r:2", shown, NOW, 10, opts);
    expect(second.deck.some((m) => shown.has(m.id))).toBe(false);
    const dup = [...fixtures.slice(0, 6), fixtures[0], fixtures[1]];
    expect(eligibleMovies(dup, DEFAULT_SETTINGS, new Set(), NOW)).toHaveLength(6);
    const d = buildDeckDetailed(dup, DEFAULT_SETTINGS, "x", new Set(), NOW, 10, opts).deck;
    expect(new Set(d.map((m) => m.id)).size).toBe(d.length);
  });

  it("works on unrated films (neutral signals)", () => {
    const d = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", new Set(), NOW, 10, { policy: "b" });
    expect(d.deck).toHaveLength(10);
  });

  it("a rescue round is five films with no well-known hits", () => {
    const d = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", new Set(), NOW, 5, {
      ...opts,
      rescue: true,
    });
    expect(d.deck).toHaveLength(5);
    expect(d.deck.some((m) => sig.get(m.id)!.exposure >= HIT_EXPOSURE)).toBe(false);
  });

  it("near-miss seeds pull similar films without dealing the seed itself", () => {
    const seed = fixtures[10];
    const shown = new Set([seed.id]);
    const d = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", shown, NOW, 10, { ...opts, seeds: [seed] });
    expect(d.deck.some((m) => m.id === seed.id)).toBe(false);
    const similar = d.deck.filter((m) => m.genres[0] === seed.genres[0]).length;
    const plain = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", shown, NOW, 10, opts).deck.filter(
      (m) => m.genres[0] === seed.genres[0],
    ).length;
    expect(similar).toBeGreaterThanOrEqual(plain);
  });

  it("keeps franchises to two per deck when alternatives exist", () => {
    const withFranchise = fixtures.map((m, i) => (i < 30 ? { ...m, franchise: "saga" } : m));
    for (let r = 0; r < 10; r++) {
      const d = buildDeckDetailed(withFranchise, DEFAULT_SETTINGS, `r${r}`, new Set(), NOW, 10, opts).deck;
      expect(d.filter((m) => m.franchise === "saga").length).toBeLessThanOrEqual(2);
    }
  });
});

describe("deck policy C", () => {
  it("falls back to B without an index and says why", () => {
    const c = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", new Set(), NOW, 10, {
      policy: "c",
      signals: sig,
    });
    const b = buildDeckDetailed(fixtures, DEFAULT_SETTINGS, "x", new Set(), NOW, 10, {
      policy: "b",
      signals: sig,
    });
    expect(c.fallback).toBe("no semantic index");
    expect(c.deck).toHaveLength(b.deck.length);
  });

  it("rejects an index built for another catalogue or descriptor version", () => {
    const idx = { descriptorVersion: DESCRIPTOR_VERSION, catalogVersion: "v1", films: {} };
    expect(acceptIndex(idx, "v1")).not.toBeNull();
    expect(acceptIndex(idx, "v2")).toBeNull();
    expect(acceptIndex({ ...idx, descriptorVersion: "old" }, "v1")).toBeNull();
    expect(acceptIndex(null, "v1")).toBeNull();
  });

  it("uses semantic mood fit when an index exists (fixture vectors, not a real model)", () => {
    const idx: SemanticIndex = {
      model: "fixture",
      modelRevision: "0",
      descriptorVersion: DESCRIPTOR_VERSION,
      catalogVersion: "v1",
      builtAt: "",
      films: Object.fromEntries(
        fixtures.map((m, i) => [m.id, { moods: { laugh: i % 4 === 1 ? 1 : 0 }, neighbours: [] }]),
      ),
    };
    const d = buildDeckDetailed(fixtures, s({ mood: "laugh" }), "x", new Set(), NOW, 10, {
      policy: "c",
      signals: sig,
      semantic: idx,
    });
    expect(d.fallback).toBeNull();
    const strong = d.deck.filter((m) => Number(m.id.slice(1)) % 4 === 1).length;
    expect(strong).toBeGreaterThanOrEqual(5);
  });
});

describe("deck counts and suggestions", () => {
  it("one rule for eligible, playable and ready", () => {
    const l = describeLimit(fixtures.slice(0, 7), DEFAULT_SETTINGS, new Set(), NOW);
    expect(l).toMatchObject({ eligibleCount: 7, playable: 7, ready: true });
    const none = describeLimit(fixtures.slice(0, 3), DEFAULT_SETTINGS, new Set(), NOW);
    expect(none).toMatchObject({ eligibleCount: 3, playable: 0, ready: false });
    expect(none.message).toBe("Only 3 films match. A round needs at least 5. Try different filters.");
    const one = describeLimit(fixtures.slice(0, 1), DEFAULT_SETTINGS, new Set(), NOW);
    expect(one.message).toMatch(/^Only 1 film matches\./);
  });

  it("runtime is inclusive: a 100-minute film fits Up to 1 h 40", () => {
    const m = [film(1, { runtime: 100 }), film(2, { runtime: 101 })];
    expect(eligibleMovies(m, s({ maxRuntime: 100 }), new Set(), NOW).map((x) => x.id)).toEqual(["f001"]);
  });

  it("offers the smallest permitted change as a preview, never applying it", () => {
    const movies = [
      ...Array.from({ length: 2 }, (_, i) => film(i, { language: "hi", runtime: 95 })),
      ...Array.from({ length: 8 }, (_, i) => film(10 + i, { language: "hi", runtime: 115 })),
    ];
    const settings = s({ languages: ["hi"], maxRuntime: 100 });
    const l = describeLimit(movies, settings, new Set(), NOW);
    expect(l.ready).toBe(false);
    expect(l.suggestion).toEqual({
      label: "Up to 2 h",
      settings: { ...settings, maxRuntime: 120 },
      count: 10,
    });
    expect(settings.maxRuntime).toBe(100);
  });
});

describe("policy setting", () => {
  it("reads FLICKSY_DECK and defaults to B", () => {
    expect(activeDeckPolicy("a")).toBe("a");
    expect(activeDeckPolicy(" C ")).toBe("c");
    expect(activeDeckPolicy("nonsense")).toBe("d");
    expect(activeDeckPolicy(undefined)).toBe("d");
  });
});
