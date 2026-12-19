import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connect } from "@/server/db";
import * as rooms from "@/server/rooms";
import { cleanup, RETENTION_AFTER_EXPIRY_MS } from "@/server/maintenance";
import { buildReport } from "@/server/report";
import { rateLimit, LIMITS } from "@/server/ratelimit";
import type { Choice } from "@/lib/types";

const sql = connect(process.env.DATABASE_URL!);
afterAll(() => sql.end());

class Browser {
  jar = new Map<string, string>();
  cred: rooms.CredentialReader = (id) => this.jar.get(id);
  joinKey = crypto.randomUUID();
}
async function newRoom(label = "Host") {
  const host = new Browser();
  const r = await rooms.createRoom(sql, { label, joinKey: host.joinKey });
  host.jar.set(r.roomId, r.credential);
  return { host, invite: r.invite, roomId: r.roomId };
}
async function join(b: Browser, invite: string, label = "") {
  const r = await rooms.joinRoom(sql, invite, b.cred, { label, joinKey: b.joinKey });
  if (r.credential) b.jar.set(r.roomId, r.credential);
}
const snap = (b: Browser, invite: string) => rooms.getSnapshot(sql, invite, b.cred, "http://test");
async function voteAll(b: Browser, invite: string, pick: (i: number) => Choice) {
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
    if (i === 0) await rooms.react(sql, invite, b.cred, input); // duplicate delivery
  }
  await rooms.submitBallot(sql, invite, b.cred, { round: s.round!.number });
  await rooms.submitBallot(sql, invite, b.cred, { round: s.round!.number }); // retried submit
}
const window = { traffic: ["demo"], from: 0, to: Date.now() + 3_600_000 };

beforeEach(async () => {
  await sql`TRUNCATE app.rooms CASCADE`;
  await sql`TRUNCATE app.events, app.rate_limits`;
});

describe("measurement report against a known sequence", () => {
  it("counts a retry, a returning user and an abandoned room correctly, once each", async () => {
    // Room A: three people. Round 1 all veto (no match), retry, round 2 everyone Fine, confirmed, played.
    const a = await newRoom("A-host");
    const g1 = new Browser();
    const g2 = new Browser();
    await join(g1, a.invite, "G1");
    await join(g2, a.invite, "G2");
    // Returning user: g1 reloads on another tab with the same join key and joins again.
    g1.jar.clear();
    await join(g1, a.invite, "G1");
    await rooms.startRound(sql, a.invite, a.host.cred);
    await rooms.startRound(sql, a.invite, a.host.cred); // duplicate tap
    for (const b of [a.host, g1, g2]) await voteAll(b, a.invite, () => "no");
    expect((await snap(a.host, a.invite)).phase).toBe("recovery");
    await rooms.startRound(sql, a.invite, a.host.cred);
    for (const b of [a.host, g1, g2]) await voteAll(b, a.invite, () => "fine");
    const s = await snap(a.host, a.invite);
    await rooms.confirmMovie(sql, a.invite, a.host.cred, { round: 2, movieId: s.result!.ranked[0].movieId });
    await rooms.recordFollowup(sql, a.invite, a.host.cred, { answer: "later" });
    await rooms.recordFollowup(sql, a.invite, a.host.cred, { answer: "yes" });

    // Room B: two people start voting and never finish (abandoned).
    const b = await newRoom("B-host");
    const gb = new Browser();
    await join(gb, b.invite, "GB");
    await rooms.startRound(sql, b.invite, b.host.cred);
    await voteAll(b.host, b.invite, () => "want");

    // Room C: created, nobody joins.
    await newRoom("C-host");

    // Everything expires; cleanup runs twice (idempotent).
    const later = Date.now() + 3 * 3_600_000;
    await cleanup(sql, later);
    await cleanup(sql, later);

    const r = await buildReport(sql, window);
    expect(r.roomsCreated).toBe(3);
    expect(r.roomsStartedVoting).toMatchObject({ n: 2, of: 3 });
    expect(r.roomsDecided).toMatchObject({ n: 1, of: 2 });
    expect(r.decidedInUnder3Min).toMatchObject({ n: 1, of: 1 });
    expect(r.decidedInFirstRound).toMatchObject({ n: 0, of: 1 });
    expect(r.roundsStarted).toBe(3);
    expect(r.retries).toBe(1);
    expect(r.noMatchRounds).toMatchObject({ n: 1, of: 2 });
    expect(r.everyoneOpenDecisions).toMatchObject({ n: 1, of: 1 });
    expect(r.guestsJoined).toBe(3); // g1 counted once despite rejoining
    expect(r.medianGroupSize).toBe(3);
    expect(r.playbackYes).toMatchObject({ n: 1, of: 1 });
    expect(r.roomsAbandoned).toMatchObject({ n: 2, of: 3 });
    // A: 3 people (each counted once despite two rounds and retries). B: host only.
    expect(r.activatedPeople).toBe(4);
    // Sprint measures (Flicksy-Next.md §6). A: confirmed in round 2, well within 180 s; B voted, never decided.
    expect(r.confirmedWithin180s).toMatchObject({ n: 1, of: 2 });
    expect(r.medianSecondsToFirstGuest).not.toBeNull();
    // Only A's round 1 completed as a first round: three people, every card vetoed, nothing Seen.
    expect(r.firstRounds.all.rounds).toBe(1);
    expect(r.firstRounds["3-4"].rounds).toBe(1);
    expect(r.firstRounds["2"].rounds).toBe(0);
    expect(r.firstRounds.all.seenAffected.n).toBe(0);
    expect(r.firstRounds.all.seenAffected.of).toBeGreaterThan(0);
    expect(r.firstRounds.all.enthusiastic).toMatchObject({ n: 0, of: 1 });
    expect(r.firstRounds.all.noMatch).toMatchObject({ n: 1, of: 1 });
    expect(r.firstRounds.all.recoverableWithoutSeen).toMatchObject({ n: 0, of: 1 });
    expect(Object.values(r.deckPolicies).reduce((x, y) => x + y, 0)).toBe(3);
    expect(r.rescueRounds).toMatchObject({ n: 0, of: 1 });
    expect(r.playback).toMatchObject({ yes: 1, no: 0, later: 0, unknown: 0 });

    // Other traffic classes are separate.
    expect((await buildReport(sql, { ...window, traffic: ["pilot"] })).roomsCreated).toBe(0);
  });

  it("reports Seen-affected rounds, the rescue round and a playback No with its reason", async () => {
    // Two people. Round 1: everyone has seen everything. Rescue round: both want everything.
    const a = await newRoom("S-host");
    const g = new Browser();
    await join(g, a.invite, "SG");
    await rooms.startRound(sql, a.invite, a.host.cred);
    for (const b of [a.host, g]) await voteAll(b, a.invite, () => "seen");
    const rec = await snap(a.host, a.invite);
    expect(rec.recovery?.rescueAvailable).toBe(true);
    await rooms.startRound(sql, a.invite, a.host.cred, { rescue: true });
    for (const b of [a.host, g]) await voteAll(b, a.invite, () => "want");
    const s = await snap(a.host, a.invite);
    await rooms.confirmMovie(sql, a.invite, a.host.cred, { round: 2, movieId: s.result!.ranked[0].movieId });
    await rooms.recordFollowup(sql, a.invite, a.host.cred, { answer: "no", reason: "unavailable" });

    const r = await buildReport(sql, window);
    const f = r.firstRounds["2"];
    expect(f.rounds).toBe(1);
    expect(f.seenAffected.n).toBe(f.seenAffected.of); // every dealt card blocked only by Seen
    expect(f.noMatch).toMatchObject({ n: 1, of: 1 });
    expect(f.recoverableWithoutSeen).toMatchObject({ n: 1, of: 1 });
    expect(r.firstRounds["5-6"].rounds).toBe(0);
    expect(r.rescueRounds).toMatchObject({ n: 1, of: 1 });
    expect(r.rescueRoundsDecided).toMatchObject({ n: 1, of: 1 });
    expect(r.playback).toMatchObject({ yes: 0, no: 1, unknown: 0, noReasons: { unavailable: 1 } });
  });

  it("events never hold names, invite tokens, credentials or votes", async () => {
    const a = await newRoom("Secret Name");
    const g = new Browser();
    await join(g, a.invite, "Other Name");
    await rooms.startRound(sql, a.invite, a.host.cred);
    await voteAll(a.host, a.invite, () => "want");
    const dump = JSON.stringify(await sql`SELECT * FROM app.events`);
    expect(dump).not.toContain("Secret Name");
    expect(dump).not.toContain("Other Name");
    expect(dump).not.toContain(a.invite);
    expect(dump).not.toContain(a.roomId);
    expect(dump).not.toContain(a.host.jar.get(a.roomId)!);
    expect(dump).not.toMatch(/"(want|fine|no|seen)"/);
  });
});

describe("cleanup", () => {
  it("deletes room data 24 h after expiry and keeps pseudonymous events", async () => {
    const fresh = await newRoom("Keep");
    const old = await newRoom("Old");
    const g = new Browser();
    await join(g, old.invite, "G");
    await rooms.startRound(sql, old.invite, old.host.cred);
    await voteAll(old.host, old.invite, () => "fine");
    const [{ expires_at }] = await sql`SELECT expires_at FROM app.rooms WHERE id = ${old.roomId}`;
    // Just expired: recorded, but not yet deleted.
    let res = await cleanup(sql, Number(expires_at) + 1000);
    expect(res.roomsDeleted).toBe(0);
    // Make only the old room old enough.
    await sql`UPDATE app.rooms SET expires_at = expires_at - ${RETENTION_AFTER_EXPIRY_MS + 4 * 3_600_000} WHERE id = ${old.roomId}`;
    res = await cleanup(sql, Date.now());
    expect(res.roomsDeleted).toBe(1);
    for (const t of ["members", "rounds", "ballots", "reactions", "decisions"]) {
      const [{ n }] = await sql.unsafe(
        `SELECT count(*)::int AS n FROM app.${t} WHERE ${t === "ballots" || t === "reactions" ? "round_id IN (SELECT id FROM app.rounds WHERE room_id = $1)" : "room_id = $1"}`,
        [old.roomId],
      );
      expect(n).toBe(0);
    }
    expect((await sql`SELECT 1 FROM app.rooms WHERE id = ${fresh.roomId}`).length).toBe(1);
    const types = (await sql`SELECT type FROM app.events`).map((r) => r.type);
    expect(types).toContain("ballot_submitted");
    // An expired invite now explains itself.
    await expect(rooms.getSnapshot(sql, old.invite, old.host.cred, "http://t")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("rate limits", () => {
  it("lets a busy hostel through but stops a flood, per bucket and address", async () => {
    const now = Date.now();
    for (let i = 0; i < LIMITS.create.max; i++) await rateLimit(sql, "create", "1.2.3.4", now);
    await expect(rateLimit(sql, "create", "1.2.3.4", now)).rejects.toMatchObject({ status: 429 });
    await rateLimit(sql, "create", "5.6.7.8", now);
    await rateLimit(sql, "join", "1.2.3.4", now);
    await rateLimit(sql, "create", "1.2.3.4", now + LIMITS.create.windowMs);
    const dump = JSON.stringify(await sql`SELECT * FROM app.rate_limits`);
    expect(dump).not.toContain("1.2.3.4");
  });
});
