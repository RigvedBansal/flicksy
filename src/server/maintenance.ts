import type postgres from "postgres";
import { record } from "./measure";

/** Room data (members, nicknames, votes, decision) is deleted this long after the room expires. */
export const RETENTION_AFTER_EXPIRY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily cleanup. Records an `expired` event for every expired room (once), then deletes rooms
 * that expired more than 24 hours ago together with their members, rounds, ballots, votes and
 * decision (ON DELETE CASCADE). Pseudonymous measurement events are kept for the pilot period.
 * Also drops rate-limit counters older than a day. Safe to run any number of times.
 */
export async function cleanup(sql: postgres.Sql, now: number) {
  const expired = await sql`
    SELECT r.id, r.traffic, r.experiment, r.catalog_version, r.expires_at, r.phase, r.current_round,
           (SELECT count(*)::int FROM app.members m WHERE m.room_id = r.id AND m.status = 'active') AS members
    FROM app.rooms r WHERE r.expires_at <= ${now}`;
  for (const r of expired) {
    await record(sql, r as never, "expired", r.id as string, r.expires_at as number, {
      props: {
        decided: r.phase === "decided",
        abandoned: r.phase !== "decided",
        phase: r.phase as string,
        rounds: r.current_round as number,
        members: r.members as number,
      },
    });
  }
  const deleted = await sql`
    DELETE FROM app.rooms WHERE expires_at < ${now - RETENTION_AFTER_EXPIRY_MS} RETURNING id`;
  const limits =
    await sql`DELETE FROM app.rate_limits WHERE window_start < ${now - 86_400_000} RETURNING key`;
  return { expiredSeen: expired.length, roomsDeleted: deleted.length, rateLimitRowsDeleted: limits.length };
}
