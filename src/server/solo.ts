import { createHash } from "node:crypto";
import type postgres from "postgres";
import { SESSION_TTL_MS, type Playback, type PilotMode, type SoloEvent } from "@/lib/pilot";
import { analyticsEnabled, istDay } from "./analytics";
import { parseHomeVersion, type HomeVersion } from "@/lib/home";

/**
 * Measurement for the single-screen pilot (DECISIONS.md D-024). A shared screen is one session of
 * unknown attendance: never a member, a join, a ballot or a room confirmation.
 *
 * Counts go into the existing anonymous daily counts (app.daily_metrics) under dim "mode", key "quick"
 * or "battle", all on the day the session was entered, so a session's numbers always line up. A
 * transition counts once per session. The session row (0005_solo_sessions.sql) remembers which
 * transitions already counted, and in what order they are allowed:
 *
 *   entry (or replay) → start → [battle: first_match → champion | empty] → confirm | fun
 *   confirm → playback (yes / no / later; a corrected answer moves the count)
 *   confirm → provider (a streaming-service button was tapped; once per session, D-025)
 *
 * Times are server times. The clock starts at mode entry, not at room creation as for private rooms,
 * so "confirmed within 180 s" here and "time to decide" for rooms measure different spans.
 */

export const FAST_CONFIRM_MS = 180_000;

export const sessionRef = (id: string) =>
  createHash("sha256").update(`flicksy-solo:${id}`).digest("hex").slice(0, 24);

type Tx = postgres.TransactionSql;

async function bump(tx: Tx, day: string, traffic: string, mode: PilotMode, metric: string, value = 1) {
  await tx`
    INSERT INTO app.daily_metrics (day, traffic, dim, key, metric, value)
    VALUES (${day}, ${traffic}, 'mode', ${mode}, ${metric}, ${value})
    ON CONFLICT (day, traffic, dim, key, metric) DO UPDATE SET value = app.daily_metrics.value + EXCLUDED.value`;
}

async function bumpHome(tx: Tx, day: string, traffic: string, home: HomeVersion, metric: string) {
  await tx`
    INSERT INTO app.daily_metrics (day, traffic, dim, key, metric, value)
    VALUES (${day}, ${traffic}, 'home', ${home}, ${metric}, 1)
    ON CONFLICT (day, traffic, dim, key, metric) DO UPDATE SET value = app.daily_metrics.value + 1`;
}

export interface SoloInput {
  session: string;
  mode: PilotMode;
  event: SoloEvent;
  traffic: string;
  now: number;
  /** entry only: this session is a "Play again" or restart, not a fresh arrival. */
  replay?: boolean;
  /** playback only. */
  answer?: Playback;
  /** entry only: the homepage version that opened this mode (D-026). */
  home?: HomeVersion;
}

type Marks = {
  start?: boolean;
  first_match?: boolean;
  champion?: boolean;
  empty?: boolean;
  confirm?: boolean;
  fun?: boolean;
  playback?: Playback;
  provider?: boolean;
};

/** Whether an event may count now, given what this session has already counted. */
export function allowed(mode: PilotMode, e: SoloEvent, k: Marks): boolean {
  switch (e) {
    case "start":
      return !k.start;
    case "first_match":
      return mode === "battle" && !!k.start && !k.first_match;
    case "champion":
    case "empty":
      return mode === "battle" && !!k.first_match && !k.champion && !k.empty;
    case "confirm":
      return !!k.start && !k.confirm && !k.fun && (mode === "quick" || !!k.champion);
    case "fun":
      return mode === "battle" && !!k.champion && !k.confirm && !k.fun;
    case "playback":
      return !!k.confirm;
    case "provider":
      return !!k.confirm && !k.provider;
    default:
      return false;
  }
}

/**
 * Records one transition. Returns whether anything was counted. Never throws: a failed measurement
 * write must not interrupt play, so callers can ignore the result.
 */
export async function recordSolo(sql: postgres.Sql, input: SoloInput): Promise<boolean> {
  if (!analyticsEnabled()) return false;
  const { mode, event, traffic, now } = input;
  const ref = sessionRef(input.session);
  try {
    return await sql.begin(async (tx) => {
      if (event === "entry") {
        const rows = await tx`
          INSERT INTO app.solo_sessions (ref, mode, traffic, entered_at, expires_at, replay, home)
          VALUES (${ref}, ${mode}, ${traffic}, ${now}, ${now + SESSION_TTL_MS}, ${!!input.replay},
                  ${input.replay ? null : (parseHomeVersion(input.home) ?? null)})
          ON CONFLICT (ref) DO NOTHING RETURNING ref`;
        if (!rows.length) return false;
        await bump(tx, istDay(now), traffic, mode, input.replay ? "replay" : "entry");
        return true;
      }
      const [s] = await tx`
        SELECT mode, traffic, entered_at, marks, home FROM app.solo_sessions
        WHERE ref = ${ref} AND expires_at > ${now} FOR UPDATE`;
      if (!s || s.mode !== mode) return false;
      const marks = (s.marks ?? {}) as Marks;
      if (!allowed(mode, event, marks)) return false;
      const day = istDay(s.entered_at as number);
      const t = s.traffic as string;
      if (event === "playback") {
        const answer = input.answer;
        if (answer !== "yes" && answer !== "no" && answer !== "later") return false;
        if (marks.playback === answer) return false;
        if (marks.playback) await bump(tx, day, t, mode, `playback_${marks.playback}`, -1);
        await bump(tx, day, t, mode, `playback_${answer}`);
        await tx`UPDATE app.solo_sessions SET marks = marks || ${tx.json({ playback: answer })} WHERE ref = ${ref}`;
        return true;
      }
      await tx`UPDATE app.solo_sessions SET marks = marks || ${tx.json({ [event]: true })} WHERE ref = ${ref}`;
      await bump(tx, day, t, mode, event);
      // Per homepage version (D-026): sessions that started and that chose a film.
      const home = parseHomeVersion(s.home);
      if (home && (event === "start" || event === "confirm"))
        await bumpHome(tx, day, t, home, `${mode}_${event}`);
      if (event === "confirm" && now - (s.entered_at as number) <= FAST_CONFIRM_MS)
        await bump(tx, day, t, mode, "confirm_180");
      return true;
    });
  } catch {
    console.warn(`[flicksy] solo measurement write failed: ${event}`);
    return false;
  }
}

/** Deletes session rows 24 hours after their two hours are up. Counts already live in daily_metrics. */
export async function cleanupSolo(sql: postgres.Sql, now: number, retentionMs: number) {
  const rows = await sql`DELETE FROM app.solo_sessions WHERE expires_at < ${now - retentionMs} RETURNING ref`;
  return rows.length;
}
