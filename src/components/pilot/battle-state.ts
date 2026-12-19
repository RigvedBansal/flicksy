"use client";

import { MATCHES, replay, type Action, type MatchId } from "@/lib/bracket";
import { FIELD_SIZE, FILM_ID_RE, type FieldFilm, type Origin, type Playback } from "@/lib/pilot";
import type { RoomSettings } from "@/lib/types";
import { newBase, validBase, validFilm, validIds, validPlayback, type SessionBase } from "./session";

/** One spot in the field while it is being built. */
export interface Spot {
  id: string;
  title: string;
  year: number | null;
  language: string | null;
  runtime: number | null;
  poster: string | null;
  origin: Origin;
  /** Clashes with the current settings, in plain words. */
  conflicts: string[];
  /** The operator chose to keep it despite the clashes. Reset when the settings change. */
  kept: boolean;
}

export interface Game {
  seed: string;
  /** The eight films in bracket order, frozen at Start. */
  field: FieldFilm[];
  log: Action[];
}

export interface BattleSnap extends SessionBase {
  kind: "battle";
  spots: (Spot | null)[];
  /** Wildcards the operator removed: never dealt again this session. */
  dismissed: string[];
  n: number;
  game: Game | null;
  /** Counted transitions, so a reload never reports one twice from this tab. */
  sent: { start?: boolean; first?: boolean; end?: boolean };
  outcome: "confirmed" | "fun" | null;
  playback: Playback | null;
}

export function newBattle(settings: RoomSettings, replayed: boolean): BattleSnap {
  return {
    ...newBase(settings, replayed),
    kind: "battle",
    spots: new Array(FIELD_SIZE).fill(null),
    dismissed: [],
    n: 0,
    game: null,
    sent: {},
    outcome: null,
    playback: null,
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const ACTION_TYPES = new Set(["pick", "coin", "out", "send", "drop"]);

function validSpot(x: unknown): x is Spot {
  return (
    isObj(x) &&
    typeof x.id === "string" &&
    FILM_ID_RE.test(x.id) &&
    typeof x.title === "string" &&
    (x.origin === "nominee" || x.origin === "wildcard") &&
    Array.isArray(x.conflicts) &&
    x.conflicts.every((c) => typeof c === "string") &&
    typeof x.kept === "boolean"
  );
}

function validAction(x: unknown): x is Action {
  return (
    isObj(x) &&
    typeof x.t === "string" &&
    ACTION_TYPES.has(x.t) &&
    (MATCHES as readonly string[]).includes(x.m as string) &&
    (x.side === undefined || x.side === 0 || x.side === 1)
  );
}

/**
 * A restored snapshot, or null. Everything is checked: shape, expiry, eight distinct films, and a game
 * log that replays cleanly from the frozen field. Anything else is dropped rather than half-restored.
 */
export function validBattle(x: unknown): BattleSnap | null {
  const base = validBase(x);
  if (!base) return null;
  const s = x as Record<string, unknown>;
  if (s.kind !== "battle" || !Array.isArray(s.spots) || s.spots.length !== FIELD_SIZE) return null;
  if (!s.spots.every((p) => p === null || validSpot(p))) return null;
  const ids = (s.spots as (Spot | null)[]).filter(Boolean).map((p) => p!.id);
  if (new Set(ids).size !== ids.length) return null;
  if (!validIds(s.dismissed, 500) || typeof s.n !== "number" || !validPlayback(s.playback)) return null;
  let game: Game | null = null;
  if (s.game !== null) {
    const g = s.game as Record<string, unknown>;
    if (!isObj(g) || typeof g.seed !== "string" || !Array.isArray(g.field) || !Array.isArray(g.log))
      return null;
    if (
      g.field.length !== FIELD_SIZE ||
      !g.field.every((f) => validFilm(f) && isObj(f) && (f.origin === "nominee" || f.origin === "wildcard"))
    )
      return null;
    const field = g.field as FieldFilm[];
    if (new Set(field.map((f) => f.id)).size !== FIELD_SIZE) return null;
    if (g.log.length > 40 || !g.log.every(validAction)) return null;
    const log = g.log as Action[];
    if (
      replay(
        field.map((f) => f.id),
        g.seed,
        log,
      ).accepted.length !== log.length
    )
      return null;
    game = { seed: g.seed, field, log };
  }
  const outcome = s.outcome === "confirmed" || s.outcome === "fun" ? s.outcome : null;
  if (outcome && !game) return null;
  const sent = isObj(s.sent) ? (s.sent as BattleSnap["sent"]) : {};
  return {
    ...base,
    kind: "battle",
    spots: s.spots as (Spot | null)[],
    dismissed: s.dismissed as string[],
    n: s.n,
    game,
    sent: { start: sent.start === true, first: sent.first === true, end: sent.end === true },
    outcome,
    playback: (s.playback as Playback | null) ?? null,
  };
}

export const ROUND_OF: Record<MatchId, string> = {
  qf1: "Quarter-final",
  qf2: "Quarter-final",
  qf3: "Quarter-final",
  qf4: "Quarter-final",
  sf1: "Semi-final",
  sf2: "Semi-final",
  final: "Final",
};
