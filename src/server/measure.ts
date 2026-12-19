import { createHash } from "node:crypto";
import type postgres from "postgres";

/**
 * Measurement (CLAUDE.md Milestone 4). Events live in our own database, written inside the same
 * transaction as the action they describe, so a rolled-back action never leaves an event behind.
 *
 * Never stored: names, invite tokens or URLs, credentials, votes, film choices of individuals, IP addresses.
 * Stored: event type, server time, pseudonymous room and member references (one-way hashes of internal
 * ids that are deleted with the room), traffic class (demo / test / internal / pilot), experiment and
 * catalogue version, and a few aggregate numbers (deck size, group size).
 *
 * Event ids are deterministic, so retries and duplicate deliveries are counted once.
 */
export const EVENT_TYPES = [
  "room_created",
  "joined",
  "round_started",
  "first_vote",
  "ballot_submitted",
  "guest_excluded",
  "reveal",
  "no_match",
  "retry",
  "confirmed",
  "provider_click",
  "playback_response",
  "expired",
  // Light client signals (POST /api/m). Counts only, no identifiers beyond the hashed room.
  "home_view",
  "invite_view",
  "invite_share",
  "result_share",
  "host_cta",
] as const;

/** Client-reported events and the only props each may carry. */
export const CLIENT_EVENTS: Partial<Record<EventType, Record<string, readonly string[]>>> = {
  home_view: { from: ["guest", "share", "direct"] },
  invite_view: {},
  invite_share: { method: ["whatsapp", "share", "copy"] },
  result_share: { method: ["share", "copy"] },
  host_cta: {},
};
export type EventType = (typeof EVENT_TYPES)[number];

type Tx = postgres.TransactionSql | postgres.Sql;

export interface RoomForEvents {
  id: string;
  traffic: string;
  experiment: string;
  catalog_version: string;
}

/** One-way reference. Internal ids are deleted with the room, so these can't be traced back afterwards. */
export const ref = (id: string) => createHash("sha256").update(`flicksy:${id}`).digest("hex").slice(0, 20);

export async function record(
  tx: Tx,
  room: RoomForEvents,
  type: EventType,
  key: string,
  at: number,
  opts: { memberId?: string; props?: Record<string, number | boolean | string | null> } = {},
) {
  // FLICKSY_ANALYTICS=off is the single switch for every analytics write (D-020).
  if (process.env.FLICKSY_ANALYTICS === "off") return;
  const insert = (db: Tx) => db`
    INSERT INTO app.events (id, type, at, room_ref, member_ref, browser_ref, traffic, experiment, catalog_version, props)
    VALUES (${`${type}:${ref(key)}`}, ${type}, ${at}, ${room.id ? ref(room.id) : null}, ${opts.memberId ? ref(opts.memberId) : null}, NULL,
            ${room.traffic}, ${room.experiment}, ${room.catalog_version}, ${db.json((opts.props ?? {}) as never)})
    ON CONFLICT (id) DO NOTHING`;
  // A failed measurement write must never undo the action it describes: inside a transaction it runs
  // in a savepoint, so only the event is rolled back.
  try {
    if ("savepoint" in tx) await (tx as postgres.TransactionSql).savepoint((sp) => insert(sp));
    else await insert(tx);
  } catch {
    console.warn(`[flicksy] measurement write failed: ${type}`);
  }
}
