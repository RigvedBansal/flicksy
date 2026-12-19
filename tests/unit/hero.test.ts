import { describe, expect, it } from "vitest";
import realCatalog from "../../catalog/real/catalog.json";
import demoCatalog from "../../catalog/demo-catalog.json";
import { heroPool, type Catalog } from "@/server/catalog";
import { votesFor } from "@/server/signals";
import type { Movie } from "@/lib/types";

// Only film ids appear in assertions, never titles or posters (D-014).
const asCatalog = (data: { version: string; movies: unknown[] }, demo: boolean): Catalog => {
  const movies = data.movies as Movie[];
  return { version: data.version, demo, source: "test", movies, byId: new Map(movies.map((m) => [m.id, m])) };
};
const real = asCatalog(realCatalog as never, false);
const demo = asCatalog(demoCatalog as never, true);

/** Small seeded generator so orders are repeatable. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function topIds(catalog: Catalog, language: string, n: number) {
  return new Set(
    catalog.movies
      .filter((m) => m.language === language && m.poster)
      .map((m, i) => ({ id: m.id, i, v: votesFor(m.id) }))
      .sort((a, b) => b.v - a.v || a.i - b.i)
      .slice(0, n)
      .map((x) => x.id),
  );
}

describe("home page poster pool", () => {
  it("draws only from the 40 most-voted films with a poster in each language", () => {
    const pool = heroPool(real, { rng: seeded(1) });
    expect(pool).toHaveLength(24);
    const top = { hi: topIds(real, "hi", 40), en: topIds(real, "en", 40) };
    for (const f of pool) {
      const lang = real.byId.get(f.id)!.language as "hi" | "en";
      expect(top[lang].has(f.id), f.id).toBe(true);
      expect(f.poster).toBeTruthy();
    }
    expect(new Set(pool.map((f) => f.id)).size).toBe(24);
  });

  it("alternates Hindi and English so neither language runs in a block", () => {
    const pool = heroPool(real, { rng: seeded(2) });
    const langs = pool.map((f) => real.byId.get(f.id)!.language);
    for (let i = 1; i < langs.length; i++) expect(langs[i]).not.toBe(langs[i - 1]);
  });

  it("gives each visit a different line-up, and the same one for the same random source", () => {
    const ids = (seed: number) => heroPool(real, { rng: seeded(seed) }).map((f) => f.id);
    expect(ids(3)).toEqual(ids(3));
    expect(ids(3)).not.toEqual(ids(4));
    const firstFive = new Set([5, 6, 7, 8, 9, 10].map((s) => ids(s).slice(0, 5).join()));
    expect(firstFive.size).toBe(6);
  });

  it("works on the demo catalogue, which has no vote data", () => {
    const pool = heroPool(demo, { rng: seeded(5) });
    expect(pool.length).toBeGreaterThanOrEqual(6);
    for (const f of pool) expect(demo.byId.get(f.id)!.poster).toBeTruthy();
  });
});
