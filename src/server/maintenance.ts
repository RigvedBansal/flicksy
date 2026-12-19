import type postgres from "postgres";
import { aggregateClosedRooms, recordGaps, setMeta } from "./analytics";
import { ref } from "./measure";
import { cleanupSolo } from "./solo";

/** Room data (members, nicknames, votes, decision) is deleted this long after the room expires. */
export const RETENTION_AFTER_EXPIRY_MS = 24 * 60 * 60 * 1000;
/** Any event older than this belongs to a room that must already be gone (rooms live at most a few hours). */
const EVENT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** Opportunistic cleanup runs at most this often (in addition to the daily cron). */
const OPPORTUNISTIC_EVERY_MS = 10 * 60 * 1000;

/**
 * Cleanup. Safe to run any number of times, concurrently or not.
 * 1. Adds every closed room's outcome to the daily counts, once (analytics; may fail).
 * 2. Deletes rooms that expired more than 24 hours ago, with members, rounds, ballots, votes and decision.
 *    This deadline holds even if step 1 failed: such rooms are recorded as a coverage gap (a count only).
 * 3. Deletes their temporary event trails, any stray event older than three days, and old rate-limit rows.
 * 4. Deletes single-screen session rows (D-024) on the same 24-hour deadline. Their counts are already daily.
 */
export async function cleanup(sql: postgres.Sql, now: number) {
  let aggregation: { aggregated: number; failed: number; disabled?: boolean } = { aggregated: 0, failed: 0 };
  try {
    aggregation = await aggregateClosedRooms(sql, now);
  } catch {
    aggregation = { aggregated: 0, failed: -1 };
  }
  const overdue = await sql`
    SELECT id, created_at, traffic FROM app.rooms
    WHERE expires_at < ${now - RETENTION_AFTER_EXPIRY_MS} AND aggregated_at IS NULL`;
  try {
    await recordGaps(sql, overdue as unknown as { created_at: number; traffic: string }[]);
  } catch {
    /* the deletion deadline matters more than the gap count */
  }
  const deleted = await sql`
    DELETE FROM app.rooms WHERE expires_at < ${now - RETENTION_AFTER_EXPIRY_MS} RETURNING id`;
  const refs = deleted.map((r) => ref(r.id as string));
  if (refs.length) await sql`DELETE FROM app.events WHERE room_ref IN ${sql(refs)}`;
  await sql`DELETE FROM app.events WHERE at < ${now - EVENT_MAX_AGE_MS}`;
  const limits =
    await sql`DELETE FROM app.rate_limits WHERE window_start < ${now - 86_400_000} RETURNING key`;
  const soloDeleted = await cleanupSolo(sql, now, RETENTION_AFTER_EXPIRY_MS);
  try {
    await setMeta(sql, "last_cleanup_at", String(now), now);
  } catch {
    /* ignore */
  }
  return {
    aggregated: aggregation.aggregated,
    aggregationFailed: aggregation.failed,
    gaps: overdue.length,
    roomsDeleted: deleted.length,
    rateLimitRowsDeleted: limits.length,
    soloSessionsDeleted: soloDeleted,
  };
}

/**
 * Runs cleanup if nobody has in the last ten minutes. Called after room creation, so the 24-hour
 * deletion promise holds whenever the app is in use, even before the daily cron is configured.
 */
export async function maybeCleanup(sql: postgres.Sql, now = Date.now()) {
  const claimed = await sql`
    INSERT INTO app.analytics_meta (key, value, updated_at) VALUES ('cleanup_claim', ${String(now)}, ${now})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    WHERE app.analytics_meta.updated_at < ${now - OPPORTUNISTIC_EVERY_MS}
    RETURNING key`;
  if (!claimed.length) return null;
  return cleanup(sql, now);
}
