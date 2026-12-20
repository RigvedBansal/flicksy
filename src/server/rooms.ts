import { watchOptions } from "@/lib/watch";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  CHOICES,
  type Choice,
  type MemberView,
  type Movie,
  type RoomSettings,
  type RoomSnapshot,
  type RoundResult,
} from "@/lib/types";
import { cleanLabel, pickSeatName } from "@/lib/labels";
import { parseHomeVersion } from "@/lib/home";
import { getCatalog, hasServiceData } from "./catalog";
import { activeDeckPolicy, buildDeckDetailed, describeLimit, MIN_DECK, eligibleMovies } from "./deck";
import { strongNearMisses, rankRound, RANKING_VERSION } from "./ranking";
import { signalsFor } from "./signals";
import { loadSemanticIndex } from "./semantic";
import { loadTagIndex } from "./tags";
import { parseSettings } from "./settings";
import { parseSource, priorUseSurveyOn, PRIOR_USE } from "./analytics";
import { record } from "./measure";
import { normalizeSettings } from "@/lib/types";
import type { Sql, Tx } from "./db";

export const MAX_MEMBERS = 6;
export const MIN_TO_START = 2;
export const INACTIVE_MS = 45_000;
export const HOST_AWAY_MS = 90_000;
const ACTIVE_TOUCH_MS = 5_000;

export class RoomError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const roomTtlMs = () => Number(process.env.FLICKSY_ROOM_TTL_MINUTES || 120) * 60_000;

/** Looks up the session credential the browser holds for a room (from its cookie). */
export type CredentialReader = (roomId: string) => string | undefined;

interface RoomRow {
  id: string;
  invite_token: string;
  host_member_id: string;
  phase: "lobby" | "voting" | "reveal" | "recovery" | "decided" | "closed";
  settings: RoomSettings;
  seed: string;
  created_at: number;
  expires_at: number;
  current_round: number;
  revision: number;
  catalog_version: string;
  traffic: string;
  experiment: string;
  recovery_reason: "no_match" | "host_rejected" | null;
  rounds_since_filter_change: number;
  next_invite: string | null;
}

interface MemberRow {
  id: string;
  room_id: string;
  label: string;
  seat: number;
  status: "active" | "withdrawn" | "removed";
  joined_at: number;
  last_active_at: number;
}

interface RoundRow {
  id: string;
  room_id: string;
  number: number;
  roster: string[];
  movie_ids: string[];
  movies: Movie[];
  settings: RoomSettings;
  status: "voting" | "revealed" | "no_match" | "superseded";
  result: RoundResult | null;
  excluded: string[];
  started_at: number;
}

const dbNow = async (tx: Tx | Sql): Promise<number> => {
  const [r] = await tx`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`;
  return r.now as number;
};

async function lockRoom(tx: Tx, invite: string, mode: "update" | "share" = "update"): Promise<RoomRow> {
  const rows =
    mode === "update"
      ? await tx`SELECT * FROM app.rooms WHERE invite_token = ${invite} FOR UPDATE`
      : await tx`SELECT * FROM app.rooms WHERE invite_token = ${invite} FOR SHARE`;
  if (rows.length === 0) throw new RoomError(404, "not_found", "This link doesn't match a room.");
  return rows[0] as unknown as RoomRow;
}

function assertOpen(room: RoomRow, now: number) {
  if (now >= room.expires_at || room.phase === "closed") {
    throw new RoomError(410, "expired", "This room closed. Start another?");
  }
}

async function findMember(tx: Tx | Sql, room: RoomRow, getCred: CredentialReader): Promise<MemberRow | null> {
  const cred = getCred(room.id);
  if (!cred) return null;
  const rows = await tx`
    SELECT * FROM app.members WHERE room_id = ${room.id} AND credential_digest = ${digest(cred)}`;
  return (rows[0] as unknown as MemberRow) ?? null;
}

async function requireMember(tx: Tx, room: RoomRow, getCred: CredentialReader): Promise<MemberRow> {
  const m = await findMember(tx, room, getCred);
  if (!m || m.status === "withdrawn") throw new RoomError(403, "not_member", "Join the room first.");
  if (m.status === "removed")
    throw new RoomError(403, "removed", "The host continued without you this round.");
  return m;
}

async function requireHost(tx: Tx, room: RoomRow, getCred: CredentialReader): Promise<MemberRow> {
  const m = await requireMember(tx, room, getCred);
  if (m.id !== room.host_member_id) throw new RoomError(403, "not_host", "Only the host can do that.");
  return m;
}

const bump = (tx: Tx, roomId: string) =>
  tx`UPDATE app.rooms SET revision = revision + 1 WHERE id = ${roomId}`;

async function currentRound(tx: Tx | Sql, room: RoomRow): Promise<RoundRow | null> {
  if (room.current_round === 0) return null;
  const rows =
    await tx`SELECT * FROM app.rounds WHERE room_id = ${room.id} AND number = ${room.current_round}`;
  return (rows[0] as unknown as RoundRow) ?? null;
}

// ---------------------------------------------------------------------------
// Create and join
// ---------------------------------------------------------------------------

export async function createRoom(
  sql: Sql,
  input: {
    label?: unknown;
    settings?: unknown;
    joinKey?: unknown;
    testTraffic?: boolean;
    from?: unknown;
    /** Allowlisted homepage tag (?src=). Anything else is "direct". Set once, never overwritten. */
    source?: unknown;
    /** The homepage version this room was started from (D-026), or nothing. */
    home?: unknown;
    /** The signed-in owner is creating this room: it is marked as internal test traffic. */
    owner?: boolean;
    /** A fresh room keeps its parent's test or internal class. */
    inheritTraffic?: string;
  },
): Promise<{ invite: string; roomId: string; credential: string }> {
  const label = cleanLabel(input.label);
  if (label === null) throw new RoomError(400, "bad_label", "Use a short nickname without links.");
  const settings = parseSettings(input.settings);
  if (!settings) throw new RoomError(400, "bad_settings", "Those filters aren't valid.");
  const joinKey = typeof input.joinKey === "string" ? input.joinKey.slice(0, 64) : null;
  const catalog = getCatalog();
  const roomId = randomUUID();
  const memberId = randomUUID();
  const invite = newToken(16);
  const credential = newToken();
  // Demo catalogue and automated tests never count as pilot traffic.
  const traffic = catalog.demo
    ? "demo"
    : input.testTraffic || input.inheritTraffic === "test"
      ? "test"
      : input.owner || input.inheritTraffic === "internal"
        ? "internal"
        : process.env.FLICKSY_TRAFFIC || "internal";
  const source = parseSource(input.source);
  const home = parseHomeVersion(input.home);
  const experiment = process.env.FLICKSY_EXPERIMENT || "baseline-v1";

  await sql.begin(async (tx) => {
    const now = await dbNow(tx);
    await tx`
      INSERT INTO app.rooms (id, invite_token, host_member_id, phase, settings, seed, created_at, expires_at,
                             catalog_version, traffic, experiment, source, home)
      VALUES (${roomId}, ${invite}, ${memberId}, 'lobby', ${tx.json(settings as never)}, ${newToken(8)}, ${now},
              ${now + roomTtlMs()}, ${catalog.version}, ${traffic}, ${experiment}, ${source}, ${home})`;
    await tx`
      INSERT INTO app.members (id, room_id, credential_digest, join_key, label, seat, status, joined_at, last_active_at)
      VALUES (${memberId}, ${roomId}, ${digest(credential)}, ${joinKey}, ${label || "Host"}, 1, 'active', ${now}, ${now})`;
    const ev = { id: roomId, traffic, experiment, catalog_version: catalog.version };
    await record(tx, ev, "room_created", roomId, now, {
      memberId,
      props: {
        filters:
          settings.languages.length +
          (settings.maxRuntime ? 1 : 0) +
          (settings.mood ? 1 : 0) +
          settings.services.length +
          settings.genres.length +
          settings.avoidGenres.length +
          settings.eras.length,
        // How the host arrived: a guest who saw "Host your own" after a decision, or a fresh room.
        from: input.from === "guest" || input.from === "share" ? input.from : null,
      },
    });
    await record(tx, ev, "joined", memberId, now, { memberId, props: { host: true } });
  });
  return { invite, roomId, credential };
}

/**
 * Explicit join (a POST, so link previews never take a seat). Idempotent: a browser that
 * already holds a credential resumes; a retried request with the same join key gets a fresh
 * credential for the same member instead of a second seat.
 */
export async function joinRoom(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { label?: unknown; joinKey?: unknown },
): Promise<{ roomId: string; credential: string | null }> {
  const label = cleanLabel(input.label);
  if (label === null) throw new RoomError(400, "bad_label", "Use a short nickname without links.");
  const joinKey = typeof input.joinKey === "string" && input.joinKey ? input.joinKey.slice(0, 64) : null;

  return sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    const existing = await findMember(tx, room, getCred);
    if (existing?.status === "active") return { roomId: room.id, credential: null };
    if (existing?.status === "removed") {
      throw new RoomError(403, "removed", "The host continued without you this round.");
    }

    const byKey = joinKey
      ? ((
          await tx`SELECT * FROM app.members WHERE room_id = ${room.id} AND join_key = ${joinKey}`
        )[0] as unknown as MemberRow | undefined)
      : undefined;
    if (byKey && byKey.status === "active") {
      const credential = newToken();
      await tx`UPDATE app.members SET credential_digest = ${digest(credential)}, last_active_at = ${now}
               WHERE id = ${byKey.id}`;
      return { roomId: room.id, credential };
    }

    if (room.phase !== "lobby") {
      throw new RoomError(409, "started", "Voting has started. Ask your friends for the next room.");
    }
    const [{ count }] = await tx`
      SELECT count(*)::int AS count FROM app.members WHERE room_id = ${room.id} AND status = 'active'`;
    if (count >= MAX_MEMBERS) throw new RoomError(409, "full", "This room is full (6 of 6).");

    const credential = newToken();
    const reuse = existing ?? byKey; // a withdrawn member coming back keeps their seat
    let joinedId = reuse?.id ?? "";
    if (reuse) {
      await tx`UPDATE app.members SET status = 'active', credential_digest = ${digest(credential)},
               last_active_at = ${now}, label = COALESCE(NULLIF(${label}, ''), label) WHERE id = ${reuse.id}`;
    } else {
      const [{ seat }] = await tx`
        SELECT COALESCE(max(seat), 0) + 1 AS seat FROM app.members WHERE room_id = ${room.id}`;
      const taken = new Set(
        (await tx`SELECT label FROM app.members WHERE room_id = ${room.id}`).map((r) =>
          (r.label as string).toLowerCase(),
        ),
      );
      let finalLabel = label || pickSeatName(taken, Number(seat) - 1);
      for (let n = 2; taken.has(finalLabel.toLowerCase()); n++) finalLabel = `${label} ${n}`;
      joinedId = randomUUID();
      await tx`
        INSERT INTO app.members (id, room_id, credential_digest, join_key, label, seat, status, joined_at, last_active_at)
        VALUES (${joinedId}, ${room.id}, ${digest(credential)}, ${joinKey}, ${finalLabel}, ${seat}, 'active',
                ${now}, ${now})`;
    }
    await record(tx, room, "joined", joinedId, now, { memberId: joinedId, props: { host: false } });
    await bump(tx, room.id);
    return { roomId: room.id, credential };
  });
}

/** Anyone in the room can change their own name until the room ends. */
export async function renameMember(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { label?: unknown },
) {
  const label = cleanLabel(input.label);
  if (label === null) throw new RoomError(400, "bad_label", "Use a short nickname without links.");
  if (label === "") throw new RoomError(400, "bad_label", "Type a name first.");
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    if (room.phase === "decided") throw new RoomError(409, "wrong_phase", "This room already finished.");
    const me = await requireMember(tx, room, getCred);
    const taken = new Set(
      (await tx`SELECT label FROM app.members WHERE room_id = ${room.id} AND id <> ${me.id}`).map((r) =>
        (r.label as string).toLowerCase(),
      ),
    );
    let finalLabel = label;
    for (let n = 2; taken.has(finalLabel.toLowerCase()); n++) finalLabel = `${label} ${n}`;
    await tx`UPDATE app.members SET label = ${finalLabel}, last_active_at = ${now} WHERE id = ${me.id}`;
    await bump(tx, room.id);
  });
}

export async function leaveRoom(sql: Sql, invite: string, getCred: CredentialReader) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    assertOpen(room, await dbNow(tx));
    const me = await requireMember(tx, room, getCred);
    if (room.phase !== "lobby")
      throw new RoomError(409, "wrong_phase", "You can only leave before voting starts.");
    if (me.id === room.host_member_id)
      throw new RoomError(409, "host_cannot_leave", "The host can't leave the room.");
    await tx`UPDATE app.members SET status = 'withdrawn' WHERE id = ${me.id}`;
    await bump(tx, room.id);
  });
}

// ---------------------------------------------------------------------------
// Settings and rounds
// ---------------------------------------------------------------------------

export async function updateSettings(sql: Sql, invite: string, getCred: CredentialReader, input: unknown) {
  const settings = parseSettings(input);
  if (!settings) throw new RoomError(400, "bad_settings", "Those filters aren't valid.");
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    assertOpen(room, await dbNow(tx));
    await requireHost(tx, room, getCred);
    if (room.phase !== "lobby" && room.phase !== "recovery") {
      throw new RoomError(409, "wrong_phase", "Filters are locked while voting.");
    }
    await tx`UPDATE app.rooms SET settings = ${tx.json(settings as never)}, rounds_since_filter_change = 0
             WHERE id = ${room.id}`;
    await bump(tx, room.id);
  });
}

async function previouslyShown(tx: Tx | Sql, roomId: string): Promise<Set<string>> {
  const rows = await tx`SELECT movie_ids FROM app.rounds WHERE room_id = ${roomId}`;
  return new Set(rows.flatMap((r) => r.movie_ids as string[]));
}

/** Short round of less familiar films offered when a round was mostly lost to Seen skips. */
export const RESCUE_SIZE = 5;

const rescueWorthy = (r: RoundResult | null) =>
  !!r && (r.seenAffected ?? r.seenCount) * 2 >= r.deckSize && r.deckSize > 0;

/**
 * Private, room-only near-miss seeds from the previous round: wanted, nobody vetoed, blocked only by
 * a Seen skip. Films the host declined are never seeds. Nothing about this reaches any browser.
 */
async function previousSeeds(tx: Tx, room: RoomRow): Promise<Movie[]> {
  const [prev] = await tx`
    SELECT id, roster, excluded, movie_ids, movies, result FROM app.rounds
    WHERE room_id = ${room.id} AND number = ${room.current_round}`;
  if (!prev?.result) return [];
  const roster = (prev.roster as string[]).filter((id) => !(prev.excluded as string[]).includes(id));
  if (!roster.length) return [];
  const rows = await tx`
    SELECT member_id, movie_id, choice FROM app.reactions
    WHERE round_id = ${prev.id} AND member_id IN ${tx(roster)} AND choice IS NOT NULL`;
  const choices = new Map<string, Map<string, Choice>>();
  for (const r of rows) {
    if (!choices.has(r.member_id)) choices.set(r.member_id, new Map());
    choices.get(r.member_id)!.set(r.movie_id, r.choice);
  }
  // A declined result ("None of these") is never a positive example.
  const declined = new Set(
    room.recovery_reason === "host_rejected"
      ? ((prev.result as RoundResult).ranked ?? []).map((x) => x.movieId)
      : [],
  );
  // At most the two strongest examples (most Wants, then deck order). Seen alone says nothing about taste.
  const ids = strongNearMisses(prev.movie_ids as string[], roster, choices, declined, 2);
  return (prev.movies as Movie[]).filter((m) => ids.includes(m.id));
}

export async function startRound(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  body: { rescue?: unknown } = {},
) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    await requireHost(tx, room, getCred);
    if (room.phase === "voting") return; // duplicate tap: already started
    if (room.phase !== "lobby" && room.phase !== "recovery") {
      throw new RoomError(409, "wrong_phase", "A round can't start now.");
    }
    if (room.phase === "recovery" && room.rounds_since_filter_change >= 2) {
      throw new RoomError(409, "change_filters", "Change a filter before trying another deck.");
    }
    const roster = (
      await tx`SELECT id FROM app.members WHERE room_id = ${room.id} AND status = 'active' ORDER BY seat`
    ).map((r) => r.id as string);
    if (roster.length < MIN_TO_START)
      throw new RoomError(409, "too_few", "You need at least two people to start.");

    const catalog = getCatalog();
    const exclude = await previouslyShown(tx, room.id);
    const number = room.current_round + 1;
    let rescue = body.rescue === true;
    if (rescue) {
      const [prev] =
        await tx`SELECT result FROM app.rounds WHERE room_id = ${room.id} AND number = ${room.current_round}`;
      if (room.phase !== "recovery" || !rescueWorthy((prev?.result as RoundResult) ?? null)) rescue = false;
    }
    const policy = activeDeckPolicy();
    const seeds = room.phase === "recovery" ? await previousSeeds(tx, room) : [];
    const build = buildDeckDetailed(
      catalog.movies,
      room.settings,
      `${room.seed}:${number}`,
      exclude,
      now,
      rescue ? RESCUE_SIZE : undefined,
      {
        policy,
        signals: signalsFor(catalog.version, catalog.movies),
        semantic: policy === "c" ? loadSemanticIndex(catalog.version, catalog.demo) : null,
        tags: policy === "e" ? loadTagIndex(catalog) : null,
        groupSize: roster.length,
        seeds,
        rescue,
      },
    );
    const deck = build.deck;
    if (process.env.NODE_ENV === "development" && process.env.FLICKSY_DECK_TRACE) {
      // Development-only trace of why each card got its slot. Ids only, no personal data.
      console.log(
        `[deck ${build.policy}${build.fallback ? ` → ${build.ranAs} (${build.fallback})` : ""}] pool ${build.poolSize}`,
      );
      build.slots.forEach((x, i) =>
        console.log(
          `  ${i + 1}. ${x.movie.id} ${x.band} exp=${x.exposure.toFixed(2)} q=${x.quality.toFixed(2)} ${x.reason}`,
        ),
      );
    }
    if (deck.length === 0) {
      throw new RoomError(
        422,
        "too_few_films",
        describeLimit(catalog.movies, room.settings, exclude, now).message,
      );
    }
    await tx`UPDATE app.rounds SET status = 'superseded' WHERE room_id = ${room.id} AND status = 'revealed'`;
    const roundId = randomUUID();
    await tx`
      INSERT INTO app.rounds (id, room_id, number, roster, movie_ids, movies, settings, ranking_version, started_at,
                              status, deck_policy, rescue)
      VALUES (${roundId}, ${room.id}, ${number}, ${tx.json(roster)}, ${tx.json(deck.map((m) => m.id))},
              ${tx.json(deck as never)}, ${tx.json(room.settings as never)}, ${RANKING_VERSION}, ${now}, 'voting',
              ${build.ranAs}, ${rescue})`;
    await tx`UPDATE app.rooms SET phase = 'voting', current_round = ${number}, recovery_reason = NULL,
             rounds_since_filter_change = rounds_since_filter_change + 1 WHERE id = ${room.id}`;
    await record(tx, room, "round_started", roundId, now, {
      props: {
        round: number,
        deckSize: deck.length,
        groupSize: roster.length,
        msSinceCreated: now - room.created_at,
        deckPolicy: build.ranAs,
        deckFallback: build.fallback !== null,
        rescue,
        poolSize: build.poolSize,
        seeded: seeds.length > 0,
      },
    });
    if (number > 1) {
      await record(tx, room, "retry", `${room.id}:${number}`, now, {
        props: {
          round: number,
          reason: room.recovery_reason,
          filtersChanged: room.rounds_since_filter_change === 0,
          rescue,
        },
      });
    }
    await bump(tx, room.id);
  });
}

// ---------------------------------------------------------------------------
// Voting
// ---------------------------------------------------------------------------

export interface ReactInput {
  round: unknown;
  movieId: unknown;
  choice: unknown;
  seq: unknown;
  actionId: unknown;
}

/** Saves one private reaction. Out-of-order or duplicate deliveries never overwrite a newer choice. */
export async function react(sql: Sql, invite: string, getCred: CredentialReader, input: ReactInput) {
  const choice = input.choice === null ? null : (input.choice as Choice);
  if (choice !== null && !CHOICES.includes(choice)) throw new RoomError(400, "bad_choice", "Unknown choice.");
  const seq = Number(input.seq);
  if (!Number.isSafeInteger(seq) || seq < 0) throw new RoomError(400, "bad_seq", "Bad sequence number.");
  const actionId = typeof input.actionId === "string" ? input.actionId.slice(0, 64) : "";
  if (!actionId) throw new RoomError(400, "bad_action", "Missing action id.");

  return sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite, "share");
    const now = await dbNow(tx);
    assertOpen(room, now);
    const me = await requireMember(tx, room, getCred);
    if (room.phase !== "voting" || Number(input.round) !== room.current_round) {
      throw new RoomError(409, "stale_round", "That round is over.");
    }
    const round = (await currentRound(tx, room))!;
    if (!round.roster.includes(me.id) || round.excluded.includes(me.id)) {
      throw new RoomError(403, "not_in_round", "You're not part of this round.");
    }
    if (typeof input.movieId !== "string" || !round.movie_ids.includes(input.movieId)) {
      throw new RoomError(400, "bad_movie", "That film isn't in this deck.");
    }
    const submitted =
      await tx`SELECT 1 FROM app.ballots WHERE round_id = ${round.id} AND member_id = ${me.id}`;
    if (submitted.length) throw new RoomError(409, "submitted", "Your votes are already in.");
    const [any] =
      await tx`SELECT 1 AS x FROM app.reactions WHERE round_id = ${round.id} AND member_id = ${me.id} LIMIT 1`;
    if (!any) {
      await record(tx, room, "first_vote", `${round.id}:${me.id}`, now, {
        memberId: me.id,
        props: { round: round.number, msSinceRoundStart: now - round.started_at },
      });
    }
    await tx`
      INSERT INTO app.reactions (round_id, member_id, movie_id, choice, client_seq, client_action_id, updated_at)
      VALUES (${round.id}, ${me.id}, ${input.movieId}, ${choice}, ${seq}, ${actionId}, ${now})
      ON CONFLICT (round_id, member_id, movie_id) DO UPDATE
        SET choice = EXCLUDED.choice, client_seq = EXCLUDED.client_seq,
            client_action_id = EXCLUDED.client_action_id, updated_at = EXCLUDED.updated_at
        WHERE app.reactions.client_seq < EXCLUDED.client_seq`;
    await tx`UPDATE app.members SET last_active_at = ${now} WHERE id = ${me.id}`;
    // Return only this film's stored state, so replies arriving out of order can't regress others.
    const [stored] = await tx`
      SELECT choice, client_seq FROM app.reactions
      WHERE round_id = ${round.id} AND member_id = ${me.id} AND movie_id = ${input.movieId}`;
    return {
      movieId: input.movieId,
      choice: stored.choice as Choice | null,
      seq: stored.client_seq as number,
    };
  });
}

async function myChoices(tx: Tx | Sql, roundId: string, memberId: string): Promise<Record<string, Choice>> {
  const rows = await tx`
    SELECT movie_id, choice FROM app.reactions
    WHERE round_id = ${roundId} AND member_id = ${memberId} AND choice IS NOT NULL`;
  return Object.fromEntries(rows.map((r) => [r.movie_id as string, r.choice as Choice]));
}

/** Locks in a ballot. When the last roster member submits, results are calculated exactly once. */
/**
 * How a ballot was cast (counts only: swipes, buttons, keys, undos). Never which film got which vote.
 * Anything malformed is dropped rather than rejected, because it is only measurement.
 */
function ballotStats(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const k of ["swipes", "taps", "keys", "undos"]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 500) out[k] = v;
  }
  return out;
}

export async function submitBallot(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { round?: unknown; stats?: unknown },
) {
  const stats = ballotStats(input.stats);
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    const me = await requireMember(tx, room, getCred);
    const round = await currentRound(tx, room);
    if (!round || Number(input.round) !== round.number)
      throw new RoomError(409, "stale_round", "That round is over.");
    const already = await tx`SELECT 1 FROM app.ballots WHERE round_id = ${round.id} AND member_id = ${me.id}`;
    if (already.length) return; // duplicate submit
    if (room.phase !== "voting") throw new RoomError(409, "stale_round", "That round is over.");
    if (!round.roster.includes(me.id) || round.excluded.includes(me.id)) {
      throw new RoomError(403, "not_in_round", "You're not part of this round.");
    }
    const mine = await myChoices(tx, round.id, me.id);
    const missing = round.movie_ids.filter((id) => !mine[id]);
    if (missing.length)
      throw new RoomError(409, "incomplete", `Vote on every film first (${missing.length} left).`);
    await tx`INSERT INTO app.ballots (round_id, member_id, submitted_at) VALUES (${round.id}, ${me.id}, ${now})`;
    await tx`UPDATE app.members SET last_active_at = ${now} WHERE id = ${me.id}`;
    await record(tx, room, "ballot_submitted", `${round.id}:${me.id}`, now, {
      memberId: me.id,
      props: {
        round: round.number,
        groupSize: round.roster.length - round.excluded.length,
        deckSize: round.movie_ids.length,
        msSinceRoundStart: now - round.started_at,
        ...stats,
      },
    });
    await maybeReveal(tx, room, round, now);
    await bump(tx, room.id);
  });
}

async function maybeReveal(tx: Tx, room: RoomRow, round: RoundRow, now: number) {
  const roster = round.roster.filter((id) => !round.excluded.includes(id));
  const [{ count }] = await tx`
    SELECT count(*)::int AS count FROM app.ballots WHERE round_id = ${round.id} AND member_id IN ${tx(roster)}`;
  if (count < roster.length) return;
  const rows = await tx`
    SELECT member_id, movie_id, choice FROM app.reactions
    WHERE round_id = ${round.id} AND member_id IN ${tx(roster)} AND choice IS NOT NULL`;
  const choices = new Map<string, Map<string, Choice>>();
  for (const r of rows) {
    if (!choices.has(r.member_id)) choices.set(r.member_id, new Map());
    choices.get(r.member_id)!.set(r.movie_id, r.choice);
  }
  const result = rankRound(round.movie_ids, roster, choices);
  const noMatch = result.ranked.length === 0;
  await tx`UPDATE app.rounds SET status = ${noMatch ? "no_match" : "revealed"}, result = ${tx.json(result as never)},
           revealed_at = ${now} WHERE id = ${round.id}`;
  await tx`UPDATE app.rooms SET phase = ${noMatch ? "recovery" : "reveal"},
           recovery_reason = ${noMatch ? "no_match" : null} WHERE id = ${room.id}`;
  await record(tx, room, noMatch ? "no_match" : "reveal", round.id, now, {
    props: {
      round: round.number,
      groupSize: roster.length,
      deckSize: round.movie_ids.length,
      eligible: result.ranked.length,
      topEveryoneOpen: result.ranked[0]?.everyoneOpen ?? null,
      // Aggregate per-round classes (Flicksy-Next.md §6). No film ids, no member ids.
      seenOnly: result.blocks?.seenOnly ?? 0,
      noOnly: result.blocks?.noOnly ?? 0,
      bothBlocked: result.blocks?.both ?? 0,
      allFine: result.blocks?.allFine ?? 0,
      wantEligible: result.blocks?.wantEligible ?? 0,
      seenAffected: result.seenAffected ?? 0,
      msSinceRoundStart: now - round.started_at,
    },
  });
}

// ---------------------------------------------------------------------------
// Reveal and decision
// ---------------------------------------------------------------------------

export async function confirmMovie(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { round?: unknown; movieId?: unknown },
) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    const host = await requireHost(tx, room, getCred);
    if (room.phase === "decided") {
      const [d] = await tx`SELECT movie_id FROM app.decisions WHERE room_id = ${room.id}`;
      if (d?.movie_id === input.movieId) return; // same confirmation twice
      throw new RoomError(409, "already_decided", "A film was already confirmed.");
    }
    if (room.phase !== "reveal") throw new RoomError(409, "wrong_phase", "There's nothing to confirm yet.");
    const round = (await currentRound(tx, room))!;
    if (Number(input.round) !== round.number) throw new RoomError(409, "stale_round", "That round is over.");
    const pick = round.result?.ranked.find((r) => r.movieId === input.movieId);
    if (!pick) throw new RoomError(400, "not_eligible", "That film isn't one of the results.");
    const movie = round.movies.find((m) => m.id === pick.movieId)!;
    const rosterSize = round.roster.length - round.excluded.length;
    await tx`
      INSERT INTO app.decisions (room_id, round_id, movie_id, movie, confirmed_by, confirmed_at, want, fine,
                                 roster_size, everyone_open)
      VALUES (${room.id}, ${round.id}, ${pick.movieId}, ${tx.json(movie as never)}, ${host.id}, ${now}, ${pick.want},
              ${pick.fine}, ${rosterSize}, ${pick.everyoneOpen})`;
    await tx`UPDATE app.rooms SET phase = 'decided' WHERE id = ${room.id}`;
    await record(tx, room, "confirmed", room.id, now, {
      props: {
        round: round.number,
        rank: round.result!.ranked.findIndex((r) => r.movieId === pick.movieId) + 1,
        everyoneOpen: pick.everyoneOpen,
        groupSize: rosterSize,
        msSinceCreated: now - room.created_at,
      },
    });
    await bump(tx, room.id);
  });
}

/** "None of these": the host asks for something else. */
export async function rejectResults(sql: Sql, invite: string, getCred: CredentialReader) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    assertOpen(room, await dbNow(tx));
    await requireHost(tx, room, getCred);
    if (room.phase === "recovery") return;
    if (room.phase !== "reveal") throw new RoomError(409, "wrong_phase", "Nothing to reject right now.");
    await tx`UPDATE app.rooms SET phase = 'recovery', recovery_reason = 'host_rejected' WHERE id = ${room.id}`;
    await bump(tx, room.id);
  });
}

export async function closeRoom(sql: Sql, invite: string, getCred: CredentialReader) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    assertOpen(room, await dbNow(tx));
    await requireHost(tx, room, getCred);
    if (room.phase === "decided") throw new RoomError(409, "wrong_phase", "This room already picked a film.");
    await tx`UPDATE app.rooms SET phase = 'closed' WHERE id = ${room.id}`;
    await bump(tx, room.id);
  });
}

// ---------------------------------------------------------------------------
// Absence, follow-up and fresh rooms
// ---------------------------------------------------------------------------

/**
 * Host continues without a guest who has gone quiet. Their whole ballot is discarded and the
 * exclusion recorded on the round. At least two people must remain.
 */
export async function excludeMember(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { memberId?: unknown; round?: unknown },
) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    const host = await requireHost(tx, room, getCred);
    if (room.phase !== "voting") throw new RoomError(409, "wrong_phase", "Only possible while voting.");
    const round = (await currentRound(tx, room))!;
    if (Number(input.round) !== round.number) throw new RoomError(409, "stale_round", "That round is over.");
    const targetId = String(input.memberId ?? "");
    if (targetId === host.id) throw new RoomError(400, "bad_member", "You can't remove yourself.");
    if (!round.roster.includes(targetId) || round.excluded.includes(targetId)) {
      throw new RoomError(400, "bad_member", "That person isn't in this round.");
    }
    const [target] = await tx`SELECT * FROM app.members WHERE id = ${targetId}`;
    const submitted =
      await tx`SELECT 1 FROM app.ballots WHERE round_id = ${round.id} AND member_id = ${targetId}`;
    if (submitted.length) throw new RoomError(409, "already_done", "They already finished voting.");
    if (now - (target.last_active_at as number) < INACTIVE_MS) {
      throw new RoomError(
        409,
        "still_active",
        "They were active in the last 45 seconds. Give them a moment.",
      );
    }
    const remaining = round.roster.length - round.excluded.length - 1;
    if (remaining < MIN_TO_START) {
      throw new RoomError(409, "too_few", "At least two people need to stay in the round.");
    }
    const excluded = [...round.excluded, targetId];
    await tx`DELETE FROM app.reactions WHERE round_id = ${round.id} AND member_id = ${targetId}`;
    await tx`UPDATE app.rounds SET excluded = ${tx.json(excluded)} WHERE id = ${round.id}`;
    await tx`UPDATE app.members SET status = 'removed' WHERE id = ${targetId}`;
    await record(tx, room, "guest_excluded", `${round.id}:${targetId}`, now, {
      memberId: targetId,
      props: { round: round.number, remaining },
    });
    await maybeReveal(tx, room, { ...round, excluded }, now);
    await bump(tx, room.id);
  });
}

/** A tap on a verified provider link. Not proof of playback. */
/** Host's optional, self-reported "Last time you used Flicksy, were you…" (feature-flagged). */
export async function recordPriorUse(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { answer?: unknown },
) {
  if (!priorUseSurveyOn()) throw new RoomError(404, "not_found", "Not available.");
  const answer = String(input.answer ?? "");
  if (!(PRIOR_USE as readonly string[]).includes(answer))
    throw new RoomError(400, "bad_answer", "Unknown answer.");
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    await requireHost(tx, room, getCred);
    if (room.phase !== "decided") throw new RoomError(409, "wrong_phase", "Nothing has been confirmed yet.");
    await tx`UPDATE app.decisions SET prior_use = ${answer} WHERE room_id = ${room.id}`;
    await bump(tx, room.id);
  });
}

export async function recordProviderClick(sql: Sql, invite: string, getCred: CredentialReader) {
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite, "share");
    const now = await dbNow(tx);
    assertOpen(room, now);
    const me = await requireMember(tx, room, getCred);
    if (room.phase !== "decided") throw new RoomError(409, "wrong_phase", "Nothing has been confirmed yet.");
    await record(tx, room, "provider_click", `${room.id}:${me.id}`, now, { memberId: me.id });
  });
}

const FOLLOWUP_REASONS = ["unavailable", "changed_mind", "couldnt_agree", "other"];

/** Host's optional answer to "Did you start it?". */
export async function recordFollowup(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { answer?: unknown; reason?: unknown },
) {
  const answer = String(input.answer ?? "");
  if (!["yes", "no", "later"].includes(answer)) throw new RoomError(400, "bad_answer", "Unknown answer.");
  const reason = input.reason == null ? null : String(input.reason);
  if (reason !== null && (answer !== "no" || !FOLLOWUP_REASONS.includes(reason))) {
    throw new RoomError(400, "bad_reason", "Unknown reason.");
  }
  await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    assertOpen(room, now);
    await requireHost(tx, room, getCred);
    if (room.phase !== "decided") throw new RoomError(409, "wrong_phase", "Nothing has been confirmed yet.");
    await tx`UPDATE app.decisions SET followup = ${answer}, followup_reason = ${reason}, followup_at = ${now}
             WHERE room_id = ${room.id}`;
    await record(tx, room, "playback_response", `${room.id}:${answer}:${reason ?? ""}`, now, {
      props: { answer, reason },
    });
    await bump(tx, room.id);
  });
}

/**
 * Starts a new room with the same settings. Members can do this once the room is decided or closed,
 * and guests can do it when the host has been gone for 90 seconds. Votes never carry over and nobody
 * is promoted inside the old room. If someone already started the next room, its invite is returned.
 */
export async function freshRoom(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  input: { joinKey?: unknown },
): Promise<{ invite: string; roomId: string; credential: string | null }> {
  const old = await sql.begin(async (tx) => {
    const room = await lockRoom(tx, invite);
    const now = await dbNow(tx);
    const me = await requireMember(tx, room, getCred);
    if (room.next_invite) return { existing: room.next_invite, room, me, now };
    const expired = now >= room.expires_at;
    const finished = expired || room.phase === "decided" || room.phase === "closed";
    if (!finished) {
      const [host] = await tx`SELECT last_active_at FROM app.members WHERE id = ${room.host_member_id}`;
      const hostAway = me.id !== room.host_member_id && now - (host.last_active_at as number) > HOST_AWAY_MS;
      if (!hostAway) throw new RoomError(409, "wrong_phase", "This room is still going.");
    }
    return { existing: null, room, me, now };
  });
  if (old.existing) return { invite: old.existing, roomId: "", credential: null };
  const created = await createRoom(sql, {
    label: old.me.label,
    settings: normalizeSettings(old.room.settings),
    joinKey: input.joinKey,
    inheritTraffic: old.room.traffic,
  });
  // Point the rest of the group at the new room (skipped once the old room has expired).
  await sql`UPDATE app.rooms SET next_invite = ${created.invite}, revision = revision + 1
            WHERE id = ${old.room.id} AND next_invite IS NULL AND expires_at > ${old.now}`;
  return created;
}

// ---------------------------------------------------------------------------
// Snapshot (what one browser is allowed to see)
// ---------------------------------------------------------------------------

export async function getSnapshot(
  sql: Sql,
  invite: string,
  getCred: CredentialReader,
  origin: string,
): Promise<RoomSnapshot> {
  const rooms = await sql`SELECT * FROM app.rooms WHERE invite_token = ${invite}`;
  if (rooms.length === 0) throw new RoomError(404, "not_found", "This link doesn't match a room.");
  const room = rooms[0] as unknown as RoomRow;
  const now = await dbNow(sql);
  const me = await findMember(sql, room, getCred);
  const isMember = me?.status === "active";
  if (me && me.status === "active" && now - me.last_active_at > ACTIVE_TOUCH_MS && now < room.expires_at) {
    await sql`UPDATE app.members SET last_active_at = ${now} WHERE id = ${me.id}`;
    me.last_active_at = now;
  }
  const expired = now >= room.expires_at;
  const phase = expired && room.phase !== "decided" ? "expired" : room.phase;
  const members = (await sql`
    SELECT * FROM app.members WHERE room_id = ${room.id} ORDER BY seat`) as unknown as MemberRow[];
  const host = members.find((m) => m.id === room.host_member_id)!;
  const round = await currentRound(sql, room);
  const ballots = round
    ? new Set(
        (await sql`SELECT member_id FROM app.ballots WHERE round_id = ${round.id}`).map((r) => r.member_id),
      )
    : new Set<string>();
  const inVoting = round && ["voting", "reveal", "recovery", "decided"].includes(room.phase);
  const catalog = getCatalog();

  const memberViews: MemberView[] = members
    .filter((m) => {
      if (inVoting && round) return round.roster.includes(m.id) && !round.excluded.includes(m.id);
      return m.status === "active";
    })
    .map((m) => ({
      id: m.id,
      label: m.label,
      seat: Number(m.seat),
      isHost: m.id === room.host_member_id,
      isMe: m.id === me?.id,
      progress: inVoting ? (ballots.has(m.id) ? "done" : "voting") : "joined",
      possiblyDisconnected: now - m.last_active_at > INACTIVE_MS,
    }));

  let joinBlocked: RoomSnapshot["joinBlocked"] = null;
  if (!isMember) {
    if (phase === "expired" || phase === "closed" || phase === "decided") joinBlocked = "finished";
    else if (phase !== "lobby") joinBlocked = "started";
    else if (members.filter((m) => m.status === "active").length >= MAX_MEMBERS) joinBlocked = "full";
  }

  const isHost = isMember && me!.id === room.host_member_id;
  const lastResult = round?.result ?? null;
  let decision: RoomSnapshot["decision"] = null;
  if (isMember && room.phase === "decided") {
    const [d] = await sql`SELECT * FROM app.decisions WHERE room_id = ${room.id}`;
    const movie = d.movie as Movie;
    decision = {
      movie,
      want: d.want,
      fine: d.fine,
      rosterSize: d.roster_size,
      everyoneOpen: d.everyone_open,
      followup: d.followup,
      followupReason: d.followup_reason,
      priorUse: isHost && priorUseSurveyOn() ? ((d.prior_use as string | null) ?? "unanswered") : null,
      watch: watchOptions(movie.availability, movie.title, now),
    };
  }

  return {
    serverNow: now,
    revision: room.revision,
    phase,
    createdAt: room.created_at,
    expiresAt: room.expires_at,
    demo: catalog.demo,
    servicesAvailable: hasServiceData(catalog, now),
    inviteUrl: `${origin}/r/${room.invite_token}`,
    hostLabel: host.label,
    me:
      me && me.status !== "withdrawn"
        ? { id: me.id, label: me.label, isHost: !!isHost, status: me.status }
        : null,
    joinBlocked,
    members: isMember || phase === "lobby" ? memberViews : [],
    maxMembers: MAX_MEMBERS,
    settings: normalizeSettings(room.settings),
    deckPreview:
      isHost && (phase === "lobby" || phase === "recovery")
        ? describeLimit(catalog.movies, room.settings, await previouslyShown(sql, room.id), now)
        : null,
    round:
      isMember && round && inVoting
        ? {
            number: round.number,
            movies: round.movies,
            rosterSize: round.roster.length - round.excluded.length,
            submittedCount: [...ballots].filter(
              (id) => round.roster.includes(id) && !round.excluded.includes(id),
            ).length,
            myChoices: await myChoices(sql, round.id, me!.id),
            mySubmitted: ballots.has(me!.id),
            inRoster: round.roster.includes(me!.id) && !round.excluded.includes(me!.id),
          }
        : null,
    result:
      isMember && lastResult && (room.phase === "reveal" || room.phase === "decided") && round
        ? { ...lastResult, roundNumber: round.number }
        : null,
    recovery:
      isMember && room.phase === "recovery" && phase !== "expired"
        ? {
            reason: room.recovery_reason ?? "no_match",
            freshDeckAvailable: room.rounds_since_filter_change < 2,
            vetoedCount: lastResult?.vetoedCount ?? 0,
            seenCount: lastResult?.seenCount ?? 0,
            deckSize: lastResult?.deckSize ?? 0,
            seenAffected: lastResult?.seenAffected ?? lastResult?.seenCount ?? 0,
            rescueAvailable:
              room.rounds_since_filter_change < 2 &&
              rescueWorthy(lastResult) &&
              eligibleMovies(catalog.movies, room.settings, await previouslyShown(sql, room.id), now)
                .length >= MIN_DECK,
          }
        : null,
    decision,
    hostAway: isMember && !isHost && now - host.last_active_at > HOST_AWAY_MS,
    nextInvite: isMember ? room.next_invite : null,
    removedNotice: me?.status === "removed",
  };
}

// ---------------------------------------------------------------------------
// Return to room (home page)
// ---------------------------------------------------------------------------

/**
 * Finds the most recent unexpired room this browser already belongs to, using only the existing
 * per-room credential cookies. No new identifiers: a browser that never joined a room has none.
 * Returns the invite token for a server-side redirect; it is never rendered on the home page.
 */
export async function activeRoomFor(sql: Sql, creds: { roomId: string; credential: string }[]) {
  const valid = creds.filter((c) => /^[0-9a-f-]{36}$/.test(c.roomId)).slice(0, 20);
  if (!valid.length) return null;
  const now = await dbNow(sql);
  const rows = await sql`
    SELECT r.invite_token, r.created_at FROM app.members m JOIN app.rooms r ON r.id = m.room_id
    WHERE m.room_id || ':' || m.credential_digest IN ${sql(valid.map((c) => `${c.roomId}:${digest(c.credential)}`))}
      AND m.status = 'active' AND r.expires_at > ${now} AND r.phase NOT IN ('closed')
    ORDER BY r.created_at DESC LIMIT 1`;
  return rows.length ? (rows[0].invite_token as string) : null;
}
