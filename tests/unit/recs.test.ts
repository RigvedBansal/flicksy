import { describe, expect, it } from "vitest";
import { activeDeckPolicy, buildDeckDetailed, describeLimit, eligibleMovies } from "@/server/deck";
import { genreFit, lambdaFor, OBVIOUS, selectDeck, similarity, tagAdjustment, type Cue } from "@/server/recs";
import { strongNearMisses } from "@/server/ranking";
import { acceptTagIndex, validateTags, type FilmTags, type TagIndex } from "@/server/tags";
import type { FilmSignal } from "@/server/signals";
import { DEFAULT_SETTINGS, type Choice, type Genre, type Movie, type RoomSettings } from "@/lib/types";
import { classify, descriptorFor, findLocalModel, isLoopback, tagSchema } from "../../scripts/lib/tagger";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const s = (o: Partial<RoomSettings> = {}): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });
const GENRES: Genre[] = ["comedy", "drama", "thriller", "romance", "action", "crime", "family"];

/** Fictional fixture films. Nothing here claims any real title exists. */
function film(i: number, o: Partial<Movie> = {}): Movie {
  const g = GENRES[i % GENRES.length];
  return {
    id: `r${String(i).padStart(4, "0")}`,
    title: `Fixture ${i}`,
    year: 1985 + (i % 40),
    language: i % 4 === 0 ? "hi" : "en",
    runtime: 85 + (i % 60),
    genres: i % 3 === 0 ? [g, GENRES[(i + 2) % GENRES.length]] : [g],
    tags: [],
    moods:
      g === "comedy"
        ? ["laugh"]
        : g === "thriller" || g === "action" || g === "crime"
          ? ["thrill"]
          : ["think"],
    blurb: "A fixture.",
    franchise: null,
    poster: null,
    availability: [],
    ...o,
  };
}
const fixtures = Array.from({ length: 300 }, (_, i) => film(i));
const sigOf = (movies: Movie[], fn: (m: Movie, i: number) => Partial<FilmSignal>) =>
  new Map(movies.map((m, i) => [m.id, { exposure: 0.5, quality: 0.5, known: true, ...fn(m, i) }]));
/** Exposure spread evenly, quality varied but independent of exposure. */
const signals = sigOf(fixtures, (_, i) => ({
  exposure: ((i * 37) % 300) / 299,
  quality: ((i * 53) % 100) / 100,
}));
const D = (st: RoomSettings, seed = "room:1", o: Record<string, unknown> = {}, movies = fixtures) =>
  buildDeckDetailed(movies, st, seed, new Set(), NOW, 10, { policy: "d", signals, groupSize: 5, ...o });

describe("policy D: hard limits and counts (Flicksy-Recs-Today.md stage 1)", () => {
  it("is the default policy, and b is one setting away", () => {
    expect(activeDeckPolicy(undefined)).toBe("d");
    expect(activeDeckPolicy("b")).toBe("b");
    expect(activeDeckPolicy(" E ")).toBe("e");
    expect(activeDeckPolicy("zzz")).toBe("d");
  });

  it("never deals a film outside language, inclusive runtime, genre, ruled-out genre or era", () => {
    const st = s({
      languages: ["en"],
      maxRuntime: 120,
      genres: ["comedy", "crime"],
      avoidGenres: ["family"],
      eras: ["new"],
    });
    const movies = [...fixtures, film(900, { genres: ["comedy"], runtime: 120, year: 2020, language: "en" })];
    for (const seed of ["a", "b", "c", "d"]) {
      const b = D(st, seed, {}, movies);
      expect(b.deck.length).toBeGreaterThan(0);
      for (const m of b.deck) {
        expect(m.language).toBe("en");
        expect(m.runtime).toBeLessThanOrEqual(120);
        expect(m.genres.some((g) => g === "comedy" || g === "crime")).toBe(true);
        expect(m.genres).not.toContain("family");
        expect(m.year).toBeGreaterThanOrEqual(2015);
      }
    }
    // Inclusive boundary: a 120-minute film counts under "up to 2 h".
    expect(eligibleMovies(movies, s({ maxRuntime: 120 }), new Set(), NOW).some((m) => m.id === "r0900")).toBe(
      true,
    );
  });

  it("deals 0 for 0–4 eligible films, exactly 5–9, and ten above", () => {
    for (const [n, expected] of [
      [0, 0],
      [4, 0],
      [5, 5],
      [9, 9],
      [10, 10],
      [40, 10],
    ] as const) {
      const pool = fixtures.slice(0, n);
      const b = D(s(), "x", {}, pool);
      expect(b.deck.length).toBe(expected);
      expect(new Set(b.deck.map((m) => m.id)).size).toBe(expected);
      expect(describeLimit(pool, s(), new Set(), NOW).playable).toBe(expected);
    }
  });

  it("counts and deals a duplicated record once", () => {
    const dup = [...fixtures.slice(0, 4), fixtures[0], fixtures[1]];
    expect(eligibleMovies(dup, s(), new Set(), NOW)).toHaveLength(4);
    expect(D(s(), "x", {}, dup).deck).toHaveLength(0);
  });

  it("keeps unknown values out of switched-on filters and treats missing signals as neutral", () => {
    const unknown = Array.from({ length: 12 }, (_, i) => film(1000 + i, { runtime: i < 4 ? null : 100 }));
    expect(D(s({ maxRuntime: 120 }), "x", {}, unknown).deck).toHaveLength(8);
    const b = buildDeckDetailed(unknown, s(), "x", new Set(), NOW, 10, { policy: "d", signals: new Map() });
    expect(b.deck).toHaveLength(10);
    for (const x of b.slots) expect(x.parts!.risk).toBe(0);
  });

  it("is deterministic for a room seed and differs between rooms", () => {
    const one = D(s({ genres: ["comedy"] }), "room-1:1").deck.map((m) => m.id);
    expect(D(s({ genres: ["comedy"] }), "room-1:1").deck.map((m) => m.id)).toEqual(one);
    const other = D(s({ genres: ["comedy"] }), "room-2:1").deck.map((m) => m.id);
    expect(other).not.toEqual(one);
  });

  it("selects among 3,000 films quickly", () => {
    const big = Array.from({ length: 3000 }, (_, i) => film(i));
    const sig = sigOf(big, (_, i) => ({ exposure: (i % 997) / 996, quality: (i % 89) / 88 }));
    const t0 = performance.now();
    buildDeckDetailed(big, s(), "speed", new Set(), NOW, 10, { policy: "d", signals: sig, groupSize: 6 });
    expect(performance.now() - t0).toBeLessThan(250);
  });
});

describe("policy D: what it prefers", () => {
  const rooms = (st: RoomSettings, o: Record<string, unknown> = {}, movies = fixtures, sig = signals) =>
    Array.from({ length: 40 }, (_, i) =>
      buildDeckDetailed(movies, st, `room-${i}:1`, new Set(), NOW, 10, {
        policy: "d",
        signals: sig,
        groupSize: 5,
        ...o,
      }),
    );
  const meanExposure = (bs: ReturnType<typeof rooms>) => {
    const xs = bs.flatMap((b) => b.slots.map((x) => x.exposure));
    return xs.reduce((a, b) => a + b, 0) / xs.length;
  };

  it("presses harder on well-known films for bigger groups", () => {
    expect(lambdaFor(2)).toBeLessThan(lambdaFor(4));
    expect(lambdaFor(4)).toBeLessThan(lambdaFor(6));
    const obvious = (g: number) =>
      rooms(s(), { groupSize: g })
        .flatMap((b) => b.slots)
        .filter((x) => x.exposure >= OBVIOUS).length;
    expect(obvious(6)).toBeLessThanOrEqual(obvious(2));
  });

  it("gives no bonus for obscurity", () => {
    // Exposure spread evenly from 0 to 1: a policy rewarding obscurity would sit near the bottom.
    const share =
      rooms(s())
        .flatMap((b) => b.slots)
        .filter((x) => x.exposure < 0.2).length / 400;
    expect(share).toBeLessThan(0.35);
    expect(meanExposure(rooms(s()))).toBeGreaterThan(0.3);
  });

  it("allows at most one obvious film in the first three cards, and none in a rescue round", () => {
    const hot = sigOf(fixtures, (_, i) => ({ exposure: i % 2 ? 0.95 : 0.5, quality: i % 2 ? 0.99 : 0.6 }));
    for (const b of rooms(s(), {}, fixtures, hot))
      expect(b.slots.slice(0, 3).filter((x) => x.exposure >= OBVIOUS).length).toBeLessThanOrEqual(1);
    for (const b of rooms(s(), { rescue: true }, fixtures, hot).map((b) => b))
      expect(b.slots.filter((x) => x.exposure >= OBVIOUS)).toHaveLength(0);
  });

  it("deals one film per franchise when there are alternatives, a second only when the pool is narrow", () => {
    const fr = fixtures.map((m, i) => (i < 60 ? { ...m, franchise: `saga-${i % 3}` } : m));
    for (const b of rooms(s(), {}, fr)) {
      const counts = new Map<string, number>();
      b.deck.forEach((m) => m.franchise && counts.set(m.franchise, (counts.get(m.franchise) ?? 0) + 1));
      expect(Math.max(0, ...counts.values())).toBeLessThanOrEqual(1);
    }
    const narrow = Array.from({ length: 6 }, (_, i) => film(2000 + i, { franchise: "only" }));
    expect(D(s(), "x", {}, narrow).deck).toHaveLength(6);
  });

  it("prefers a film whose main genre was asked for over one where it is an afterthought", () => {
    const strong = film(3000, { genres: ["comedy"], moods: ["laugh"] });
    const weak = film(3001, { genres: ["action", "adventure", "comedy"], moods: ["thrill", "laugh"] });
    expect(genreFit(strong, ["comedy"])).toBeGreaterThan(genreFit(weak, ["comedy"])!);
    const pool = [
      strong,
      weak,
      ...Array.from({ length: 8 }, (_, i) => film(3100 + i, { genres: ["comedy"], moods: ["laugh"] })),
    ];
    const sig = sigOf(pool, () => ({ exposure: 0.5, quality: 0.9 }));
    const picks = Array.from({ length: 30 }, (_, i) =>
      selectDeck(pool, s({ genres: ["comedy"], mood: "laugh" }), `fit-${i}`, 5, sig, { groupSize: 4 }),
    );
    const strongShare = picks.filter((p) => p.some((x) => x.movie.id === strong.id)).length;
    const weakShare = picks.filter((p) => p.some((x) => x.movie.id === weak.id)).length;
    expect(strongShare).toBeGreaterThan(weakShare);
  });

  it("keeps a horror crossover out of a comedy night when there are other comedies", () => {
    const pool = [
      film(4000, { genres: ["comedy", "horror"], moods: ["laugh", "scare"] }),
      ...Array.from({ length: 12 }, (_, i) => film(4100 + i, { genres: ["comedy"], moods: ["laugh"] })),
    ];
    const sig = sigOf(pool, () => ({ exposure: 0.5, quality: 0.8 }));
    for (let i = 0; i < 20; i++) {
      const p = selectDeck(pool, s({ genres: ["comedy"], mood: "laugh" }), `clash-${i}`, 10, sig, {});
      expect(p.map((x) => x.movie.id)).not.toContain("r4000");
    }
  });

  it("treats sharing only the requested genre as weak evidence of sameness", () => {
    const req = new Set<Genre>(["comedy"]);
    const a = film(1, { genres: ["comedy", "romance"], year: 2001 });
    const b = film(2, { genres: ["comedy", "romance"], year: 2005 });
    const c = film(3, { genres: ["comedy", "crime"], year: 2005 });
    expect(similarity(a, b, req)).toBeGreaterThan(similarity(a, c, req));
    expect(similarity(a, { ...c, franchise: "x" }, req)).toBeLessThan(1);
    expect(similarity({ ...a, franchise: "x" }, { ...c, franchise: "x" }, req)).toBe(1);
  });

  it("'Skip the obvious ones' lowers exposure without changing which films are allowed", () => {
    const base = s({ genres: ["comedy"] });
    const skip = s({ genres: ["comedy"], skipObvious: true });
    expect(eligibleMovies(fixtures, skip, new Set(), NOW)).toHaveLength(
      eligibleMovies(fixtures, base, new Set(), NOW).length,
    );
    expect(meanExposure(rooms(skip))).toBeLessThan(meanExposure(rooms(base)));
  });

  it("never repeats a film on a fresh retry and stops cleanly when the pool runs dry", () => {
    const pool = fixtures.slice(0, 27);
    const shown = new Set<string>();
    let rounds = 0;
    for (;;) {
      const b = buildDeckDetailed(pool, s(), `dry:${rounds + 1}`, shown, NOW, 10, { policy: "d", signals });
      if (!b.deck.length) break;
      for (const m of b.deck) {
        expect(shown.has(m.id)).toBe(false);
        shown.add(m.id);
      }
      rounds++;
    }
    expect(rounds).toBe(3);
    expect(describeLimit(pool, s(), shown, NOW).ready).toBe(false);
  });

  it("leans part of a retry towards less familiar neighbours of a near miss", () => {
    const seed = film(5000, { genres: ["crime", "comedy"], moods: ["thrill", "laugh"] });
    const like = Array.from({ length: 6 }, (_, i) =>
      film(5100 + i, { genres: ["crime", "comedy"], moods: ["thrill", "laugh"] }),
    );
    const pool = [...like, ...fixtures.slice(0, 60)];
    const sig = new Map([...signals, [seed.id, { exposure: 0.8, quality: 0.8, known: true }]]);
    like.forEach((m) => sig.set(m.id, { exposure: 0.5, quality: 0.6, known: true }));
    const near = (m: Movie) => similarity(seed, m, new Set()) >= 0.5;
    let front = 0;
    let rest = 0;
    let plainFront = 0;
    for (let i = 0; i < 20; i++) {
      const p = selectDeck(pool, s(), `seed-${i}`, 10, sig, { seeds: [seed] });
      front += p.slice(0, 3).filter((x) => near(x.movie)).length;
      rest += p.slice(3).filter((x) => near(x.movie)).length;
      expect(p.slice(3).every((x) => x.parts.seedBonus === 0)).toBe(true);
      // Neighbours are never more familiar than the example the group liked.
      for (const x of p.slice(0, 3))
        if (x.parts.seedBonus > 0) expect(x.parts.exposure).toBeLessThanOrEqual(0.85);
      const plain = selectDeck(pool, s(), `seed-${i}`, 10, sig, {});
      plainFront += plain.slice(0, 3).filter((x) => near(x.movie)).length;
    }
    expect(front / 60).toBeGreaterThan(rest / 140);
    expect(front).toBeGreaterThan(plainFront);
  });

  it("keeps score components out of the dealt films themselves", () => {
    const b = D(s());
    for (const m of b.deck) expect(Object.keys(m)).not.toContain("parts");
    expect(b.slots[0].parts).toBeDefined();
  });
});

describe("near misses for the next round (stage 2)", () => {
  const deck = ["m1", "m2", "m3", "m4", "m5"];
  const roster = ["p1", "p2", "p3", "p4", "p5"];
  const ballots = (rows: Record<string, string>) => {
    const code: Record<string, Choice> = { W: "want", F: "fine", S: "seen", N: "no" };
    const out = new Map<string, Map<string, Choice>>();
    roster.forEach((p, i) => out.set(p, new Map(deck.map((id) => [id, code[rows[id][i]]]))));
    return out;
  };
  const votes = ballots({ m1: "WWWWS", m2: "WWWWN", m3: "SSSSS", m4: "WFFFS", m5: "WWFFS" });

  it("uses four Wants plus a Seen, never four Wants plus a No, never Seen alone, at most two", () => {
    expect(strongNearMisses(deck, roster, votes)).toEqual(["m1", "m5"]);
    expect(strongNearMisses(deck, roster, votes, new Set(), 5)).toEqual(["m1", "m5", "m4"]);
  });

  it("never uses a film the host declined", () => {
    expect(strongNearMisses(deck, roster, votes, new Set(["m1"]))).toEqual(["m5", "m4"]);
  });
});

// ---------------------------------------------------------------------------
// Policy E: reviewed local tags (stage 3). Tags here are hand-written fixtures, not model output.
// ---------------------------------------------------------------------------

const T = (o: Partial<FilmTags>): FilmTags => ({
  tone: [],
  pace: "unknown",
  humour: [],
  attention: "unknown",
  dynamics: [],
  stakes: "unknown",
  ...o,
});
const index = (films: Record<string, FilmTags>, version = "fixture-1"): TagIndex => ({
  manifest: {
    format: "flicksy-tags/1",
    schemaVersion: "s1",
    promptVersion: "p1",
    model: "fixture",
    modelDigest: "sha256:0",
    catalogVersion: version,
    builtAt: "2026-12-19T00:00:00Z",
    coverage: { tagged: Object.keys(films).length, permitted: 0, catalogue: 0 },
  },
  films,
});

describe("tag validation and artifacts", () => {
  const good = {
    tone: ["playful"],
    pace: "fast",
    humour: ["slapstick"],
    attention: "light",
    dynamics: ["friends"],
    stakes: "escalating",
  };

  it("accepts a valid answer and rejects extra keys, invented labels, long lists, none with a type, wrong ids", () => {
    expect(validateTags(good)).toEqual(good);
    expect(validateTags({ ...good, id: "x" }, "x")).toEqual(good);
    expect(validateTags({ ...good, id: "y" }, "x")).toBeNull();
    expect(validateTags({ ...good, plot: "spoiler" })).toBeNull();
    expect(validateTags({ ...good, tone: ["hilarious"] })).toBeNull();
    expect(validateTags({ ...good, tone: ["playful", "warm", "dark"] })).toBeNull();
    expect(validateTags({ ...good, humour: ["none", "dry"] })).toBeNull();
    expect(validateTags({ ...good, tone: ["warm", "warm"] })).toBeNull();
    expect(validateTags({ ...good, pace: 3 })).toBeNull();
    expect(validateTags(T({}))).toEqual(T({}));
  });

  it("rejects stale, foreign, invalid or empty artifacts so E runs as D", () => {
    const catalog = { version: "fixture-1", byId: new Map(fixtures.map((m) => [m.id, m])) };
    expect(acceptTagIndex(index({ r0001: T({ tone: ["warm"] }) }), catalog)).not.toBeNull();
    expect(acceptTagIndex(index({ r0001: T({ tone: ["warm"] }) }, "older"), catalog)).toBeNull();
    expect(acceptTagIndex(index({ nope: T({ tone: ["warm"] }) }), catalog)).toBeNull();
    expect(acceptTagIndex(index({ r0001: { ...T({}), tone: ["loud"] } as never }), catalog)).toBeNull();
    expect(acceptTagIndex(index({ r0001: T({}) }), catalog)).toBeNull();
    expect(acceptTagIndex(null, catalog)).toBeNull();
    expect(
      acceptTagIndex(
        {
          ...index({ r0001: T({ tone: ["warm"] }) }),
          manifest: { ...index({}).manifest, schemaVersion: "s0" },
        },
        catalog,
      ),
    ).toBeNull();
  });

  it("runs E as D, deck for deck, when there is no artifact", () => {
    const e = buildDeckDetailed(fixtures, s({ mood: "laugh" }), "x", new Set(), NOW, 10, {
      policy: "e",
      signals,
      tags: null,
    });
    const d = buildDeckDetailed(fixtures, s({ mood: "laugh" }), "x", new Set(), NOW, 10, {
      policy: "d",
      signals,
    });
    expect(e.ranAs).toBe("d");
    expect(e.fallback).toBe("no valid tag artifact");
    expect(e.deck.map((m) => m.id)).toEqual(d.deck.map((m) => m.id));
  });

  it("adds nothing for unknown tags and caps sparse evidence", () => {
    expect(tagAdjustment(["playful"], T({}))).toBe(0);
    expect(tagAdjustment(["playful"], null)).toBe(0);
    const sparse = tagAdjustment(["playful"], T({ tone: ["playful"] }));
    const full = tagAdjustment(["playful"], T({ tone: ["playful"], pace: "fast", attention: "light" }));
    expect(sparse).toBeGreaterThan(0);
    expect(sparse).toBeLessThan(full);
    expect(full).toBeLessThanOrEqual(0.15);
  });
});

describe("judgement cases with explicit cues (fixtures, not claims about real films)", () => {
  /** Two otherwise identical films; only their reviewed tags differ. Which one does E prefer? */
  const prefer = (cues: Cue[], a: FilmTags, b: FilmTags, extra: Partial<RoomSettings> = {}) => {
    const fa = film(6000, { genres: ["comedy"], moods: ["laugh"] });
    const fb = film(6001, { genres: ["comedy"], moods: ["laugh"] });
    const sig = sigOf([fa, fb], () => ({ exposure: 0.5, quality: 0.7 }));
    let wins = 0;
    for (let i = 0; i < 20; i++) {
      const p = selectDeck([fa, fb], s(extra), `judge-${i}`, 1, sig, {
        tags: index({ r6000: a, r6001: b }),
        cues,
      });
      if (p[0].movie.id === fa.id) wins++;
    }
    return wins;
  };

  it("'Grown Ups after exams': easygoing friends over a film about children", () => {
    const friends = T({
      tone: ["playful"],
      humour: ["slapstick"],
      dynamics: ["friends"],
      attention: "light",
      stakes: "everyday",
    });
    const kids = T({
      tone: ["warm"],
      humour: ["none"],
      dynamics: ["family"],
      attention: "moderate",
      pace: "slow",
    });
    expect(prefer(["friends", "playful", "light"], friends, kids)).toBeGreaterThanOrEqual(17);
  });

  it("'Hera Pheri meets Andhadhun': comic confusion and escalating mistakes over pure violence", () => {
    const caper = T({
      tone: ["chaotic", "tense"],
      humour: ["situational"],
      stakes: "escalating",
      pace: "fast",
    });
    const grim = T({ tone: ["dark"], humour: ["none"], stakes: "high", pace: "fast" });
    expect(prefer(["chaotic", "playful"], caper, grim)).toBeGreaterThanOrEqual(17);
  });

  it("'Kuch halka, dimaag nahi lagana': light and easy over slow and bleak", () => {
    const easy = T({ tone: ["playful"], attention: "light", pace: "fast", humour: ["situational"] });
    const heavy = T({ tone: ["dark", "reflective"], attention: "demanding", pace: "slow", humour: ["none"] });
    expect(prefer(["light", "playful"], easy, heavy)).toBeGreaterThanOrEqual(17);
  });

  it("'Tense but no horror': tags never bring back a ruled-out genre", () => {
    const horror = film(6100, { genres: ["horror", "thriller"], moods: ["scare", "thrill"] });
    const pool = [
      horror,
      ...Array.from({ length: 8 }, (_, i) => film(6200 + i, { genres: ["thriller"], moods: ["thrill"] })),
    ];
    const tags = index({ r6100: T({ tone: ["tense", "dark"], stakes: "high", pace: "fast" }) });
    const b = buildDeckDetailed(
      pool,
      s({ genres: ["thriller"], avoidGenres: ["horror"], mood: "thrill" }),
      "x",
      new Set(),
      NOW,
      10,
      {
        policy: "e",
        tags,
        signals: sigOf(pool, () => ({})),
      },
    );
    expect(b.deck.map((m) => m.id)).not.toContain("r6100");
  });

  it("'Something like The Hangover': not three sequels of the example", () => {
    const example = film(6300, { franchise: "wild-night", genres: ["comedy"], moods: ["laugh"] });
    const sequels = [1, 2, 3].map((k) =>
      film(6300 + k, { franchise: "wild-night", genres: ["comedy"], moods: ["laugh"] }),
    );
    const others = Array.from({ length: 12 }, (_, i) =>
      film(6400 + i, { genres: ["comedy"], moods: ["laugh"] }),
    );
    const pool = [...sequels, ...others];
    const sig = sigOf(pool, () => ({ exposure: 0.5, quality: 0.8 }));
    for (let i = 0; i < 10; i++) {
      const p = selectDeck(pool, s({ genres: ["comedy"] }), `hang-${i}`, 10, sig, { seeds: [example] });
      expect(p.filter((x) => x.movie.franchise === "wild-night").length).toBeLessThanOrEqual(1);
    }
  });
});

describe("local tagging client with a mocked Ollama (no daemon needed)", () => {
  const m = film(7000, { blurb: "Five friends lose a goat before a wedding." });
  const d = descriptorFor(m);
  const answer = {
    id: m.id,
    tone: ["chaotic"],
    pace: "fast",
    humour: ["slapstick"],
    attention: "light",
    dynamics: ["friends"],
    stakes: "escalating",
  };
  const reply = (content: unknown, status = 200) =>
    new Response(
      JSON.stringify({
        message: { content: typeof content === "string" ? content : JSON.stringify(content) },
      }),
      { status },
    );
  const fake = (...replies: (Response | "timeout")[]) => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
      const r = replies.shift();
      if (r === "timeout" || !r) {
        return new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }
      return r;
    }) as typeof fetch;
    return { f, calls };
  };

  it("sends no title, uses a JSON schema at temperature 0 on loopback, and validates the answer", async () => {
    const { f, calls } = fake(reply(answer));
    const r = await classify("http://127.0.0.1:11434", "fixture-model", d, f, 1000);
    expect(r.tags?.tone).toEqual(["chaotic"]);
    expect(calls[0].url).toBe("http://127.0.0.1:11434/api/chat");
    expect(calls[0].body).toMatchObject({ stream: false, think: false, options: { temperature: 0 } });
    expect(calls[0].body.format).toEqual(tagSchema(m.id));
    expect(JSON.stringify(calls[0].body.messages)).not.toContain(m.title);
  });

  it("retries once on invalid output, then gives up as unknown", async () => {
    const { f, calls } = fake(reply("not json"), reply({ ...answer, extra: 1 }));
    const r = await classify("http://127.0.0.1:11434", "fixture-model", d, f, 1000);
    expect(r.tags).toBeNull();
    expect(r.invalid).toBe(2);
    expect(calls).toHaveLength(2);
  });

  it("retries once after a timeout and accepts a good second answer", async () => {
    const { f, calls } = fake("timeout", reply(answer));
    const r = await classify("http://127.0.0.1:11434", "fixture-model", d, f, 30);
    expect(r.tags).not.toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("rejects an answer for the wrong film", async () => {
    const { f } = fake(reply({ ...answer, id: "someone-else" }), reply({ ...answer, id: "someone-else" }));
    expect((await classify("http://127.0.0.1:11434", "fixture-model", d, f, 1000)).tags).toBeNull();
  });

  it("refuses non-loopback hosts and cloud or missing models", async () => {
    expect(isLoopback("http://127.0.0.1:11434")).toBe(true);
    expect(isLoopback("http://192.168.1.5:11434")).toBe(false);
    expect(isLoopback("https://ollama.com")).toBe(false);
    await expect(classify("http://10.0.0.2:11434", "x", d, fake().f)).rejects.toThrow(/loopback/);
    const tags = (models: unknown[]) =>
      (async () => new Response(JSON.stringify({ models }))) as unknown as typeof fetch;
    expect(await findLocalModel("http://127.0.0.1:11434", "a:latest", tags([]))).toMatch(/not on this Mac/);
    expect(
      await findLocalModel(
        "http://127.0.0.1:11434",
        "a:latest",
        tags([{ name: "a:latest", remote_host: "https://ollama.com" }]),
      ),
    ).toMatch(/cloud/);
    expect(
      await findLocalModel(
        "http://127.0.0.1:11434",
        "a:latest",
        tags([{ name: "a:latest", digest: "sha256:1", size: 5 }]),
      ),
    ).toEqual({
      name: "a:latest",
      digest: "sha256:1",
      size: 5,
    });
  });
});
