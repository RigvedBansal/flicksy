import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connect } from "@/server/db";
import * as rooms from "@/server/rooms";
import { cleanup, RETENTION_AFTER_EXPIRY_MS } from "@/server/maintenance";
import { rateLimit, LIMITS } from "@/server/ratelimit";
import { ref } from "@/server/measure";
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

beforeEach(async () => {
  await sql`TRUNCATE app.rooms CASCADE`;
  await sql`TRUNCATE app.events, app.rate_limits, app.daily_metrics`;
});

// The room-outcome counts (formerly the event report) are tested in analytics.test.ts.
describe("measurement privacy", () => {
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
  it("deletes room data and its event trail 24 h after expiry, keeping only daily counts", async () => {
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
    // The old room's temporary event trail went with it; its outcome survives as daily counts.
    const [{ n: left }] =
      await sql`SELECT count(*)::int AS n FROM app.events WHERE room_ref = ${ref(old.roomId)}`;
    expect(left).toBe(0);
    const [{ n: counted }] =
      await sql`SELECT count(*)::int AS n FROM app.daily_metrics WHERE metric = 'created'`;
    expect(counted).toBeGreaterThan(0);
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
