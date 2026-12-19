import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { connect } from "@/server/db";
import * as rooms from "@/server/rooms";
import { cleanup, maybeCleanup, RETENTION_AFTER_EXPIRY_MS } from "@/server/maintenance";
import { aggregateClosedRooms, istDay, istMidnight, liveRows, parseSource } from "@/server/analytics";
import { buildDashboard, loadDashboard, pct, resolveWindow, toCsv, weeklySummary } from "@/server/dashboard";
import { demoDashboard } from "@/server/demo-analytics";
import { checkPassphrase, isOwnerSession, newSession } from "@/server/owner";
import type { Choice } from "@/lib/types";

/**
 * Founder analytics (Flicksy-Analytics.md, D-020). Rooms are played through the real room code, then
 * their clocks are moved in SQL to hit exact timings. Unit rooms use the demo catalogue, so they are
 * relabelled as pilot traffic to appear in the live view, the way a real pilot room would.
 */

const sql = connect(process.env.DATABASE_URL!);
afterAll(() => sql.end());

class Browser {
  jar = new Map<string, string>();
  cred: rooms.CredentialReader = (id) => this.jar.get(id);
  joinKey = crypto.randomUUID();
}
interface Room {
  host: Browser;
  guests: Browser[];
  invite: string;
  roomId: string;
}

async function newRoom(source: string, guests = 0, label = "Host"): Promise<Room> {
  const host = new Browser();
  const r = await rooms.createRoom(sql, { label, joinKey: host.joinKey, source });
  host.jar.set(r.roomId, r.credential);
  const room: Room = { host, guests: [], invite: r.invite, roomId: r.roomId };
  for (let i = 0; i < guests; i++) await addGuest(room, `Guest ${i + 1}`);
  return room;
}
async function addGuest(room: Room, label: string) {
  const b = new Browser();
  const r = await rooms.joinRoom(sql, room.invite, b.cred, { label, joinKey: b.joinKey });
  if (r.credential) b.jar.set(r.roomId, r.credential);
  room.guests.push(b);
  return b;
}
const people = (r: Room) => [r.host, ...r.guests];
const snap = (b: Browser, invite: string) => rooms.getSnapshot(sql, invite, b.cred, "http://test");

/** Votes one ballot; duplicate delivery of the first reaction and a retried submit are deliberate. */
async function vote(b: Browser, invite: string, pick: (i: number) => Choice, submit = true) {
  const s = await snap(b, invite);
  let seq = 1;
  for (const [i, m] of s.round!.movies.entries()) {
    const input = {
      round: s.round!.number,
      movieId: m.id,
      choice: pick(i),
      seq: seq++,
      actionId: crypto.randomUUID(),
    };
    await rooms.react(sql, invite, b.cred, input);
    if (i === 0) await rooms.react(sql, invite, b.cred, input);
  }
  if (submit) {
    await rooms.submitBallot(sql, invite, b.cred, { round: s.round!.number });
    await rooms.submitBallot(sql, invite, b.cred, { round: s.round!.number });
  }
}
async function confirmTop(r: Room, round: number) {
  const s = await snap(r.host, r.invite);
  await rooms.confirmMovie(sql, r.invite, r.host.cred, { round, movieId: s.result!.ranked[0].movieId });
  await rooms.confirmMovie(sql, r.invite, r.host.cred, { round, movieId: s.result!.ranked[0].movieId }); // second tab
}
/** Puts the confirmation exactly `s` seconds after the room was created. */
const confirmAfter = (r: Room, s: number) =>
  sql`UPDATE app.decisions d SET confirmed_at = rm.created_at + ${s * 1000}
      FROM app.rooms rm WHERE rm.id = d.room_id AND d.room_id = ${r.roomId}`;
/** Closes every room (as if two hours had passed) and relabels unit-test rooms as pilot traffic. */
const closeAll = (now = Date.now()) =>
  sql`UPDATE app.rooms SET expires_at = ${now - 1000}, traffic = 'pilot' WHERE traffic = 'demo'`;

const COVERAGE = Date.parse("2026-01-01T00:00:00Z");
beforeEach(async () => {
  await sql`TRUNCATE app.rooms CASCADE`;
  await sql`TRUNCATE app.events, app.rate_limits, app.daily_metrics, app.analytics_meta`;
  await sql`INSERT INTO app.analytics_meta (key, value, updated_at) VALUES ('coverage_start', ${String(COVERAGE)}, ${COVERAGE})`;
});
afterEach(() => {
  delete process.env.FLICKSY_ANALYTICS;
});

/** The eight closed rooms of the brief. */
async function eightRooms() {
  // A (ig): nobody joined.
  await newRoom("ig");
  // B (warm): a guest joined, voting never started.
  await newRoom("warm", 1);
  // C (ig): started, one ballot, then expired.
  const c = await newRoom("ig", 1);
  await rooms.startRound(sql, c.invite, c.host.cred);
  await vote(c.host, c.invite, () => "want");
  await vote(c.guests[0], c.invite, () => "want", false);
  // D (partner): two ballots, no match, no retry.
  const d = await newRoom("partner", 1);
  await rooms.startRound(sql, d.invite, d.host.cred);
  for (const b of people(d)) await vote(b, d.invite, () => "no");
  // E (ig): the same three people twice. Round 1 no match, round 2 match, confirmed at 181 s, playback No.
  const e = await newRoom("ig", 2);
  await rooms.startRound(sql, e.invite, e.host.cred);
  for (const b of people(e)) await vote(b, e.invite, (i) => (i % 2 ? "seen" : "no"));
  await rooms.startRound(sql, e.invite, e.host.cred);
  await rooms.startRound(sql, e.invite, e.host.cred); // duplicate tap
  for (const b of people(e)) await vote(b, e.invite, () => "fine");
  await confirmTop(e, 2);
  await confirmAfter(e, 181);
  await rooms.recordFollowup(sql, e.invite, e.host.cred, { answer: "no" });
  // F (next): two ballots, confirmed at exactly 180 s, playback Yes (after a Later).
  const f = await newRoom("next", 1);
  await rooms.startRound(sql, f.invite, f.host.cred);
  for (const b of people(f)) await vote(b, f.invite, () => "want");
  await confirmTop(f, 1);
  await confirmAfter(f, 180);
  await rooms.recordFollowup(sql, f.invite, f.host.cred, { answer: "later" });
  await rooms.recordFollowup(sql, f.invite, f.host.cred, { answer: "yes" });
  // G (direct): four ballots, confirmed at 99 s, no playback response.
  const g = await newRoom("direct", 3);
  await rooms.startRound(sql, g.invite, g.host.cred);
  for (const b of people(g)) await vote(b, g.invite, () => "fine");
  await confirmTop(g, 1);
  await confirmAfter(g, 99);
  // H (warm): three ballots, match, never confirmed.
  const h = await newRoom("warm", 2);
  await rooms.startRound(sql, h.invite, h.host.cred);
  for (const b of people(h)) await vote(b, h.invite, () => "want");
  await closeAll();
}

function expectFixture(d: ReturnType<typeof buildDashboard>) {
  expect(d.funnel.map((s) => s.count)).toEqual([8, 7, 6, 5, 4, 3]);
  expect(d.funnel.map((s) => s.lostAfter)).toEqual([1, 1, 1, 1, 1, null]);
  expect(d.participations).toBe(14);
  expect(d.decision).toEqual({ n: 3, d: 6 });
  expect(d.fast).toEqual({ n: 2, d: 6 });
  expect(d.recs.noMatch).toEqual({ n: 2, d: 5 });
  expect(d.recs.recoveredOnRetry).toEqual({ n: 1, d: 2 });
  expect(d.playback).toMatchObject({ yes: 1, no: 1, unknown: 1 });
  expect(d.playback.ofConfirmed).toEqual({ n: 1, d: 3 });
  expect(d.playback.ofAnswered).toEqual({ n: 1, d: 2 });
  expect(d.medianConfirmSeconds).toBe(180);
  const ig = d.sources.find((s) => s.key === "ig")!;
  expect(ig).toMatchObject({ created: 3, started: 2, qualified: 1, confirmed: 1 });
  expect(d.retriedRooms).toBe(1);
  expect(d.provisional).toBe(false);
}

describe("the eight-room fixture", () => {
  it("matches the expected counts live, after aggregation, after deletion, and with repeats", async () => {
    await eightRooms();
    // A preview/test room and a demo room are played to the end too, and must change nothing.
    const test = await rooms.createRoom(sql, { label: "T", joinKey: "t", testTraffic: true, source: "ig" });
    expect(test.invite).toBeTruthy();
    await rooms.createRoom(sql, { label: "Demo", joinKey: "d", source: "ig" }); // stays demo traffic

    const now = Date.now();
    const w = resolveWindow("all", now, COVERAGE);
    const live = await liveRows(sql, COVERAGE, ["pilot"], now);
    const fromLive = buildDashboard({
      rows: live.rows,
      window: w,
      now,
      includeInternal: false,
      coverageStart: COVERAGE,
      lastAggregation: null,
      aggregationError: null,
    });
    expectFixture(fromLive);

    // Aggregated (loadDashboard folds closed rooms first), twice: nothing is counted twice.
    expectFixture(await loadDashboard(sql, { range: "all", includeInternal: false, now }));
    expectFixture(await loadDashboard(sql, { range: "all", includeInternal: true, now }));
    const [{ n: left }] =
      await sql`SELECT count(*)::int AS n FROM app.rooms WHERE traffic = 'pilot' AND aggregated_at IS NULL`;
    expect(left).toBe(0);

    // Retention: rooms go, counts stay. Cleanup run twice, and concurrently.
    const later = now + RETENTION_AFTER_EXPIRY_MS + 60_000;
    await Promise.all([cleanup(sql, later), cleanup(sql, later)]);
    await cleanup(sql, later);
    const [{ n: roomsLeft }] = await sql`SELECT count(*)::int AS n FROM app.rooms WHERE traffic = 'pilot'`;
    expect(roomsLeft).toBe(0);
    expect((await sql`SELECT count(*)::int AS n FROM app.events`)[0].n).toBe(0);
    const after = await loadDashboard(sql, { range: "all", includeInternal: false, now: later });
    expectFixture(after);
    expect(after.gaps).toBe(0);

    // The readout names the largest loss and says the sample is small.
    expect(after.summary.join(" ")).toMatch(/Only 8 closed rooms/);
    expect(after.biggestLoss?.lostAfter).toBe(1);

    // The export is aggregate-only.
    const csv = toCsv(after);
    expect(csv).toContain("rates,decision,all,3,6");
    expect(csv).toContain("rates,fast_decision,all,2,6");
    expect(csv).not.toMatch(/Host|Guest|[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("keeps names, invites, ids and votes out of the stored counts", async () => {
    await eightRooms();
    const ids = (await sql`SELECT id, invite_token FROM app.rooms`).flatMap((r) => [r.id, r.invite_token]);
    await loadDashboard(sql, { range: "all", includeInternal: false });
    await cleanup(sql, Date.now() + RETENTION_AFTER_EXPIRY_MS + 60_000);
    const dump =
      JSON.stringify(await sql`SELECT * FROM app.daily_metrics`) +
      JSON.stringify(await sql`SELECT * FROM app.analytics_meta`);
    for (const id of ids) expect(dump).not.toContain(id);
    expect(dump).not.toMatch(/Host|Guest/);
    expect(dump).not.toMatch(/"(want|fine|no|seen)"/);
  });
});

describe("first-round recommendation classes", () => {
  it("classifies WWFS, SSFW, WNFW, WSNF, FFFF, WFFW as 2, 1, 1, 1, 1", async () => {
    const r = await newRoom("direct", 3);
    await rooms.startRound(sql, r.invite, r.host.cred);
    // Deal exactly six cards (a filter-limited deck), keeping the frozen order.
    await sql`UPDATE app.rounds SET
        movie_ids = (SELECT jsonb_agg(x ORDER BY i) FROM jsonb_array_elements(movie_ids) WITH ORDINALITY t(x, i) WHERE i <= 6),
        movies = CASE WHEN jsonb_typeof(movies) = 'array'
          THEN (SELECT jsonb_agg(x ORDER BY i) FROM jsonb_array_elements(movies) WITH ORDINALITY t(x, i) WHERE i <= 6)
          ELSE movies END
      WHERE room_id = ${r.roomId}`;
    const cards = ["WWFS", "SSFW", "WNFW", "WSNF", "FFFF", "WFFW"];
    const letter: Record<string, Choice> = { W: "want", F: "fine", N: "no", S: "seen" };
    for (const [p, b] of people(r).entries()) await vote(b, r.invite, (i) => letter[cards[i][p]]);
    await closeAll();
    const d = await loadDashboard(sql, { range: "all", includeInternal: false });
    expect(d.recs.categories.map((c) => c.n)).toEqual([2, 1, 1, 1, 1]);
    expect(d.recs.dealt).toBe(6);
    // Four Seen taps, three titles affected.
    expect(d.recs.seenAffected).toEqual({ n: 3, d: 6 });
    expect(d.recs.noAffected).toEqual({ n: 2, d: 6 });
    expect(d.recs.withWant).toEqual({ n: 1, d: 1 });
    expect(d.recs.smallPool).toEqual({ n: 1, d: 1 });
    expect(d.recs.bySize.find((b) => b.key === "3-4")).toMatchObject({ started: 1, completed: 1 });
    const s = await snap(r.host, r.invite).catch(() => null);
    if (s?.result) expect(s.result.ranked.map((t) => t.movieId)).toHaveLength(2);
  });
});

describe("edge cases", () => {
  it("a failed analytics write never breaks the game", async () => {
    await sql.unsafe(`CREATE OR REPLACE FUNCTION app.fail_events() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'analytics down'; END $$`);
    await sql.unsafe(
      `CREATE TRIGGER fail_events BEFORE INSERT ON app.events FOR EACH ROW EXECUTE FUNCTION app.fail_events()`,
    );
    try {
      const r = await newRoom("ig", 1);
      await rooms.startRound(sql, r.invite, r.host.cred);
      for (const b of people(r)) await vote(b, r.invite, () => "want");
      await confirmTop(r, 1);
      expect((await snap(r.host, r.invite)).phase).toBe("decided");
      expect((await sql`SELECT count(*)::int AS n FROM app.events`)[0].n).toBe(0);
    } finally {
      await sql.unsafe(`DROP TRIGGER fail_events ON app.events; DROP FUNCTION app.fail_events()`);
    }
  });

  it("one switch stops analytics writes without touching the game or the deletion deadline", async () => {
    process.env.FLICKSY_ANALYTICS = "off";
    const r = await newRoom("ig", 1);
    await rooms.startRound(sql, r.invite, r.host.cred);
    for (const b of people(r)) await vote(b, r.invite, () => "want");
    await confirmTop(r, 1);
    await closeAll();
    expect((await sql`SELECT count(*)::int AS n FROM app.events`)[0].n).toBe(0);
    const res = await cleanup(sql, Date.now() + RETENTION_AFTER_EXPIRY_MS + 60_000);
    expect(res.roomsDeleted).toBe(1);
    expect((await sql`SELECT count(*)::int AS n FROM app.daily_metrics`)[0].n).toBe(0);
  });

  it("a removed guest's ballot is not a participation", async () => {
    const r = await newRoom("warm", 2);
    await rooms.startRound(sql, r.invite, r.host.cred);
    const [quiet] = await sql`SELECT id FROM app.members WHERE room_id = ${r.roomId} AND label = 'Guest 2'`;
    await vote(r.guests[1], r.invite, () => "want", false);
    await sql`UPDATE app.members SET last_active_at = last_active_at - 60000 WHERE id = ${quiet.id}`;
    await rooms.excludeMember(sql, r.invite, r.host.cred, { memberId: quiet.id, round: 1 });
    for (const b of [r.host, r.guests[0]]) await vote(b, r.invite, () => "want");
    await confirmTop(r, 1);
    await closeAll();
    const d = await loadDashboard(sql, { range: "all", includeInternal: false });
    expect(d.participations).toBe(2);
    expect(d.qualified).toBe(1);
    expect(d.confirmed).toBe(1);
  });

  it("an expired invite can't join and adds nothing", async () => {
    const r = await newRoom("ig");
    await closeAll();
    await expect(addGuest(r, "Late")).rejects.toMatchObject({ status: 410 });
    const d = await loadDashboard(sql, { range: "all", includeInternal: false });
    expect(d.funnel.map((s) => s.count)).toEqual([1, 0, 0, 0, 0, 0]);
    expect(d.biggestLoss?.key).toBe("created");
  });

  it("a retry after midnight stays on the day the room was created, and the clock never restarts", async () => {
    const r = await newRoom("next", 1);
    await rooms.startRound(sql, r.invite, r.host.cred);
    for (const b of people(r)) await vote(b, r.invite, () => "no");
    await rooms.startRound(sql, r.invite, r.host.cred);
    for (const b of people(r)) await vote(b, r.invite, () => "want");
    await confirmTop(r, 2);
    // Created at 23:58 India time yesterday; confirmed 5 minutes later, after midnight.
    const yesterday = istDay(Date.now() - 86_400_000);
    const created = istMidnight(istDay(Date.now())) - 120_000;
    await sql`UPDATE app.rooms SET created_at = ${created} WHERE id = ${r.roomId}`;
    await confirmAfter(r, 300);
    await closeAll();
    const d = await loadDashboard(sql, { range: "all", includeInternal: false });
    expect(d.confirmed).toBe(1);
    expect(d.fast).toEqual({ n: 0, d: 1 });
    expect(d.medianConfirmSeconds).toBe(300);
    const [{ day }] =
      await sql`SELECT DISTINCT day::text AS day FROM app.daily_metrics WHERE metric = 'confirmed'`;
    expect(day).toBe(yesterday);
    expect((await loadDashboard(sql, { range: "today", includeInternal: false })).confirmed).toBe(0);
  });

  it("open rooms are provisional and never counted as lost", async () => {
    const r = await newRoom("ig", 1);
    await rooms.startRound(sql, r.invite, r.host.cred);
    await sql`UPDATE app.rooms SET traffic = 'pilot'`;
    const d = await loadDashboard(sql, { range: "today", includeInternal: false });
    expect(d.funnel[2].count).toBe(1);
    expect(d.provisional).toBe(true);
    expect(d.openRooms).toBe(1);
    expect(d.closedRooms).toBe(0);
    expect(d.funnel.every((s) => !s.lostAfter)).toBe(true);
    expect(d.summary[0]).toMatch(/No closed rooms/);
    // And it is not aggregated while open.
    expect((await aggregateClosedRooms(sql, Date.now())).aggregated).toBe(0);
  });

  it("rooms deleted before they were counted show up as a gap, not as guesses", async () => {
    await newRoom("ig");
    await closeAll(Date.now() - RETENTION_AFTER_EXPIRY_MS - 120_000);
    // Aggregation breaks (any count except the gap counter fails to write)…
    await sql.unsafe(`CREATE OR REPLACE FUNCTION app.fail_metrics() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.metric <> 'lost_unaggregated' THEN RAISE EXCEPTION 'metrics down'; END IF; RETURN NEW; END $$`);
    await sql.unsafe(
      `CREATE TRIGGER fail_metrics BEFORE INSERT ON app.daily_metrics FOR EACH ROW EXECUTE FUNCTION app.fail_metrics()`,
    );
    try {
      const res = await cleanup(sql, Date.now());
      expect(res).toMatchObject({ aggregated: 0, aggregationFailed: 1, gaps: 1, roomsDeleted: 1 });
    } finally {
      await sql.unsafe(`DROP TRIGGER fail_metrics ON app.daily_metrics; DROP FUNCTION app.fail_metrics()`);
    }
    // …yet the deletion deadline held, and the room is reported as a gap rather than guessed at.
    expect((await sql`SELECT count(*)::int AS n FROM app.rooms`)[0].n).toBe(0);
    const d = await loadDashboard(sql, { range: "all", includeInternal: false });
    expect(d.funnel[0].count).toBe(0);
    expect(d.gaps).toBe(1);
    expect(d.aggregationError).toBe("1 room(s) could not be aggregated");
  });

  it("empty data shows dashes, not zeros dressed up as rates", () => {
    const now = Date.now();
    const d = buildDashboard({
      rows: [],
      window: resolveWindow("7d", now, COVERAGE),
      now,
      includeInternal: false,
      coverageStart: COVERAGE,
      lastAggregation: null,
      aggregationError: null,
    });
    expect(pct(d.decision)).toBeNull();
    expect(pct(d.playback.ofConfirmed)).toBeNull();
    expect(d.medianConfirmSeconds).toBeNull();
    expect(d.observation).toMatch(/No rooms were created/);
    expect(weeklySummary(d)[0]).toMatch(/nothing to diagnose/);
  });

  it("accepts only allowlisted sources and never overwrites one", async () => {
    expect(parseSource("ig")).toBe("ig");
    for (const bad of ["IG", "https://evil.example", "", null, 42, "unmeasured"])
      expect(parseSource(bad)).toBe("direct");
    const r = await newRoom("https://evil.example/?x=1");
    const [{ source }] = await sql`SELECT source FROM app.rooms WHERE id = ${r.roomId}`;
    expect(source).toBe("direct");
    // A fresh room started from a decided room is direct, and keeps the parent's traffic class.
    const p = await newRoom("ig", 1);
    await rooms.startRound(sql, p.invite, p.host.cred);
    for (const b of people(p)) await vote(b, p.invite, () => "want");
    await confirmTop(p, 1);
    const fresh = await rooms.freshRoom(sql, p.invite, p.host.cred, { joinKey: p.host.joinKey });
    const [child] = await sql`SELECT source, traffic FROM app.rooms WHERE invite_token = ${fresh.invite}`;
    expect(child).toMatchObject({ source: "direct", traffic: "demo" });
    const [parent] = await sql`SELECT source FROM app.rooms WHERE id = ${p.roomId}`;
    expect(parent.source).toBe("ig");
  });

  it("owner rooms are internal, and test rooms never reach the live view", async () => {
    const own = await rooms.createRoom(sql, { label: "", joinKey: "o", owner: true });
    const t = await rooms.createRoom(sql, { label: "", joinKey: "t", testTraffic: true });
    const rows = await sql`SELECT id, traffic FROM app.rooms`;
    // The unit suite runs on the demo catalogue, which outranks both labels; check the rule directly.
    expect(rows.find((r) => r.id === own.roomId)!.traffic).toBe("demo");
    expect(rows.find((r) => r.id === t.roomId)!.traffic).toBe("demo");
    await sql`UPDATE app.rooms SET traffic = 'internal' WHERE id = ${own.roomId}`;
    await sql`UPDATE app.rooms SET traffic = 'test' WHERE id = ${t.roomId}`;
    await closeAll();
    expect((await loadDashboard(sql, { range: "all", includeInternal: false })).funnel[0].count).toBe(0);
    expect((await loadDashboard(sql, { range: "all", includeInternal: true })).funnel[0].count).toBe(1);
  });

  it("rooms with an excluded nickname count as internal, and the name is never stored", async () => {
    process.env.FLICKSY_EXCLUDE_NAMES = "rigved, ab";
    try {
      const mine = await newRoom("ig", 1, "Rigved B"); // as host
      const guestRoom = await newRoom("warm", 0);
      await addGuest(guestRoom, "rigved123"); // as a guest, any case
      const other = await newRoom("ig", 1, "Abhi"); // "ab" is too short to count, so this room stays live
      for (const r of [mine, guestRoom, other]) {
        await rooms.startRound(sql, r.invite, r.host.cred);
        for (const b of people(r)) await vote(b, r.invite, () => "want");
        await confirmTop(r, 1);
      }
      await closeAll();
      expect((await loadDashboard(sql, { range: "all", includeInternal: false })).confirmed).toBe(1);
      expect((await loadDashboard(sql, { range: "all", includeInternal: true })).confirmed).toBe(3);
      await cleanup(sql, Date.now() + RETENTION_AFTER_EXPIRY_MS + 60_000);
      expect(JSON.stringify(await sql`SELECT * FROM app.daily_metrics`).toLowerCase()).not.toContain(
        "rigved",
      );
      expect((await loadDashboard(sql, { range: "all", includeInternal: false })).confirmed).toBe(1);
    } finally {
      delete process.env.FLICKSY_EXCLUDE_NAMES;
    }
  });

  it("opportunistic cleanup runs at most once per ten minutes", async () => {
    const now = Date.now();
    expect(await maybeCleanup(sql, now)).not.toBeNull();
    expect(await maybeCleanup(sql, now + 60_000)).toBeNull();
    expect(await maybeCleanup(sql, now + 11 * 60_000)).not.toBeNull();
  });

  it("the prior-use question is off by default and replaces nothing else", async () => {
    const r = await newRoom("ig", 1);
    await rooms.startRound(sql, r.invite, r.host.cred);
    for (const b of people(r)) await vote(b, r.invite, () => "want");
    await confirmTop(r, 1);
    expect((await snap(r.host, r.invite)).decision!.priorUse).toBeNull();
    await expect(rooms.recordPriorUse(sql, r.invite, r.host.cred, { answer: "first" })).rejects.toMatchObject(
      { status: 404 },
    );
    process.env.FLICKSY_PRIOR_USE_SURVEY = "on";
    try {
      expect((await snap(r.host, r.invite)).decision!.priorUse).toBe("unanswered");
      expect((await snap(r.guests[0], r.invite)).decision!.priorUse).toBeNull();
      await expect(
        rooms.recordPriorUse(sql, r.invite, r.guests[0].cred, { answer: "first" }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(rooms.recordPriorUse(sql, r.invite, r.host.cred, { answer: "lol" })).rejects.toMatchObject(
        { status: 400 },
      );
      await rooms.recordPriorUse(sql, r.invite, r.host.cred, { answer: "first" });
      await rooms.recordFollowup(sql, r.invite, r.host.cred, { answer: "yes" });
      await closeAll();
      const d = await loadDashboard(sql, { range: "all", includeInternal: false });
      expect(d.priorUse).toEqual([{ key: "first", label: "First time", n: 1 }]);
      expect(d.priorUseCoverage).toEqual({ n: 1, d: 1 });
      expect(d.playback.yes).toBe(1);
      expect(d.confirmed).toBe(1);
    } finally {
      delete process.env.FLICKSY_PRIOR_USE_SURVEY;
    }
  });
});

describe("time windows", () => {
  const now = Date.parse("2026-12-17T06:00:00Z"); // Thursday 11:30 in India
  it("defaults to the last seven complete local days, with an equal prior period", () => {
    const w = resolveWindow("7d", now, COVERAGE);
    expect(w).toMatchObject({
      from: "2026-12-10",
      to: "2026-12-16",
      partial: false,
      prior: { from: "2026-12-03", to: "2026-12-09" },
    });
  });
  it("the last complete week runs Monday to Sunday", () => {
    expect(resolveWindow("week", now, COVERAGE)).toMatchObject({
      from: "2026-12-07",
      to: "2026-12-13",
      prior: { from: "2026-11-30", to: "2026-12-06" },
    });
  });
  it("today and since-tracking are partial and never compared", () => {
    expect(resolveWindow("today", now, COVERAGE)).toMatchObject({
      from: "2026-12-17",
      to: "2026-12-17",
      partial: true,
      prior: null,
    });
    expect(resolveWindow("all", now, COVERAGE)).toMatchObject({ from: "2026-01-01", prior: null });
  });
  it("uses India time for the day boundary", () => {
    expect(istDay(Date.parse("2026-12-16T18:29:59Z"))).toBe("2026-12-16");
    expect(istDay(Date.parse("2026-12-16T18:30:00Z"))).toBe("2026-12-17");
  });
});

describe("owner access", () => {
  const KEY = "correct horse battery staple flicksy";
  afterEach(() => {
    delete process.env.FLICKSY_ADMIN_KEY;
  });
  it("is closed when no key is configured, or the key is too short", () => {
    expect(checkPassphrase("")).toBe(false);
    expect(isOwnerSession("123.abc")).toBe(false);
    process.env.FLICKSY_ADMIN_KEY = "short";
    expect(checkPassphrase("short")).toBe(false);
  });
  it("accepts the passphrase and a signed, unexpired session only", () => {
    process.env.FLICKSY_ADMIN_KEY = KEY;
    expect(checkPassphrase(KEY)).toBe(true);
    expect(checkPassphrase(KEY + "x")).toBe(false);
    const s = newSession(1_000);
    expect(isOwnerSession(s.value, 2_000)).toBe(true);
    expect(isOwnerSession(s.value, 1_000 + 31 * 86_400_000)).toBe(false); // expired
    const [exp, mac] = s.value.split(".");
    expect(isOwnerSession(`${Number(exp) + 86_400_000}.${mac}`, 2_000)).toBe(false); // extended by hand
    process.env.FLICKSY_ADMIN_KEY = KEY + " rotated";
    expect(isOwnerSession(s.value, 2_000)).toBe(false); // changing the key signs everyone out
  });
});

describe("demo view", () => {
  it("is fictional, labelled, deterministic and internally consistent", () => {
    const now = Date.parse("2026-12-19T06:00:00Z");
    const a = demoDashboard("7d", false, now);
    const b = demoDashboard("7d", false, now);
    expect(a).toEqual(b);
    expect(a.demo).toBe(true);
    const f = a.funnel.map((s) => s.count);
    for (let i = 1; i < f.length; i++) expect(f[i]).toBeLessThanOrEqual(f[i - 1]);
    expect(a.confirmed).toBe(f[5]);
    expect(a.playback.yes + a.playback.no + a.playback.unknown).toBe(a.confirmed);
    expect(a.sources.reduce((x, s) => x + s.created, 0)).toBe(f[0]);
  });
});
