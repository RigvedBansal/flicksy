import { describe, expect, it } from "vitest";
import { buildDeck, describeLimit } from "@/server/deck";
import { getCatalog } from "@/server/catalog";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";

const movies = getCatalog().movies;
const NOW = Date.parse("2026-12-18T12:00:00Z");
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });

describe("buildDeck", () => {
  it("builds ten distinct films and is stable for the same seed", () => {
    const a = buildDeck(movies, DEFAULT_SETTINGS, "seed:1", new Set(), NOW);
    const b = buildDeck(movies, DEFAULT_SETTINGS, "seed:1", new Set(), NOW);
    expect(a).toHaveLength(10);
    expect(new Set(a.map((m) => m.id)).size).toBe(10);
    expect(b.map((m) => m.id)).toEqual(a.map((m) => m.id));
  });

  it("applies hard filters and excludes unknown values", () => {
    const deck = buildDeck(movies, s({ languages: ["en"], maxRuntime: 100 }), "x", new Set(), NOW);
    expect(deck.length).toBeGreaterThan(0);
    for (const m of deck) {
      expect(m.language).toBe("en");
      expect(m.runtime).not.toBeNull();
      expect(m.runtime!).toBeLessThanOrEqual(100);
    }
    const any = buildDeck(movies, s({ maxRuntime: 150 }), "x", new Set(), NOW);
    expect(any.find((m) => m.runtime === null)).toBeUndefined();
  });

  it("matches services on subscription only", () => {
    const deck = buildDeck(movies, s({ services: ["netflix"] }), "x", new Set(), NOW);
    for (const m of deck) {
      expect(m.availability.some((a) => a.service === "netflix" && a.kind === "subscription")).toBe(true);
    }
  });

  it("prefers mood matches first", () => {
    const deck = buildDeck(movies, s({ mood: "scare" }), "x", new Set(), NOW);
    const scary = movies.filter((m) => m.moods.includes("scare")).length;
    expect(deck.slice(0, Math.min(scary, 10)).every((m) => m.moods.includes("scare"))).toBe(true);
  });

  it("allows at most two films per franchise when others exist", () => {
    for (const seed of ["a", "b", "c", "d", "e", "f"]) {
      const deck = buildDeck(movies, s({ languages: ["hi"] }), seed, new Set(), NOW);
      expect(deck.filter((m) => m.franchise === "chai").length).toBeLessThanOrEqual(2);
    }
  });

  it("never reuses excluded films and returns nothing below five", () => {
    const first = buildDeck(movies, DEFAULT_SETTINGS, "x", new Set(), NOW);
    const second = buildDeck(movies, DEFAULT_SETTINGS, "y", new Set(first.map((m) => m.id)), NOW);
    expect(second.some((m) => first.some((f) => f.id === m.id))).toBe(false);
    const tiny = buildDeck(
      movies,
      s({ languages: ["en"], maxRuntime: 100, services: ["jiohotstar"] }),
      "x",
      new Set(),
      NOW,
    );
    expect(tiny).toEqual([]);
  });

  it("uses a shorter deck when five to nine films qualify", () => {
    const deck = buildDeck(movies, s({ services: ["zee5"] }), "x", new Set(), NOW);
    expect(deck.length).toBeGreaterThanOrEqual(5);
    expect(deck.length).toBeLessThan(10);
  });
});

describe("describeLimit", () => {
  it("names the filter that limits the deck most", () => {
    const l = describeLimit(movies, s({ languages: ["en"], services: ["zee5"] }), new Set(), NOW);
    expect(l.eligibleCount).toBeLessThan(5);
    expect(l.filter).not.toBeNull();
    expect(l.message).toMatch(/tightest filter/);
    expect(l.ready).toBe(false);
    expect(l.playable).toBe(0);
  });
});
