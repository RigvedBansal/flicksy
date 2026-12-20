import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { connect } from "@/server/db";
import * as rooms from "@/server/rooms";
import { homeVersions, pickHomeVersion } from "@/server/home";
import { recordSolo } from "@/server/solo";
import { loadDashboard, toCsv } from "@/server/dashboard";
import { POST as measure } from "../../app/api/m/route";

// Homepage versions (DECISIONS.md D-026): one version per page load, each leading with one way to pick,
// counted per version from view to film chosen. Also the pilot's "opened a streaming service" (D-025).

const sql = connect(process.env.DATABASE_URL!);
afterAll(() => sql.end());

const COVERAGE = Date.parse("2026-01-01T00:00:00Z");
beforeEach(async () => {
  await sql`TRUNCATE app.rooms CASCADE`;
  await sql`TRUNCATE app.events, app.rate_limits, app.daily_metrics, app.analytics_meta, app.solo_sessions`;
  await sql`INSERT INTO app.analytics_meta (key, value, updated_at) VALUES ('coverage_start', ${String(COVERAGE)}, ${COVERAGE})`;
});

const homeCounts = async () =>
  Object.fromEntries(
    (
      await sql`SELECT key, metric, sum(value)::int AS v FROM app.daily_metrics WHERE dim = 'home' GROUP BY key, metric`
    ).map((r) => [`${r.key}:${r.metric}`, Number(r.v)]),
  );

const post = (body: unknown) =>
  measure(
    new NextRequest("http://localhost/api/m", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

describe("picking a version", () => {
  it("offers a version for each mode that is on, private votes always", () => {
    expect(homeVersions({ quick: true, battle: true })).toEqual(["quick", "battle", "room"]);
    expect(homeVersions({ quick: false, battle: true })).toEqual(["battle", "room"]);
    expect(homeVersions({ quick: true, battle: false })).toEqual(["quick", "room"]);
    // Only private votes: nothing to compare, the original homepage.
    expect(pickHomeVersion({ quick: false, battle: false })).toBeNull();
  });

  it("picks uniformly at random among them, so a reload can change it", () => {
    const flags = { quick: true, battle: true };
    expect([0, 1, 2].map((i) => pickHomeVersion(flags, undefined, () => i)?.version)).toEqual([
      "quick",
      "battle",
      "room",
    ]);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(pickHomeVersion(flags)!.version);
    expect([...seen].sort()).toEqual(["battle", "quick", "room"]);
    expect(pickHomeVersion({ quick: false, battle: true }, undefined, () => 1)).toEqual({
      version: "room",
      counted: true,
    });
  });

  it("shows a forced ?v= version without counting it, and ignores one that is switched off or junk", () => {
    const flags = { quick: false, battle: true };
    expect(pickHomeVersion(flags, "battle", () => 1)).toEqual({ version: "battle", counted: false });
    expect(pickHomeVersion(flags, "quick", () => 1)).toEqual({ version: "room", counted: true });
    expect(pickHomeVersion(flags, ["battle"], () => 0)).toEqual({ version: "battle", counted: true });
  });
});

describe("counting per version", () => {
  it("counts views and taps for a named version only, and nothing for junk", async () => {
    expect((await post({ type: "home_view", props: { src: "ig", v: "battle" } })).status).toBe(204);
    await post({ type: "home_view", props: { src: "direct" } }); // forced or original homepage
    await post({ type: "home_view", props: { v: "nope" } });
    await post({ type: "home_tap", props: { v: "battle", mode: "quick" } });
    await post({ type: "home_tap", props: { v: "battle", mode: "battle" } });
    await post({ type: "home_tap", props: { v: "room", mode: "elsewhere" } });
    await post({ type: "home_tap", props: { mode: "room" } });
    expect(await homeCounts()).toEqual({ "battle:view": 1, "battle:tap_quick": 1, "battle:tap_battle": 1 });
    // The source counts are unchanged by the version.
    const [src] =
      await sql`SELECT sum(value)::int AS v FROM app.daily_metrics WHERE dim = 'traffic' AND metric = 'home_view'`;
    expect(src.v).toBe(3);
  });

  it("follows a single-screen session from its version to a chosen film, once", async () => {
    const T0 = Date.now();
    const s = crypto.randomUUID();
    const rec = (event: string, extra: Record<string, unknown> = {}) =>
      recordSolo(sql, {
        session: s,
        mode: "quick",
        event: event as "start",
        traffic: "pilot",
        now: T0,
        ...extra,
      });
    await rec("entry", { replay: false, home: "quick" });
    for (const e of ["start", "start", "confirm", "confirm"]) await rec(e);
    // A replay never carries a version, even if one is sent.
    const r = crypto.randomUUID();
    await recordSolo(sql, {
      session: r,
      mode: "quick",
      event: "entry",
      traffic: "pilot",
      now: T0,
      replay: true,
      home: "room",
    });
    await recordSolo(sql, { session: r, mode: "quick", event: "start", traffic: "pilot", now: T0 });
    expect(await homeCounts()).toEqual({ "quick:quick_start": 1, "quick:quick_confirm": 1 });
  });

  it("counts a streaming-service tap once per session, only after a film was chosen", async () => {
    const T0 = Date.now();
    const s = crypto.randomUUID();
    const rec = (event: string) =>
      recordSolo(sql, { session: s, mode: "battle", event: event as "start", traffic: "pilot", now: T0 });
    await rec("entry");
    await rec("start");
    expect(await rec("provider")).toBe(false); // nothing chosen yet
    for (const e of ["first_match", "champion", "confirm"]) await rec(e);
    expect(await rec("provider")).toBe(true);
    expect(await rec("provider")).toBe(false);
    const d = await loadDashboard(sql, { range: "all", includeInternal: false, now: T0 + 1000 });
    expect(d.solo.find((m) => m.key === "battle")!.provider).toEqual({ n: 1, d: 1 });
  });

  it("follows a room from its version to a confirmed film, and shows it on the dashboard", async () => {
    const host = new Map<string, string>();
    const cred: rooms.CredentialReader = (id) => host.get(id);
    const a = await rooms.createRoom(sql, { label: "Host", joinKey: "h", home: "room" });
    host.set(a.roomId, a.credential);
    await rooms.createRoom(sql, { label: "Host", joinKey: "h2", home: "sideways" }); // ignored
    await rooms.createRoom(sql, { label: "Host", joinKey: "h3" });
    const guest = new Map<string, string>();
    const g = await rooms.joinRoom(sql, a.invite, (id) => guest.get(id), { label: "G", joinKey: "g" });
    guest.set(g.roomId, g.credential!);
    await rooms.startRound(sql, a.invite, cred);
    for (const c of [cred, (id: string) => guest.get(id)]) {
      const s = await rooms.getSnapshot(sql, a.invite, c, "http://test");
      for (const [i, m] of s.round!.movies.entries())
        await rooms.react(sql, a.invite, c, {
          round: 1,
          movieId: m.id,
          choice: "want",
          seq: i + 1,
          actionId: crypto.randomUUID(),
        });
      await rooms.submitBallot(sql, a.invite, c, { round: 1 });
    }
    const s = await rooms.getSnapshot(sql, a.invite, cred, "http://test");
    await rooms.confirmMovie(sql, a.invite, cred, { round: 1, movieId: s.result!.ranked[0].movieId });
    const [row] = await sql`SELECT home FROM app.rooms WHERE id = ${a.roomId}`;
    expect(row.home).toBe("room");
    // Unit rooms use the demo catalogue; relabel them as pilot traffic, as in the analytics tests.
    await sql`UPDATE app.rooms SET traffic = 'pilot' WHERE traffic = 'demo'`;
    await post({ type: "home_view", props: { v: "room" } });
    await sql`UPDATE app.daily_metrics SET traffic = 'pilot' WHERE traffic = 'demo'`;
    const d = await loadDashboard(sql, { range: "all", includeInternal: false, now: Date.now() });
    const room = d.home.find((h) => h.key === "room")!;
    expect(room).toMatchObject({ views: 1, started: 1, chose: { n: 1, d: 1 }, choseOfViews: { n: 1, d: 1 } });
    expect(d.home.find((h) => h.key === "quick")).toMatchObject({ views: 0, started: 0 });
    expect(toCsv(d)).toContain("home_version,chose_of_views,room,1,1");
  });
});
