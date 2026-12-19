import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connect } from "@/server/db";
import * as rooms from "@/server/rooms";
import type { Choice, RoomSnapshot } from "@/lib/types";

const URL = process.env.DATABASE_URL!;
let sql = connect(URL);
afterAll(() => sql.end());

/** A simulated browser: holds its own cookies, like a separate browser context. */
class Browser {
  jar = new Map<string, string>();
  cred: rooms.CredentialReader = (roomId) => this.jar.get(roomId);
  joinKey = crypto.randomUUID();
}

async function newRoom(label = "Host") {
  const host = new Browser();
  const { invite, roomId, credential } = await rooms.createRoom(sql, { label, joinKey: host.joinKey });
  host.jar.set(roomId, credential);
  return { host, invite, roomId };
}

async function join(b: Browser, invite: string, label = "") {
  const r = await rooms.joinRoom(sql, invite, b.cred, { label, joinKey: b.joinKey });
  if (r.credential) b.jar.set(r.roomId, r.credential);
  return r;
}

const snap = (b: Browser, invite: string) => rooms.getSnapshot(sql, invite, b.cred, "http://test");

async function voteAll(b: Browser, invite: string, pick: (movieId: string, i: number) => Choice) {
  const s = await snap(b, invite);
  let seq = 1;
  for (const [i, m] of s.round!.movies.entries()) {
    await rooms.react(sql, invite, b.cred, {
      round: s.round!.number,
      movieId: m.id,
      choice: pick(m.id, i),
      seq: seq++,
      actionId: crypto.randomUUID(),
    });
  }
  await rooms.submitBallot(sql, invite, b.cred, { round: s.round!.number });
}

const expectRoomError = async (p: Promise<unknown>, status: number, code?: string) => {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(rooms.RoomError);
  expect(e.status).toBe(status);
  if (code) expect(e.code).toBe(code);
};

beforeEach(async () => {
  await sql`TRUNCATE app.rooms CASCADE`;
});

describe("full decision on two devices", () => {
  it("host and guest reach the same confirmed film, and it survives refresh and restart", async () => {
    const { host, invite } = await newRoom("Rigved");
    const guest = new Browser();
    await join(guest, invite, "Aman");
    await rooms.startRound(sql, invite, host.cred);

    // Host wants the 3rd film; guest is fine with everything except vetoing the 1st.
    await voteAll(host, invite, (_, i) => (i === 2 ? "want" : "fine"));
    expect((await snap(host, invite)).phase).toBe("voting");
    await voteAll(guest, invite, (_, i) => (i === 0 ? "no" : "fine"));

    const hs = await snap(host, invite);
    const gs = await snap(guest, invite);
    expect(hs.phase).toBe("reveal");
    expect(hs.result!.ranked[0].movieId).toBe(hs.round!.movies[2].id);
    expect(gs.result).toEqual(hs.result);

    await expectRoomError(
      rooms.confirmMovie(sql, invite, guest.cred, { round: 1, movieId: hs.result!.ranked[0].movieId }),
      403,
      "not_host",
    );
    await rooms.confirmMovie(sql, invite, host.cred, { round: 1, movieId: hs.result!.ranked[0].movieId });

    const after = await snap(guest, invite);
    expect(after.phase).toBe("decided");
    expect(after.decision!.movie.id).toBe(hs.round!.movies[2].id);

    // Simulated process restart: drop every connection and reconnect.
    await sql.end();
    sql = connect(URL);
    const reloaded = await snap(guest, invite);
    expect(reloaded.decision!.movie.id).toBe(after.decision!.movie.id);
    expect(reloaded.phase).toBe("decided");
  });
});

describe("joining", () => {
  it("refreshing or retrying a join never creates a second member", async () => {
    const { invite } = await newRoom();
    const g = new Browser();
    await join(g, invite, "A");
    await join(g, invite, "A"); // same cookie
    const lostCookie = new Browser();
    lostCookie.joinKey = g.joinKey; // response lost, retried with the same join key
    await join(lostCookie, invite, "A");
    const s = await snap(g, invite);
    expect(s.members).toHaveLength(2);
  });

  it("two people racing for seat six: exactly one gets in", async () => {
    const { invite } = await newRoom();
    for (let i = 0; i < 4; i++) await join(new Browser(), invite);
    const results = await Promise.allSettled([join(new Browser(), invite), join(new Browser(), invite)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason.code).toBe("full");
    const [{ count }] = await sql`SELECT count(*)::int AS count FROM app.members WHERE status = 'active'`;
    expect(count).toBe(6);
  });

  it("late arrivals cannot join after voting starts, existing members can resume", async () => {
    const { host, invite } = await newRoom();
    const g = new Browser();
    await join(g, invite);
    await rooms.startRound(sql, invite, host.cred);
    await expectRoomError(join(new Browser(), invite), 409, "started");
    const outsider = await snap(new Browser(), invite);
    expect(outsider.joinBlocked).toBe("started");
    expect(outsider.round).toBeNull();
    await join(g, invite); // resumes
    expect((await snap(g, invite)).round).not.toBeNull();
  });

  it("a forwarded link never grants host powers", async () => {
    const { invite } = await newRoom();
    const g = new Browser();
    await join(g, invite);
    await expectRoomError(rooms.startRound(sql, invite, g.cred), 403, "not_host");
    await expectRoomError(
      rooms.updateSettings(sql, invite, g.cred, {
        languages: ["hi"],
        maxRuntime: null,
        mood: null,
        services: [],
      }),
      403,
      "not_host",
    );
    await expectRoomError(rooms.startRound(sql, invite, new Browser().cred), 403, "not_member");
  });

  it("rejects bad nicknames and unknown rooms", async () => {
    const { invite } = await newRoom();
    await expectRoomError(join(new Browser(), invite, "www.spam.com"), 400, "bad_label");
    await expectRoomError(join(new Browser(), "doesnotexist123"), 404);
  });
});

describe("voting integrity", () => {
  async function started() {
    const r = await newRoom();
    const g = new Browser();
    await join(g, r.invite);
    await rooms.startRound(sql, r.invite, r.host.cred);
    const s = await snap(g, r.invite);
    return { ...r, g, round: s.round!, movie: s.round!.movies[0].id };
  }

  it("duplicate and out-of-order deliveries keep the newest choice", async () => {
    const { invite, g, movie } = await started();
    const send = (choice: Choice | null, seq: number, actionId = crypto.randomUUID()) =>
      rooms.react(sql, invite, g.cred, { round: 1, movieId: movie, choice, seq, actionId });
    await send("want", 10, "a1");
    await send("want", 10, "a1"); // duplicate delivery
    await send("no", 5); // older tap arriving late
    expect((await snap(g, invite)).round!.myChoices[movie]).toBe("want");
    expect(await send("no", 6)).toMatchObject({ choice: "want", seq: 10 });
    await send(null, 11); // undo
    expect((await snap(g, invite)).round!.myChoices[movie]).toBeUndefined();
    const [{ count }] = await sql`SELECT count(*)::int AS count FROM app.reactions`;
    expect(count).toBe(1);
  });

  it("an old round's delayed vote cannot touch the new round", async () => {
    const { host, invite, g } = await started();
    await voteAll(host, invite, () => "no");
    await voteAll(g, invite, () => "no");
    expect((await snap(host, invite)).phase).toBe("recovery");
    await rooms.startRound(sql, invite, host.cred);
    const s2 = await snap(g, invite);
    expect(s2.round!.number).toBe(2);
    await expectRoomError(
      rooms.react(sql, invite, g.cred, {
        round: 1,
        movieId: s2.round!.movies[0].id,
        choice: "want",
        seq: 99,
        actionId: "late",
      }),
      409,
      "stale_round",
    );
  });

  it("cannot submit an incomplete ballot, and cannot change votes after submitting", async () => {
    const { invite, g, round, movie } = await started();
    await rooms.react(sql, invite, g.cred, {
      round: 1,
      movieId: movie,
      choice: "fine",
      seq: 1,
      actionId: "x",
    });
    await expectRoomError(rooms.submitBallot(sql, invite, g.cred, { round: 1 }), 409, "incomplete");
    await voteAll(g, invite, () => "fine");
    await rooms.submitBallot(sql, invite, g.cred, { round: round.number }); // duplicate submit is harmless
    await expectRoomError(
      rooms.react(sql, invite, g.cred, { round: 1, movieId: movie, choice: "no", seq: 999, actionId: "y" }),
      409,
      "submitted",
    );
  });

  it("guests never see anyone else's votes or credentials", async () => {
    const { host, invite, g } = await started();
    await voteAll(host, invite, (_, i) => (i % 2 ? "want" : "no"));
    const s: RoomSnapshot = await snap(g, invite);
    const text = JSON.stringify(s);
    expect(s.round!.myChoices).toEqual({});
    expect(text).not.toMatch(/credential|digest|join_key/i);
    const hostRow = await sql`SELECT credential_digest FROM app.members WHERE label = 'Host'`;
    expect(text).not.toContain(hostRow[0].credential_digest);
    expect(s.members.find((m) => m.isHost)!.progress).toBe("done");
  });
});

describe("decisions and recovery", () => {
  async function revealed() {
    const r = await newRoom();
    const g = new Browser();
    await join(g, r.invite);
    await rooms.startRound(sql, r.invite, r.host.cred);
    await voteAll(r.host, r.invite, () => "fine");
    await voteAll(g, r.invite, () => "fine");
    const s = await snap(r.host, r.invite);
    return { ...r, g, s };
  }

  it("all-Fine results are flagged as open, not enthusiastic", async () => {
    const { s } = await revealed();
    expect(s.result!.ranked).toHaveLength(3);
    expect(s.result!.ranked.every((t) => t.everyoneOpen)).toBe(true);
  });

  it("two host tabs cannot confirm different films", async () => {
    const { host, invite, s } = await revealed();
    const [a, b] = s.result!.ranked;
    const results = await Promise.allSettled([
      rooms.confirmMovie(sql, invite, host.cred, { round: 1, movieId: a.movieId }),
      rooms.confirmMovie(sql, invite, host.cred, { round: 1, movieId: b.movieId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [{ count }] = await sql`SELECT count(*)::int AS count FROM app.decisions`;
    expect(count).toBe(1);
    // After deciding, further edits are rejected.
    await expectRoomError(rooms.rejectResults(sql, invite, host.cred), 409);
  });

  it("cannot confirm a film that wasn't eligible", async () => {
    const { host, invite, s } = await revealed();
    const ineligible = s.round!.movies.find((m) => !s.result!.ranked.some((r) => r.movieId === m.id))!;
    await expectRoomError(
      rooms.confirmMovie(sql, invite, host.cred, { round: 1, movieId: ineligible.id }),
      400,
    );
  });

  it("None of these leads to a fresh deck without any previously shown film, then asks for new filters", async () => {
    const { host, invite, g, s } = await revealed();
    await rooms.rejectResults(sql, invite, host.cred);
    const rec = await snap(g, invite);
    expect(rec.phase).toBe("recovery");
    expect(rec.recovery!.reason).toBe("host_rejected");
    await rooms.startRound(sql, invite, host.cred);
    const s2 = await snap(g, invite);
    const first = new Set(s.round!.movies.map((m) => m.id));
    expect(s2.round!.movies.some((m) => first.has(m.id))).toBe(false);
    await voteAll(host, invite, () => "no");
    await voteAll(g, invite, () => "seen");
    const r2 = await snap(host, invite);
    expect(r2.recovery).toMatchObject({ reason: "no_match", freshDeckAvailable: false, vetoedCount: 10 });
    await expectRoomError(rooms.startRound(sql, invite, host.cred), 409, "change_filters");
  });
});

describe("expiry", () => {
  it("closes writes and shows the closed state even before cleanup runs", async () => {
    const { host, invite, roomId } = await newRoom();
    const g = new Browser();
    await sql`UPDATE app.rooms SET expires_at = 0 WHERE id = ${roomId}`;
    expect((await snap(host, invite)).phase).toBe("expired");
    await expectRoomError(join(g, invite), 410, "expired");
    await expectRoomError(rooms.startRound(sql, invite, host.cred), 410, "expired");
  });
});

describe("absence and follow-up (Milestone 2)", () => {
  async function threeVoting() {
    const r = await newRoom();
    const a = new Browser();
    const b = new Browser();
    await join(a, r.invite, "A");
    await join(b, r.invite, "B");
    await rooms.startRound(sql, r.invite, r.host.cred);
    const s = await snap(b, r.invite);
    return { ...r, a, b, bId: s.me!.id, aId: (await snap(a, r.invite)).me!.id };
  }
  const goQuiet = (memberId: string) =>
    sql`UPDATE app.members SET last_active_at = last_active_at - 60000 WHERE id = ${memberId}`;

  it("host can continue without a quiet guest; their ballot is discarded and results follow", async () => {
    const { host, invite, a, b, bId } = await threeVoting();
    // B votes on a few cards, then disappears.
    const s = await snap(b, invite);
    await rooms.react(sql, invite, b.cred, {
      round: 1,
      movieId: s.round!.movies[0].id,
      choice: "no",
      seq: 1,
      actionId: "b1",
    });
    await expectRoomError(
      rooms.excludeMember(sql, invite, host.cred, { memberId: bId, round: 1 }),
      409,
      "still_active",
    );
    await goQuiet(bId);
    expect((await snap(host, invite)).members.find((m) => m.id === bId)!.possiblyDisconnected).toBe(true);
    await expectRoomError(
      rooms.excludeMember(sql, invite, a.cred, { memberId: bId, round: 1 }),
      403,
      "not_host",
    );
    await voteAll(host, invite, () => "fine");
    await voteAll(a, invite, () => "fine");
    expect((await snap(host, invite)).phase).toBe("voting");
    await rooms.excludeMember(sql, invite, host.cred, { memberId: bId, round: 1 });
    const after = await snap(host, invite);
    expect(after.phase).toBe("reveal");
    // B's veto on the first film was discarded, so it can win.
    expect(after.result!.ranked[0].movieId).toBe(s.round!.movies[0].id);
    expect(after.round!.rosterSize).toBe(2);
    const [{ count }] =
      await sql`SELECT count(*)::int AS count FROM app.reactions r JOIN app.members m ON m.id = r.member_id WHERE m.label = 'B'`;
    expect(count).toBe(0);
    // B comes back and is told what happened.
    const back = await snap(b, invite);
    expect(back.removedNotice).toBe(true);
    expect(back.round).toBeNull();
    await expectRoomError(
      rooms.react(sql, invite, b.cred, {
        round: 1,
        movieId: s.round!.movies[1].id,
        choice: "want",
        seq: 9,
        actionId: "b9",
      }),
      403,
      "removed",
    );
  });

  it("never drops below two people", async () => {
    const r = await newRoom();
    const g = new Browser();
    await join(g, r.invite);
    await rooms.startRound(sql, r.invite, r.host.cred);
    const gid = (await snap(g, r.invite)).me!.id;
    await goQuiet(gid);
    await expectRoomError(
      rooms.excludeMember(sql, r.invite, r.host.cred, { memberId: gid, round: 1 }),
      409,
      "too_few",
    );
  });

  it("guests can start a fresh room only once the host is gone 90 s; everyone is pointed to it", async () => {
    const { host, invite, a, b } = await threeVoting();
    await rooms
      .updateSettings(sql, invite, host.cred, { languages: [], maxRuntime: null, mood: null, services: [] })
      .catch(() => {});
    await expectRoomError(rooms.freshRoom(sql, invite, a.cred, {}), 409, "wrong_phase");
    const hostId = (await snap(host, invite)).me!.id;
    await sql`UPDATE app.members SET last_active_at = last_active_at - 100000 WHERE id = ${hostId}`;
    expect((await snap(a, invite)).hostAway).toBe(true);
    const f = await rooms.freshRoom(sql, invite, a.cred, { joinKey: a.joinKey });
    expect(f.credential).toBeTruthy();
    a.jar.set(f.roomId, f.credential!);
    const fresh = await snap(a, f.invite);
    expect(fresh.me!.isHost).toBe(true);
    expect(fresh.phase).toBe("lobby");
    // Second guest gets pointed at the same new room instead of splitting the group.
    const again = await rooms.freshRoom(sql, invite, b.cred, {});
    expect(again.invite).toBe(f.invite);
    expect((await snap(b, invite)).nextInvite).toBe(f.invite);
    // The old host keeps the old room; nobody was promoted there.
    expect((await snap(host, invite)).me!.isHost).toBe(true);
  });

  it("records the host's playback follow-up", async () => {
    const r = await newRoom();
    const g = new Browser();
    await join(g, r.invite);
    await rooms.startRound(sql, r.invite, r.host.cred);
    await voteAll(r.host, r.invite, () => "want");
    await voteAll(g, r.invite, () => "want");
    const s = await snap(r.host, r.invite);
    await expectRoomError(rooms.recordFollowup(sql, r.invite, r.host.cred, { answer: "yes" }), 409);
    await rooms.confirmMovie(sql, r.invite, r.host.cred, { round: 1, movieId: s.result!.ranked[0].movieId });
    await expectRoomError(rooms.recordFollowup(sql, r.invite, g.cred, { answer: "yes" }), 403);
    await expectRoomError(
      rooms.recordFollowup(sql, r.invite, r.host.cred, { answer: "yes", reason: "other" }),
      400,
    );
    await rooms.recordFollowup(sql, r.invite, r.host.cred, { answer: "no", reason: "unavailable" });
    expect((await snap(r.host, r.invite)).decision).toMatchObject({
      followup: "no",
      followupReason: "unavailable",
    });
    // A fresh room after deciding copies settings and lets the group follow.
    const f = await rooms.freshRoom(sql, r.invite, g.cred, {});
    expect((await snap(r.host, r.invite)).nextInvite).toBe(f.invite);
  });
});

describe("Seen rescue round (Flicksy-Next.md §5)", () => {
  it("a round lost to Seen offers five less obvious films, excludes old cards and leaks nothing", async () => {
    const { host, invite, roomId } = await newRoom("Host");
    const guest = new Browser();
    await join(guest, invite, "Guest");
    await rooms.startRound(sql, invite, host.cred);
    const first = (await snap(host, invite)).round!.movies.map((m) => m.id);
    // Host wants everything; guest has seen everything: nobody vetoed, Seen blocked all.
    await voteAll(host, invite, () => "want");
    await voteAll(guest, invite, () => "seen");

    const hs = await snap(host, invite);
    expect(hs.phase).toBe("recovery");
    expect(hs.recovery).toMatchObject({ seenAffected: first.length, rescueAvailable: true });
    const gs = await snap(guest, invite);
    // The guest sees the same aggregate, and nothing names a film as a near miss.
    expect(gs.recovery!.seenAffected).toBe(first.length);
    expect(JSON.stringify(gs)).not.toMatch(/seed|nearMiss/i);

    await expectRoomError(rooms.startRound(sql, invite, guest.cred, { rescue: true }), 403);
    await rooms.startRound(sql, invite, host.cred, { rescue: true });
    const r2 = await snap(host, invite);
    expect(r2.round!.number).toBe(2);
    expect(r2.round!.movies).toHaveLength(5);
    expect(r2.round!.movies.some((m) => first.includes(m.id))).toBe(false);
    const [row] =
      await sql`SELECT deck_policy, rescue FROM app.rounds WHERE room_id = ${roomId} AND number = 2`;
    expect(row).toMatchObject({ deck_policy: "d", rescue: true });
    const [ev] = await sql`SELECT props FROM app.events WHERE type = 'no_match' ORDER BY at DESC LIMIT 1`;
    expect(ev.props).toMatchObject({ seenOnly: first.length, noOnly: 0, seenAffected: first.length });
  });

  it("a round lost to No votes offers a fresh deck, not the rescue", async () => {
    const { host, invite } = await newRoom("Host");
    const guest = new Browser();
    await join(guest, invite, "Guest");
    await rooms.startRound(sql, invite, host.cred);
    await voteAll(host, invite, () => "no");
    await voteAll(guest, invite, () => "fine");
    const hs = await snap(host, invite);
    expect(hs.recovery).toMatchObject({ seenAffected: 0, rescueAvailable: false });
    // A rescue request without a Seen-heavy round quietly deals a normal deck.
    await rooms.startRound(sql, invite, host.cred, { rescue: true });
    expect((await snap(host, invite)).round!.movies).toHaveLength(10);
  });
});

describe("return to room", () => {
  it("finds this browser's open room from its own cookie, and nothing for strangers", async () => {
    const { host, invite, roomId } = await newRoom("Host");
    const cred = host.jar.get(roomId)!;
    expect(await rooms.activeRoomFor(sql, [{ roomId, credential: cred }])).toBe(invite);
    expect(await rooms.activeRoomFor(sql, [{ roomId, credential: "wrong" }])).toBeNull();
    expect(await rooms.activeRoomFor(sql, [])).toBeNull();
    await sql`UPDATE app.rooms SET expires_at = 0 WHERE id = ${roomId}`;
    expect(await rooms.activeRoomFor(sql, [{ roomId, credential: cred }])).toBeNull();
  });
});

describe("deck policy setting (Flicksy-Recs-Today.md, D-022)", () => {
  const withPolicy = async <T>(v: string | undefined, f: () => Promise<T>) => {
    const old = process.env.FLICKSY_DECK;
    if (v === undefined) delete process.env.FLICKSY_DECK;
    else process.env.FLICKSY_DECK = v;
    try {
      return await f();
    } finally {
      if (old === undefined) delete process.env.FLICKSY_DECK;
      else process.env.FLICKSY_DECK = old;
    }
  };

  it("deals with D by default, rolls back to B with one setting, and records what dealt", async () => {
    for (const [env, recorded] of [
      [undefined, "d"],
      ["b", "b"],
      ["e", "d"], // no tags for the demo catalogue: E runs as D and says so
    ] as const) {
      const { host, invite, roomId } = await newRoom("Host");
      await join(new Browser(), invite, "Guest");
      await withPolicy(env, () => rooms.startRound(sql, invite, host.cred));
      const [row] = await sql`SELECT deck_policy FROM app.rounds WHERE room_id = ${roomId}`;
      expect(row.deck_policy).toBe(recorded);
      expect((await snap(host, invite)).round!.movies).toHaveLength(10);
    }
  });

  it("never reshuffles a started round when the setting changes", async () => {
    const { host, invite } = await newRoom("Host");
    const guest = new Browser();
    await join(guest, invite, "Guest");
    await withPolicy("d", () => rooms.startRound(sql, invite, host.cred));
    const before = (await snap(guest, invite)).round!.movies.map((m) => m.id);
    const after = await withPolicy("b", async () =>
      (await snap(guest, invite)).round!.movies.map((m) => m.id),
    );
    expect(after).toEqual(before);
    expect((await snap(host, invite)).round!.movies.map((m) => m.id)).toEqual(before);
  });

  it("saves 'Skip the obvious ones' with the room's filters and freezes it with the round", async () => {
    const { host, invite, roomId } = await newRoom("Host");
    await join(new Browser(), invite, "Guest");
    await rooms.updateSettings(sql, invite, host.cred, { skipObvious: true, mood: "laugh" });
    expect((await snap(host, invite)).settings).toMatchObject({ skipObvious: true, mood: "laugh" });
    await rooms.startRound(sql, invite, host.cred);
    const [row] = await sql`SELECT settings FROM app.rounds WHERE room_id = ${roomId}`;
    expect(row.settings).toMatchObject({ skipObvious: true });
    await expectRoomError(rooms.updateSettings(sql, invite, host.cred, { skipObvious: "yes" }), 400);
  });
});
