import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { connect } from "@/server/db";
import { getCatalog } from "@/server/catalog";
import { cleanup, RETENTION_AFTER_EXPIRY_MS } from "@/server/maintenance";
import { pickContext, reasonsFor, searchFilms } from "@/server/picks";
import { FAST_CONFIRM_MS, recordSolo, sessionRef } from "@/server/solo";
import { buildDashboard, resolveWindow, toCsv } from "@/server/dashboard";
import { istDay } from "@/server/analytics";
import { pairReasons, SESSION_TTL_MS, type FieldFilm, type PilotFilm, type SearchHit } from "@/lib/pilot";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";
import { isSafeProviderLink } from "@/lib/watch";
import { POST } from "../../app/api/pilot/[action]/route";

// The single-screen pilot (DECISIONS.md D-024): Quick Pick, Movie Battle and their counts.
// Fictional demo catalogue (FLICKSY_CATALOG=demo, 40 films, d38–d40 are the Battle fixtures).

const sql = connect(process.env.DATABASE_URL!);
afterAll(() => sql.end());

const ALL = getCatalog().movies.map((m) => m.id);
const byId = new Map(getCatalog().movies.map((m) => [m.id, m]));
let ip = 0;

async function call<T = Record<string, unknown>>(action: string, body: unknown, address = `10.9.0.${ip}`) {
  const req = new NextRequest(`http://test/api/pilot/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": address },
    body: JSON.stringify(body),
  });
  const res = await POST(req, { params: Promise.resolve({ action }) });
  return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
}

interface Pick {
  cards: PilotFilm[];
  changed: number;
  eligible: number;
  left: number;
}
const pick = (b: {
  settings?: Partial<RoomSettings>;
  seen?: string[];
  current?: string[];
  replace: "all" | number[];
  seed?: string;
}) =>
  call<Pick>("pick", {
    settings: { ...DEFAULT_SETTINGS, ...b.settings },
    seen: [],
    current: [],
    seed: "s",
    ...b,
  });

const env = { ...process.env };
beforeEach(async () => {
  ip++;
  process.env.FLICKSY_QUICK_PICK = "on";
  process.env.FLICKSY_BATTLE = "on";
  await sql`TRUNCATE app.solo_sessions, app.daily_metrics, app.rate_limits`;
});
afterEach(() => {
  process.env = { ...env };
});

describe("Quick Pick", () => {
  it("deals three different films with a one-sentence reason each", async () => {
    const r = await pick({ replace: "all" });
    expect(r.status).toBe(200);
    expect(r.body.cards).toHaveLength(3);
    expect(r.body.changed).toBe(3);
    expect(r.body.eligible).toBe(ALL.length);
    expect(r.body.left).toBe(ALL.length - 3);
    const ids = r.body.cards.map((c) => c.id);
    expect(new Set(ids).size).toBe(3);
    const franchises = ids.map((x) => byId.get(x)!.franchise).filter(Boolean);
    expect(new Set(franchises).size).toBe(franchises.length);
    for (const c of r.body.cards) {
      expect(c.reason).toMatch(/^[A-Z].*\.$/);
      expect(c.reason).not.toMatch(/%|match|perfect|you'll love/i);
    }
    expect(new Set(r.body.cards.map((c) => c.reason)).size).toBe(3);
  });

  it("shows 0, 1, 2 or 3 films when that's all there is, and says how many are left", async () => {
    for (const n of [0, 1, 2, 3, 10]) {
      const keep = ALL.slice(0, n);
      const r = await pick({ replace: "all", seen: ALL.filter((x) => !keep.includes(x)) });
      expect(r.body.cards).toHaveLength(Math.min(n, 3));
      expect(r.body.changed).toBe(Math.min(n, 3));
      expect(r.body.left).toBe(Math.max(0, n - 3));
      for (const c of r.body.cards) expect(keep).toContain(c.id);
    }
  });

  it("swaps one card in place, keeps the others, and never brings back a seen film", async () => {
    const first = await pick({ replace: "all" });
    const current = first.body.cards.map((c) => c.id);
    const r = await pick({ replace: [1], seen: current, current, seed: "s:1" });
    expect(r.body.changed).toBe(1);
    const next = r.body.cards.map((c) => c.id);
    expect(next[0]).toBe(current[0]);
    expect(next[2]).toBe(current[2]);
    expect(current).not.toContain(next[1]);
  });

  it("never repeats a film until every eligible film has been on screen, then stops", async () => {
    const seen: string[] = [];
    let current: string[] = [];
    for (let i = 0; i < 30; i++) {
      const r = await pick({ replace: "all", seen, current, seed: `s:${i}` });
      if (r.body.changed === 0) {
        expect(r.body.left).toBe(0);
        expect(r.body.cards.map((c) => c.id)).toEqual(current); // the cards stay
        break;
      }
      const fresh = r.body.cards.slice(0, r.body.changed).map((c) => c.id);
      for (const id of fresh) expect(seen).not.toContain(id);
      seen.push(...fresh);
      current = r.body.cards.map((c) => c.id);
    }
    expect(new Set(seen).size).toBe(ALL.length);
  });

  it("a partial refresh changes what it can from the left and keeps the rest", async () => {
    const current = ["d01", "d02", "d04"];
    const unseen = "d05";
    const r = await pick({
      replace: "all",
      current,
      seen: ALL.filter((x) => x !== unseen),
    });
    expect(r.body.changed).toBe(1);
    expect(r.body.cards.map((c) => c.id)).toEqual([unseen, "d02", "d04"]);
  });

  it("a settings change applies to the next films and still skips films already shown", async () => {
    const first = await pick({ replace: "all" });
    const seen = first.body.cards.map((c) => c.id);
    const r = await pick({ replace: "all", seen, settings: { languages: ["hi"], maxRuntime: 120 } });
    for (const c of r.body.cards) {
      expect(c.language).toBe("hi");
      expect(c.runtime).toBeLessThanOrEqual(120);
      expect(seen).not.toContain(c.id);
    }
  });

  it("rejects a stale swap and bad input, and answers 404 while switched off", async () => {
    expect((await pick({ replace: [2], current: ["d01"] })).status).toBe(400);
    expect((await pick({ replace: "all", seen: ["../etc"] })).status).toBe(400);
    expect((await call("pick", { settings: { maxRuntime: "long" }, replace: "all", seed: "s" })).status).toBe(
      400,
    );
    process.env.FLICKSY_QUICK_PICK = "off";
    expect((await pick({ replace: "all" })).status).toBe(404);
    expect(
      (await call("event", { session: crypto.randomUUID(), mode: "quick", event: "entry" })).status,
    ).toBe(404);
  });

  it("offers where to watch only as safe searches on known services (D-025)", async () => {
    const r = await pick({ replace: "all" });
    for (const c of r.body.cards as PilotFilm[]) {
      expect(Array.isArray(c.watch)).toBe(true);
      for (const o of c.watch) {
        expect(isSafeProviderLink(o.service, o.url)).toBe(true);
        expect(o.url).toContain(encodeURIComponent(c.title));
      }
    }
    // Every demo film carries labelled demo services, so each card has at least one.
    expect((r.body.cards as PilotFilm[]).every((c) => c.watch.length > 0)).toBe(true);
  });
});

describe("reasons", () => {
  it("each film in a set gets a different, true sentence", () => {
    const ctx = pickContext(getCatalog(), Date.now());
    const set = ["d01", "d02", "d38"].map((x) => byId.get(x)!);
    const r = reasonsFor(set, DEFAULT_SETTINGS, ctx);
    expect(new Set(r.values()).size).toBe(3);
    // d38 is the only sports film and the only one from before 2015.
    expect([`The only sports film here.`, `The oldest of the three, from 2009.`]).toContain(r.get("d38"));
  });

  it("a head-to-head compares the two films", () => {
    const film = (p: Partial<PilotFilm>): PilotFilm => ({
      id: "x",
      title: "X",
      year: 2020,
      language: "hi",
      runtime: 120,
      genres: ["drama"],
      blurb: "",
      poster: null,
      reason: "Field reason.",
      watch: [],
      ...p,
    });
    expect(pairReasons(film({ genres: ["thriller"] }), film({ genres: ["comedy"] }))).toEqual([
      "The thriller of the two.",
      "The comedy of the two.",
    ]);
    expect(pairReasons(film({ runtime: 95 }), film({ runtime: 150 }))).toEqual([
      "Shorter by 55 min.",
      "The longer one, at 2 h 30 min.",
    ]);
    expect(pairReasons(film({ year: 2001 }), film({ year: 2022 }))).toEqual([
      "The older one, from 2001.",
      "The newer one, from 2022.",
    ]);
    // Nothing sets them apart: each keeps its field reason.
    expect(pairReasons(film({}), film({ reason: "Other." }))).toEqual(["Field reason.", "Other."]);
  });
});

describe("Movie Battle: building the field", () => {
  it("search finds same-name films and tells them apart by year and language", async () => {
    const r = await call<{ hits: SearchHit[] }>("search", {
      settings: DEFAULT_SETTINGS,
      q: "second innings",
    });
    const hits = r.body.hits.filter((h) => h.title === "Second Innings");
    expect(hits.map((h) => [h.id, h.year, h.language]).sort()).toEqual([
      ["d38", 2009, "hi"],
      ["d39", 2022, "en"],
    ]);
    const y = await call<{ hits: SearchHit[] }>("search", {
      settings: DEFAULT_SETTINGS,
      q: "second innings 2022",
    });
    expect(y.body.hits.map((h) => h.id)).toEqual(["d39"]);
    const ctx = pickContext(getCatalog(), Date.now());
    expect(searchFilms(ctx, "ek lambi", DEFAULT_SETTINGS)[0].id).toBe("d40");
    expect(searchFilms(ctx, "e", DEFAULT_SETTINGS)).toEqual([]);
  });

  it("search flags clashes with the settings instead of hiding the film", async () => {
    const r = await call<{ hits: SearchHit[] }>("search", {
      settings: { ...DEFAULT_SETTINGS, maxRuntime: 120 },
      q: "ek lambi raat",
    });
    expect(r.body.hits[0].id).toBe("d40");
    expect(r.body.hits[0].conflicts).toEqual(["Longer than 2 hours"]);
  });

  it("never stores what was searched", async () => {
    await call("search", { settings: DEFAULT_SETTINGS, q: "second innings" });
    const dump = JSON.stringify([
      await sql`SELECT * FROM app.daily_metrics`,
      await sql`SELECT * FROM app.solo_sessions`,
      await sql`SELECT * FROM app.rate_limits`,
      await sql`SELECT * FROM app.events`,
    ]);
    expect(dump.toLowerCase()).not.toContain("innings");
  });

  const deal = (slots: (string | null)[], dismissed: string[] = [], settings: Partial<RoomSettings> = {}) =>
    call<{ dealt: { slot: number; film: SearchHit }[]; eligible: number; left: number; short: number }>(
      "deal",
      {
        settings: { ...DEFAULT_SETTINGS, ...settings },
        slots,
        dismissed,
        seed: "deal",
      },
    );

  it("0 nominations: deals a full field of 8 distinct films", async () => {
    const r = await deal(new Array(8).fill(null));
    expect(r.body.dealt.map((d) => d.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(r.body.dealt.map((d) => d.film.id)).size).toBe(8);
    expect(r.body.short).toBe(0);
  });

  it("5 nominations: 3 wildcards in the open spots, never a nominee or a removed film", async () => {
    const noms = ["d01", "d02", "d03", "d04", "d05"];
    const slots = [...noms, null, null, null];
    const r = await deal(slots, ["d06", "d07"]);
    expect(r.body.dealt.map((d) => d.slot)).toEqual([5, 6, 7]);
    for (const d of r.body.dealt) expect([...noms, "d06", "d07"]).not.toContain(d.film.id);
  });

  it("5 nominations and exactly 3 eligible wildcards left: all 3 dealt, nothing short", async () => {
    const noms = ["d01", "d02", "d03", "d04", "d05"];
    const three = ["d10", "d20", "d30"];
    const dismissed = ALL.filter((x) => !noms.includes(x) && !three.includes(x));
    const r = await deal([...noms, null, null, null], dismissed);
    expect(r.body.dealt.map((d) => d.film.id).sort()).toEqual(three);
    expect(r.body.short).toBe(0);
    expect(r.body.left).toBe(0);
  });

  it("8 nominations: no wildcards; a tiny pool deals what exists and says how many spots are short", async () => {
    expect((await deal(["d01", "d02", "d03", "d04", "d05", "d06", "d07", "d08"])).body.dealt).toEqual([]);
    const one = ALL.filter((x) => x !== "d09");
    const r = await deal(new Array(8).fill(null), one);
    expect(r.body.dealt.map((d) => d.film.id)).toEqual(["d09"]);
    expect(r.body.short).toBe(7);
  });

  it("a settings change reports each clashing film and never removes one", async () => {
    const r = await call<{ conflicts: Record<string, string[]>; missing: string[] }>("check", {
      settings: { ...DEFAULT_SETTINGS, languages: ["en"], maxRuntime: 120 },
      ids: ["d01", "d02", "d40", "nope-1"],
    });
    expect(r.body.conflicts.d01).toEqual(["Not in English"]);
    expect(r.body.conflicts.d02).toEqual(["Longer than 2 hours"]);
    expect(r.body.conflicts.d40).toEqual(["Not in English", "Longer than 2 hours"]);
    expect(r.body.missing).toEqual(["nope-1"]);
  });

  const entries = (ids: string[], kept = false) =>
    ids.map((id, i) => ({ id, origin: i < 3 ? "nominee" : "wildcard", kept }));

  it("start freezes eight distinct films in a fair, one-time shuffle", async () => {
    const ids = ["d01", "d02", "d03", "d04", "d05", "d06", "d07", "d38"];
    const a = await call<{ seed: string; field: FieldFilm[] }>("start", {
      settings: DEFAULT_SETTINGS,
      entries: entries(ids),
    });
    expect(a.status).toBe(200);
    expect(a.body.field.map((f) => f.id).sort()).toEqual([...ids].sort());
    const origin = Object.fromEntries(entries(ids).map((e) => [e.id, e.origin]));
    for (const f of a.body.field) {
      expect(f.origin).toBe(origin[f.id]);
      expect(f.title).toBe(byId.get(f.id)!.title);
    }
    const b = await call<{ seed: string; field: FieldFilm[] }>("start", {
      settings: DEFAULT_SETTINGS,
      entries: entries(ids),
    });
    expect(b.body.seed).not.toBe(a.body.seed);
  });

  it("start refuses duplicates, fewer than 8, unknown films and unresolved clashes", async () => {
    const s = DEFAULT_SETTINGS;
    const dup = ["d01", "d01", "d03", "d04", "d05", "d06", "d07", "d08"];
    expect((await call("start", { settings: s, entries: entries(dup) })).status).toBe(409);
    expect((await call("start", { settings: s, entries: entries(dup.slice(1)) })).status).toBe(400);
    const unknown = ["d01", "d02", "d03", "d04", "d05", "d06", "d07", "zz-gone"];
    expect((await call("start", { settings: s, entries: entries(unknown) })).status).toBe(409);
    const long = { ...s, maxRuntime: 120 };
    const withLong = ["d01", "d03", "d04", "d05", "d06", "d07", "d08", "d40"];
    expect((await call("start", { settings: long, entries: entries(withLong) })).status).toBe(409);
    expect((await call("start", { settings: long, entries: entries(withLong, true) })).status).toBe(200);
  });

  it("answers 404 for every Battle action while FLICKSY_BATTLE is off, Quick Pick unaffected", async () => {
    process.env.FLICKSY_BATTLE = "off";
    expect((await call("search", { settings: DEFAULT_SETTINGS, q: "chai" })).status).toBe(404);
    expect(
      (await call("deal", { settings: DEFAULT_SETTINGS, slots: new Array(8).fill(null), seed: "x" })).status,
    ).toBe(404);
    expect((await pick({ replace: "all" })).status).toBe(200);
  });
});

describe("single-screen measurement", () => {
  const T0 = Date.parse("2026-12-19T14:00:00Z");
  const day = istDay(T0);
  const counts = async (mode = "battle") =>
    Object.fromEntries(
      (
        await sql`SELECT metric, value FROM app.daily_metrics WHERE dim = 'mode' AND key = ${mode} AND day = ${day}`
      ).map((r) => [r.metric, Number(r.value)]),
    );
  const rec = (
    session: string,
    event: string,
    extra: Record<string, unknown> = {},
    at = T0,
    mode = "battle",
  ) =>
    recordSolo(sql, {
      session,
      mode: mode as "battle",
      event: event as "start",
      traffic: "pilot",
      now: at,
      ...extra,
    });

  it("counts each transition once per session, in order, however often it is sent", async () => {
    const s = crypto.randomUUID();
    for (const e of ["entry", "start", "first_match", "champion", "confirm"]) {
      expect(await rec(s, e, {}, T0 + 1000)).toBe(true);
      expect(await rec(s, e, {}, T0 + 2000)).toBe(false); // retry or reload
    }
    expect(await counts()).toEqual({
      entry: 1,
      start: 1,
      first_match: 1,
      champion: 1,
      confirm: 1,
      confirm_180: 1,
    });
  });

  it("ignores transitions out of order or for the wrong mode", async () => {
    const s = crypto.randomUUID();
    await rec(s, "entry");
    expect(await rec(s, "champion")).toBe(false); // no first match yet
    expect(await rec(s, "confirm")).toBe(false); // not started
    expect(await rec(s, "start", {}, T0, "quick")).toBe(false); // a battle session
    await rec(s, "start");
    await rec(s, "first_match");
    expect(await rec(s, "confirm")).toBe(false); // no champion yet
    await rec(s, "empty");
    expect(await rec(s, "champion")).toBe(false); // already ended with nothing
    expect(await counts()).toEqual({ entry: 1, start: 1, first_match: 1, empty: 1 });
  });

  it("the 3-minute figure runs from mode entry, on server time", async () => {
    const fast = crypto.randomUUID();
    const slow = crypto.randomUUID();
    for (const s of [fast, slow]) {
      await rec(s, "entry", {}, T0, "quick");
      await rec(s, "start", {}, T0 + 1000, "quick");
    }
    await rec(fast, "confirm", {}, T0 + FAST_CONFIRM_MS, "quick");
    await rec(slow, "confirm", {}, T0 + FAST_CONFIRM_MS + 1, "quick");
    expect(await counts("quick")).toMatchObject({ confirm: 2, confirm_180: 1 });
  });

  it("just for fun and confirmation exclude each other; playback needs a confirmation and moves when corrected", async () => {
    const a = crypto.randomUUID();
    for (const e of ["entry", "start", "first_match", "champion"]) await rec(a, e);
    expect(await rec(a, "playback", { answer: "yes" })).toBe(false);
    await rec(a, "fun");
    expect(await rec(a, "confirm")).toBe(false);
    const b = crypto.randomUUID();
    for (const e of ["entry", "start", "first_match", "champion", "confirm"]) await rec(b, e);
    expect(await rec(b, "fun")).toBe(false);
    await rec(b, "playback", { answer: "yes" });
    await rec(b, "playback", { answer: "yes" });
    await rec(b, "playback", { answer: "no" });
    const c = await counts();
    expect(c).toMatchObject({ fun: 1, confirm: 1, playback_yes: 0, playback_no: 1 });
    expect(c.playback_later).toBeUndefined(); // silence is not "no"
  });

  it("a replay is a new game, never a new arrival", async () => {
    await rec(crypto.randomUUID(), "entry");
    await rec(crypto.randomUUID(), "entry", { replay: true });
    expect(await counts()).toEqual({ entry: 1, replay: 1 });
  });

  it("ignores events after the two-hour session ends", async () => {
    const s = crypto.randomUUID();
    await rec(s, "entry");
    expect(await rec(s, "start", {}, T0 + SESSION_TTL_MS + 1)).toBe(false);
  });

  it("a failed write returns false and never throws; analytics off writes nothing", async () => {
    const broken = { begin: async () => Promise.reject(new Error("database down")) } as never;
    await expect(
      recordSolo(broken, {
        session: crypto.randomUUID(),
        mode: "quick",
        event: "entry",
        traffic: "pilot",
        now: T0,
      }),
    ).resolves.toBe(false);
    process.env.FLICKSY_ANALYTICS = "off";
    expect(await rec(crypto.randomUUID(), "entry")).toBe(false);
    expect(await counts()).toEqual({});
  });

  it("stores only a hashed session reference, and nothing about films", async () => {
    const s = crypto.randomUUID();
    await rec(s, "entry");
    const rows = await sql`SELECT * FROM app.solo_sessions`;
    expect(rows[0].ref).toBe(sessionRef(s));
    expect(JSON.stringify(rows)).not.toContain(s);
    expect(Object.keys(rows[0]).sort()).toEqual([
      "entered_at",
      "expires_at",
      "home", // one of three fixed words for the homepage version (D-026), or null
      "marks",
      "mode",
      "ref",
      "replay",
      "traffic",
    ]);
  });

  it("the event endpoint always answers 204, even for junk, and labels demo traffic", async () => {
    expect((await call("event", { junk: true })).status).toBe(204);
    const s = crypto.randomUUID();
    expect((await call("event", { session: s, mode: "battle", event: "entry" })).status).toBe(204);
    const [row] = await sql`SELECT traffic FROM app.solo_sessions WHERE ref = ${sessionRef(s)}`;
    expect(row.traffic).toBe("demo");
  });

  it("session rows go 24 hours after expiry; the daily counts stay", async () => {
    const s = crypto.randomUUID();
    await rec(s, "entry");
    const before = await cleanup(sql, T0 + SESSION_TTL_MS + RETENTION_AFTER_EXPIRY_MS - 1);
    expect(before.soloSessionsDeleted).toBe(0);
    const after = await cleanup(sql, T0 + SESSION_TTL_MS + RETENTION_AFTER_EXPIRY_MS + 1);
    expect(after.soloSessionsDeleted).toBe(1);
    expect(await counts()).toEqual({ entry: 1 });
  });

  it("the dashboard reports each mode against its own starts, apart from the room funnel", async () => {
    const q = crypto.randomUUID();
    for (const e of ["entry", "start", "confirm"]) await rec(q, e, {}, T0, "quick");
    await rec(q, "playback", { answer: "later" }, T0, "quick");
    const b = crypto.randomUUID();
    for (const e of ["entry", "start", "first_match", "champion", "fun"]) await rec(b, e);
    const rows = (
      await sql`SELECT day::text AS day, traffic, dim, key, metric, value FROM app.daily_metrics`
    ).map((r) => ({ ...r, value: Number(r.value), open: false }));
    const d = buildDashboard({
      rows: rows as never,
      window: resolveWindow("all", T0 + 60_000, null),
      now: T0 + 60_000,
      includeInternal: false,
      coverageStart: null,
      lastAggregation: null,
      aggregationError: null,
    });
    const [quick, battle] = d.solo;
    expect(quick).toMatchObject({ entries: 1, starts: 1, confirmed: { n: 1, d: 1 }, fast: { n: 1, d: 1 } });
    expect(quick.playback).toEqual({ yes: 0, no: 0, later: 1, unanswered: 0 });
    expect(battle).toMatchObject({ starts: 1, champion: { n: 1, d: 1 }, confirmed: { n: 0, d: 1 }, fun: 1 });
    expect(d.started).toBe(0); // rooms untouched
    expect(toCsv(d)).toContain("single_screen,confirmed_of_starts,quick,1,1");
  });
});
