import type postgres from "postgres";
import type { RoundResult, RoomSettings } from "@/lib/types";
import { ref } from "./measure";

/**
 * Founder analytics (Flicksy-Analytics.md, DECISIONS.md D-020).
 *
 * One counting contract. Every number comes from the room's own server state (rooms, members, rounds,
 * ballots, decision), so a second tab, refresh, retry or duplicate request can't create extra successes.
 * While a room exists it is measured "live". When it closes, its outcome is added once to
 * app.daily_metrics (non-identifying daily counts) and the room is marked aggregated, so a live row and
 * its aggregate are never counted together. Rooms are then deleted on the usual 24-hour deadline.
 */

type Db = postgres.Sql | postgres.TransactionSql;

/** Allowlisted homepage tags. Anything else is "direct". */
export const SOURCES = ["ig", "warm", "partner", "next", "direct"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABELS: Record<string, string> = {
  ig: "Instagram",
  warm: "Warm intro",
  partner: "Partner page",
  next: "Next host",
  direct: "Direct / unknown",
  unmeasured: "Before tracking",
};
export const parseSource = (v: unknown): Source =>
  typeof v === "string" && (SOURCES as readonly string[]).includes(v) && v !== "direct"
    ? (v as Source)
    : "direct";

/** Room-level client signals the browser may set (best effort, once per room). */
export const ROOM_SIGNALS = [
  "share_whatsapp",
  "share_copy",
  "share_native",
  "pool_warning",
  "suggestion",
] as const;
export type RoomSignal = (typeof ROOM_SIGNALS)[number];

/** The single switch: FLICKSY_ANALYTICS=off stops every analytics write. The game is unaffected. */
export const analyticsEnabled = () => process.env.FLICKSY_ANALYTICS !== "off";

/** Optional self-reported repeat-use question for hosts (off unless FLICKSY_PRIOR_USE_SURVEY=on). */
/**
 * FLICKSY_EXCLUDE_NAMES=rigved,… : a room where the host or any guest has a nickname containing one of
 * these names (any case) counts as internal, not pilot. Checked against the room's own data when it is
 * counted; the names themselves are never stored in analytics. Names shorter than 3 letters are ignored.
 */
export const excludedNames = () =>
  (process.env.FLICKSY_EXCLUDE_NAMES ?? "")
    .split(",")
    .map((n) => n.trim().toLowerCase())
    .filter((n) => n.length >= 3);
export const matchesExcludedName = (label: unknown, names = excludedNames()) =>
  typeof label === "string" && names.some((n) => label.toLowerCase().includes(n));

export const priorUseSurveyOn = () => process.env.FLICKSY_PRIOR_USE_SURVEY === "on";
export const PRIOR_USE = ["first", "guest", "same_group", "other", "skip"] as const;

const IST_OFFSET = 330 * 60_000;
/** Local (Asia/Kolkata) calendar day of a UTC millisecond timestamp, as YYYY-MM-DD. */
export const istDay = (ms: number) => new Date(ms + IST_OFFSET).toISOString().slice(0, 10);
/** UTC millisecond timestamp of local midnight starting a YYYY-MM-DD day. */
export const istMidnight = (day: string) => Date.parse(`${day}T00:00:00Z`) - IST_OFFSET;

export const FAST_MS = 180_000;
/** Bucket edges in seconds for estimated timing distributions. */
export const TIME_BUCKETS = [15, 30, 60, 120, 180, 300, 600, 1200, 3600] as const;
export const bucketOf = (s: number) => {
  const i = TIME_BUCKETS.findIndex((e) => s < e);
  return i === -1 ? TIME_BUCKETS.length : i;
};
export const sizeBucket = (n: number) => (n <= 2 ? "2" : n <= 4 ? "3-4" : "5-6");

export interface FirstRound {
  size: string;
  lang: "hi" | "en" | "both";
  policy: string;
  completed: boolean;
  /** Seen/No classes are known (rounds dealt before 19 Dec 2026 lack them). */
  classified: boolean;
  dealt: number;
  seenOnly: number;
  noOnly: number;
  both: number;
  allFine: number;
  wantEligible: number;
  noMatch: boolean;
  smallPool: boolean;
}

export interface RoomOutcome {
  day: string;
  traffic: string;
  source: string;
  /** Homepage version the room was started from (D-026), or null. */
  home: string | null;
  /** Expired: nothing about it can change any more. */
  closed: boolean;
  joined: boolean;
  started: boolean;
  qualified: boolean;
  result: boolean;
  confirmed: boolean;
  fast: boolean;
  participations: number;
  retries: number;
  confirmSeconds: number | null;
  firstGuestSeconds: number | null;
  guestToStartSeconds: number | null;
  votingSeconds: number | null;
  resultToConfirmSeconds: number | null;
  playback: "yes" | "no" | "unknown" | null;
  playbackReason: string | null;
  priorUse: string | null;
  firstRound: FirstRound | null;
  failThenConfirmed: boolean;
  /** null when the room predates signal tracking. */
  signals: Partial<Record<RoomSignal, boolean>> | null;
}

interface RoomRow {
  id: string;
  created_at: number;
  expires_at: number;
  traffic: string;
  source: string;
  home: string | null;
  host_member_id: string;
  signals: Record<string, unknown>;
}
const ROOM_COLS = "id, created_at, expires_at, traffic, source, home, host_member_id, signals";

const secs = (ms: number) => Math.max(0, Math.floor(ms / 1000));

/** Outcomes for a set of rooms, with four queries however many rooms there are. */
export async function outcomesFor(db: Db, rooms: RoomRow[], now: number): Promise<RoomOutcome[]> {
  if (!rooms.length) return [];
  const ids = rooms.map((r) => r.id);
  type R = Record<string, unknown>;
  const [members, rounds, ballots, decisions] = (await Promise.all([
    db`SELECT room_id, id, joined_at, label FROM app.members WHERE room_id IN ${db(ids)}`,
    db`SELECT room_id, id, number, roster, excluded, started_at, revealed_at, status, result, deck_policy,
              settings, jsonb_array_length(movie_ids) AS dealt
       FROM app.rounds WHERE room_id IN ${db(ids)} ORDER BY number`,
    db`SELECT b.round_id, b.member_id FROM app.ballots b JOIN app.rounds r ON r.id = b.round_id
       WHERE r.room_id IN ${db(ids)}`,
    db`SELECT room_id, round_id, confirmed_at, followup, followup_reason, prior_use
       FROM app.decisions WHERE room_id IN ${db(ids)}`,
  ])) as unknown as R[][];
  const by = (rows: R[]) => {
    const m = new Map<string, R[]>();
    for (const r of rows) m.set(r.room_id as string, [...(m.get(r.room_id as string) ?? []), r]);
    return m;
  };
  const membersBy = by(members);
  const roundsBy = by(rounds);
  const ballotsByRound = new Map<string, string[]>();
  for (const b of ballots) {
    ballotsByRound.set(b.round_id as string, [
      ...(ballotsByRound.get(b.round_id as string) ?? []),
      b.member_id as string,
    ]);
  }
  const decisionBy = new Map(decisions.map((d) => [d.room_id as string, d]));
  const names = excludedNames();

  return rooms.map((room) => {
    const ms = membersBy.get(room.id) ?? [];
    const rs = roundsBy.get(room.id) ?? [];
    const d = decisionBy.get(room.id);
    const guestJoins = ms.filter((m) => m.id !== room.host_member_id).map((m) => m.joined_at as number);
    const firstGuest = guestJoins.length ? Math.min(...guestJoins) : null;

    // Valid ballots: submitted by someone in the locked roster who wasn't removed from the round.
    const valid = (r: (typeof rs)[number]) => {
      const roster = r.roster as string[];
      const excluded = r.excluded as string[];
      return (ballotsByRound.get(r.id as string) ?? []).filter(
        (m) => roster.includes(m) && !excluded.includes(m),
      );
    };
    const qualifying = rs.filter((r) => valid(r).length >= 2);
    const participants = new Set(qualifying.flatMap(valid));
    const hasResult = (r: (typeof rs)[number]) =>
      (r.status === "revealed" || r.status === "superseded") &&
      ((r.result as RoundResult | null)?.ranked?.length ?? 0) > 0;
    const qualified = qualifying.length > 0;
    const confirmed = !!d && qualified;
    const confirmMs = confirmed ? (d!.confirmed_at as number) - room.created_at : null;

    const r1 = rs.find((r) => r.number === 1);
    let firstRound: FirstRound | null = null;
    if (r1) {
      const res = r1.result as RoundResult | null;
      const langs = ((r1.settings as RoomSettings).languages ?? []) as string[];
      const completed = r1.status !== "voting" && !!res;
      const dealt = Number(r1.dealt);
      firstRound = {
        size: sizeBucket((r1.roster as string[]).length),
        lang:
          langs.length === 1 && langs[0] === "hi"
            ? "hi"
            : langs.length === 1 && langs[0] === "en"
              ? "en"
              : "both",
        policy: String(r1.deck_policy ?? "a"),
        completed,
        classified: completed && !!res?.blocks,
        dealt: res?.deckSize ?? dealt,
        seenOnly: res?.blocks?.seenOnly ?? 0,
        noOnly: res?.blocks?.noOnly ?? 0,
        both: res?.blocks?.both ?? 0,
        allFine: res?.blocks?.allFine ?? 0,
        wantEligible: res?.blocks?.wantEligible ?? 0,
        noMatch: r1.status === "no_match",
        smallPool: dealt < 10,
      };
    }
    const decisionRound = d ? rs.find((r) => r.id === d.round_id) : undefined;
    const followup = (d?.followup as string | null) ?? null;
    const legacy = room.source === "unmeasured";
    const signals: RoomOutcome["signals"] = legacy ? null : {};
    if (signals) for (const k of ROOM_SIGNALS) if (room.signals?.[k] === true) signals[k] = true;

    return {
      day: istDay(room.created_at),
      // The founder's own rooms (by nickname) move from live to internal; other classes are untouched.
      traffic:
        room.traffic === "pilot" && names.length && ms.some((m) => matchesExcludedName(m.label, names))
          ? "internal"
          : room.traffic,
      source: room.source,
      home: room.home ?? null,
      closed: room.expires_at <= now,
      joined: guestJoins.length > 0,
      started: !!r1,
      qualified,
      result: rs.some(hasResult),
      confirmed,
      fast: confirmMs !== null && confirmMs <= FAST_MS,
      participations: participants.size,
      retries: Math.max(0, rs.length - 1),
      confirmSeconds: confirmMs === null ? null : secs(confirmMs),
      firstGuestSeconds: firstGuest === null ? null : secs(firstGuest - room.created_at),
      guestToStartSeconds: firstGuest !== null && r1 ? secs((r1.started_at as number) - firstGuest) : null,
      votingSeconds: r1?.revealed_at ? secs((r1.revealed_at as number) - (r1.started_at as number)) : null,
      resultToConfirmSeconds:
        confirmed && decisionRound?.revealed_at
          ? secs((d!.confirmed_at as number) - (decisionRound.revealed_at as number))
          : null,
      playback: confirmed ? (followup === "yes" || followup === "no" ? followup : "unknown") : null,
      playbackReason:
        confirmed && followup === "no" ? ((d!.followup_reason as string | null) ?? "none") : null,
      priorUse: confirmed ? ((d!.prior_use as string | null) ?? null) : null,
      firstRound,
      failThenConfirmed: !!firstRound?.noMatch && confirmed,
      signals,
    };
  });
}

/** A daily count. `open` marks live rows from rooms that can still change (provisional). */
export interface MetricRow {
  day: string;
  traffic: string;
  dim: string;
  key: string;
  metric: string;
  value: number;
  open?: boolean;
}

const FUNNEL_FLAGS = ["joined", "started", "qualified", "result", "confirmed", "fast"] as const;

function firstRoundRows(fr: FirstRound, confirmedAfterFail: boolean): [string, number][] {
  if (!fr.completed) return [];
  const out: [string, number][] = [
    ["fr_completed", 1],
    ["fr_no_match", fr.noMatch ? 1 : 0],
    ["fr_fail_then_confirmed", confirmedAfterFail ? 1 : 0],
    ["fr_small_pool", fr.smallPool ? 1 : 0],
  ];
  if (fr.classified) {
    out.push(
      ["fr_classified", 1],
      ["fr_dealt", fr.dealt],
      ["fr_seen_only", fr.seenOnly],
      ["fr_no_only", fr.noOnly],
      ["fr_both", fr.both],
      ["fr_all_fine", fr.allFine],
      ["fr_want_eligible", fr.wantEligible],
      ["fr_with_want", fr.wantEligible > 0 ? 1 : 0],
    );
  }
  return out;
}

/** The non-identifying daily counts one room contributes. Used for both live and aggregated rooms. */
export function rowsFor(o: RoomOutcome): MetricRow[] {
  const rows: MetricRow[] = [];
  const add = (dim: string, key: string, metric: string, value: number) => {
    if (value)
      rows.push({ day: o.day, traffic: o.traffic, dim, key, metric, value, open: !o.closed || undefined });
  };
  const flags: [string, number][] = [
    ["created", 1],
    ...FUNNEL_FLAGS.map((f) => [f, o[f] ? 1 : 0] as [string, number]),
  ];
  for (const [m, v] of flags) add("all", "all", m, v);
  add("all", "all", "participations", o.participations);
  add("all", "all", "retried", o.retries > 0 ? 1 : 0);
  add("all", "all", "retries", o.retries);
  if (o.playback) add("all", "all", `playback_${o.playback}`, 1);
  if (o.playbackReason) add("all", "all", `playback_no:${o.playbackReason}`, 1);
  if (o.confirmed && o.priorUse) add("all", "all", `prior_use:${o.priorUse}`, 1);
  if (o.signals) {
    add("all", "all", "signals_measured", 1);
    for (const k of ROOM_SIGNALS) add("all", "all", `sig:${k}`, o.signals[k] ? 1 : 0);
  }

  for (const [m, v] of flags) if (m !== "result") add("source", o.source, m, v);
  // Per homepage version (D-026): rooms started and rooms that confirmed a film.
  if (o.home) {
    add("home", o.home, "room_created", 1);
    add("home", o.home, "room_confirmed", o.confirmed ? 1 : 0);
  }
  if (o.playback === "yes") add("source", o.source, "playback_yes", 1);
  add("source", o.source, "participations", o.participations);

  // Timing: exact seconds for creation → confirmation; buckets (estimates) for the steps.
  if (o.confirmSeconds !== null) add("time", "confirm", `s:${Math.min(o.confirmSeconds, 86_400)}`, 1);
  const steps: [string, number | null][] = [
    ["first_guest", o.firstGuestSeconds],
    ["guest_to_start", o.guestToStartSeconds],
    ["voting", o.votingSeconds],
    ["result_to_confirm", o.resultToConfirmSeconds],
  ];
  for (const [k, s] of steps) if (s !== null) add("time", k, `b:${bucketOf(s)}`, 1);

  if (o.firstRound) {
    const fr = o.firstRound;
    const frRows = firstRoundRows(fr, o.failThenConfirmed);
    for (const [m, v] of frRows) add("all", "all", m, v);
    for (const [dim, key] of [
      ["size", fr.size],
      ["lang", fr.lang],
      ["policy", fr.policy],
      ["pool", fr.smallPool ? "small" : "full"],
    ] as const) {
      add(dim, key, "started", 1);
      add(dim, key, "confirmed", o.confirmed ? 1 : 0);
      for (const [m, v] of frRows) add(dim, key, m, v);
    }
  }
  return rows;
}

async function upsert(db: Db, rows: MetricRow[]) {
  for (const r of rows) {
    await db`
      INSERT INTO app.daily_metrics (day, traffic, dim, key, metric, value)
      VALUES (${r.day}, ${r.traffic}, ${r.dim}, ${r.key}, ${r.metric}, ${r.value})
      ON CONFLICT (day, traffic, dim, key, metric) DO UPDATE SET value = app.daily_metrics.value + EXCLUDED.value`;
  }
}

export async function setMeta(db: Db, key: string, value: string, now: number) {
  await db`INSERT INTO app.analytics_meta (key, value, updated_at) VALUES (${key}, ${value}, ${now})
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`;
}

/**
 * Adds every closed, not-yet-aggregated room to the daily counts, once. Each room is its own small
 * transaction (row lock + marker), so a crash or a second concurrent run can't double-count.
 */
export async function aggregateClosedRooms(sql: postgres.Sql, now: number, limit = 500) {
  if (!analyticsEnabled()) return { aggregated: 0, failed: 0, disabled: true };
  const candidates = await sql`
    SELECT id FROM app.rooms WHERE aggregated_at IS NULL AND expires_at <= ${now} ORDER BY created_at LIMIT ${limit}`;
  let aggregated = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      const done = await sql.begin(async (tx) => {
        const rooms = await tx.unsafe(
          `SELECT ${ROOM_COLS} FROM app.rooms WHERE id = $1 AND aggregated_at IS NULL FOR UPDATE SKIP LOCKED`,
          [c.id as string],
        );
        if (!rooms.length) return false;
        const [o] = await outcomesFor(tx, rooms as unknown as RoomRow[], now);
        await upsert(tx, rowsFor(o));
        await tx`UPDATE app.rooms SET aggregated_at = ${now} WHERE id = ${c.id as string}`;
        // The room's temporary event trail is no longer needed.
        await tx`DELETE FROM app.events WHERE room_ref = ${ref(c.id as string)}`;
        return true;
      });
      if (done) aggregated++;
    } catch {
      failed++;
    }
  }
  try {
    await setMeta(sql, "last_aggregation_at", String(now), now);
    // Kept (with its time) until the next failure, so a later quiet run can't hide it.
    if (failed)
      await setMeta(sql, "last_aggregation_error", `${failed} room(s) could not be aggregated`, now);
  } catch {
    /* bookkeeping must never block cleanup */
  }
  return { aggregated, failed, disabled: false };
}

/** Rooms about to be deleted without having been aggregated are counted as a coverage gap. */
export async function recordGaps(sql: postgres.Sql, rooms: { created_at: number; traffic: string }[]) {
  if (!analyticsEnabled() || !rooms.length) return;
  await upsert(
    sql,
    rooms.map((r) => ({
      day: istDay(r.created_at),
      traffic: r.traffic,
      dim: "quality",
      key: "all",
      metric: "lost_unaggregated",
      value: 1,
    })),
  );
}

/** Best-effort client counters with no identifier at all (home page views, Start taps). */
export async function countTraffic(
  sql: postgres.Sql,
  metric: "home_view" | "start_tap",
  traffic: string,
  source: Source,
  now: number,
) {
  if (!analyticsEnabled()) return;
  await upsert(sql, [{ day: istDay(now), traffic, dim: "traffic", key: source, metric, value: 1 }]);
}

/** Marks a room-level client signal once. Never touches rooms that have closed. */
export async function setRoomSignal(sql: postgres.Sql, invite: string, signal: RoomSignal, now: number) {
  if (!analyticsEnabled()) return;
  await sql`UPDATE app.rooms SET signals = signals || ${sql.json({ [signal]: true })}
            WHERE invite_token = ${invite} AND expires_at > ${now} AND source <> 'unmeasured'`;
}

/** Live outcomes for rooms not yet aggregated, created on or after `fromMs`. */
export async function liveRows(sql: postgres.Sql, fromMs: number, traffic: string[], now: number) {
  const rooms = await sql.unsafe(
    `SELECT ${ROOM_COLS} FROM app.rooms WHERE aggregated_at IS NULL AND created_at >= $1 AND traffic = ANY($2)`,
    [fromMs, traffic],
  );
  const outcomes = await outcomesFor(sql, rooms as unknown as RoomRow[], now);
  return { rows: outcomes.flatMap(rowsFor), open: outcomes.filter((o) => !o.closed).length };
}
