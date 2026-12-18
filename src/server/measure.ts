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
] as const;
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
  await tx`
    INSERT INTO app.events (id, type, at, room_ref, member_ref, browser_ref, traffic, experiment, catalog_version, props)
    VALUES (${`${type}:${ref(key)}`}, ${type}, ${at}, ${ref(room.id)}, ${opts.memberId ? ref(opts.memberId) : null}, NULL,
            ${room.traffic}, ${room.experiment}, ${room.catalog_version}, ${tx.json((opts.props ?? {}) as never)})
    ON CONFLICT (id) DO NOTHING`;
}
