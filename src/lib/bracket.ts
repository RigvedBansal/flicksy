/**
 * Movie Battle's bracket (DECISIONS.md D-024): a small, pure, deterministic reducer.
 *
 * Eight films in a frozen order play four quarter-finals, two semi-finals and a final. The state is never
 * stored, only rebuilt: `replay(field, seed, log)`. So Undo is "drop the last action", a reload rebuilds
 * exactly the same bracket, and an action for a match that is no longer the current one (a double tap,
 * a stale tab, a late event) is refused instead of advancing a second time.
 *
 * The group decides every match: a pick, a coin flip they asked for, or a rule-out. Ruling a film out
 * leaves the other one waiting for an explicit "send it through" or "rule it out too". A branch where
 * both films went is empty, later rounds skip a pairing of two empty branches, and a film facing an
 * empty branch also waits for the group. Nothing is ever revived to fill a hole.
 */

export const MATCHES = ["qf1", "qf2", "qf3", "qf4", "sf1", "sf2", "final"] as const;
export type MatchId = (typeof MATCHES)[number];
export type Side = 0 | 1;

export type Action =
  | { t: "pick"; m: MatchId; side: Side }
  | { t: "coin"; m: MatchId }
  | { t: "out"; m: MatchId; side: Side }
  | { t: "send"; m: MatchId }
  | { t: "drop"; m: MatchId };

/** A side of a match: a film id, null for an empty branch, undefined while its feeder is undecided. */
export type Slot = string | null | undefined;

export interface Match {
  id: MatchId;
  round: 0 | 1 | 2;
  /** Position within its round, from 0. */
  index: number;
  sides: [Slot, Slot];
  /** waiting: a feeder is undecided. open: two films. lone: one film, one gap. skipped: two gaps. */
  status: "waiting" | "open" | "lone" | "done" | "skipped";
  /** Ruled out in this match. */
  out: [boolean, boolean];
  /** The film that went through, null when nothing did. Undefined until decided. */
  winner: Slot;
  how: "pick" | "coin" | "walkover" | "bye" | "dropped" | "skipped" | null;
  /** The side the coin chose, when the group flipped. */
  coin: Side | null;
}

export interface Bracket {
  matches: Record<MatchId, Match>;
  /** The match waiting for the group, or null when the game is over. */
  current: MatchId | null;
  /** The champion's id, null when nothing survived, undefined while playing. */
  champion: Slot;
  /** Matches the group resolved. Skipped pairings don't count. Seven in a game without skips. */
  decisions: number;
  /** Every film ruled out this game, in order. */
  ruledOut: string[];
}

const FEEDS: Record<MatchId, [number | MatchId, number | MatchId]> = {
  qf1: [0, 1],
  qf2: [2, 3],
  qf3: [4, 5],
  qf4: [6, 7],
  sf1: ["qf1", "qf2"],
  sf2: ["qf3", "qf4"],
  final: ["sf1", "sf2"],
};
const ROUND: Record<MatchId, [0 | 1 | 2, number]> = {
  qf1: [0, 0],
  qf2: [0, 1],
  qf3: [0, 2],
  qf4: [0, 3],
  sf1: [1, 0],
  sf2: [1, 1],
  final: [2, 0],
};

/** FNV-1a with an avalanche finish: a stable 32-bit hash for seeds. */
export function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The coin for one pairing: fixed by the game seed and the two films, so Undo or a reload can't reroll it. */
export const coinSide = (seed: string, m: MatchId, a: string, b: string): Side =>
  (hash32(`${seed}|coin|${m}|${a}|${b}`) & 1) as Side;

/** A fair Fisher–Yates order of n positions, fixed by the seed. */
export function seededOrder(n: number, seed: string): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor((hash32(`${seed}|order|${i}`) / 4294967296) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function fresh(field: readonly string[]): Bracket {
  const matches = {} as Record<MatchId, Match>;
  for (const id of MATCHES) {
    const [round, index] = ROUND[id];
    const [a, b] = FEEDS[id];
    const sides: [Slot, Slot] = [
      typeof a === "number" ? field[a] : undefined,
      typeof b === "number" ? field[b] : undefined,
    ];
    matches[id] = {
      id,
      round,
      index,
      sides,
      status: round === 0 ? "open" : "waiting",
      out: [false, false],
      winner: undefined,
      how: null,
      coin: null,
    };
  }
  return { matches, current: "qf1", champion: undefined, decisions: 0, ruledOut: [] };
}

/** Fills downstream sides, skips double gaps, and finds the next match for the group. */
function settle(b: Bracket) {
  for (const id of MATCHES) {
    const m = b.matches[id];
    if (m.round > 0 && m.status === "waiting") {
      const [fa, fb] = FEEDS[id] as [MatchId, MatchId];
      m.sides = [b.matches[fa].winner, b.matches[fb].winner];
      if (m.sides[0] !== undefined && m.sides[1] !== undefined) {
        const films = m.sides.filter((x) => x !== null).length;
        if (films === 2) m.status = "open";
        else if (films === 1) m.status = "lone";
        else {
          m.status = "skipped";
          m.winner = null;
          m.how = "skipped";
        }
      }
    }
  }
  b.current =
    MATCHES.find((id) => b.matches[id].status === "open" || b.matches[id].status === "lone") ?? null;
  const final = b.matches.final;
  b.champion = final.status === "done" || final.status === "skipped" ? final.winner : undefined;
}

const loneSide = (m: Match): Side => (m.sides[0] !== null && !m.out[0] ? 0 : 1);

/** Applies one action, or returns false when it doesn't fit the current match (and changes nothing). */
function step(b: Bracket, a: Action, seed: string): boolean {
  if (!a || typeof a !== "object" || b.current === null || a.m !== b.current) return false;
  const m = b.matches[a.m];
  const done = (winner: string | null, how: Match["how"]) => {
    m.winner = winner;
    m.how = how;
    m.status = "done";
    b.decisions++;
  };
  if (m.status === "open") {
    const [x, y] = m.sides as [string, string];
    if (a.t === "pick" && (a.side === 0 || a.side === 1)) done(m.sides[a.side] as string, "pick");
    else if (a.t === "coin") {
      m.coin = coinSide(seed, m.id, x, y);
      done(m.sides[m.coin] as string, "coin");
    } else if (a.t === "out" && (a.side === 0 || a.side === 1)) {
      m.out[a.side] = true;
      b.ruledOut.push(m.sides[a.side] as string);
      m.status = "lone";
    } else return false;
  } else if (m.status === "lone") {
    const side = loneSide(m);
    const film = m.sides[side] as string;
    if (a.t === "send") done(film, m.out[0] || m.out[1] ? "walkover" : "bye");
    else if (a.t === "drop") {
      m.out[side] = true;
      b.ruledOut.push(film);
      done(null, "dropped");
    } else return false;
  } else return false;
  settle(b);
  return true;
}

export interface Replayed {
  bracket: Bracket;
  /** The actions that applied, in order. Shorter than the log when some didn't fit. */
  accepted: Action[];
}

/** Rebuilds the bracket from the frozen field and the group's actions. Pure. */
export function replay(field: readonly string[], seed: string, log: readonly Action[]): Replayed {
  const b = fresh(field);
  const accepted: Action[] = [];
  for (const a of log) if (step(b, a, seed)) accepted.push(a);
  return { bracket: b, accepted };
}

/** The action log after `a`, or null when `a` doesn't apply (so a double tap changes nothing). */
export function tryAction(
  field: readonly string[],
  seed: string,
  log: readonly Action[],
  a: Action,
): Action[] | null {
  const next = [...log, a];
  return replay(field, seed, next).accepted.length === next.length ? next : null;
}

export const ROUND_NAMES = ["quarter-final", "semi-final", "final"] as const;

/** "Quarter-final 2 of 4", "Semi-final 1 of 2", "The final". */
export function matchLabel(m: Pick<Match, "round" | "index">): string {
  if (m.round === 2) return "The final";
  return m.round === 0 ? `Quarter-final ${m.index + 1} of 4` : `Semi-final ${m.index + 1} of 2`;
}

export interface PathStep {
  match: MatchId;
  round: 0 | 1 | 2;
  how: Exclude<Match["how"], null | "dropped" | "skipped">;
  /** The opponent's id, or null when there was none. */
  opponent: string | null;
}

/** How the champion got through, match by match. Only what actually happened. */
export function pathOf(b: Bracket, film: string): PathStep[] {
  const out: PathStep[] = [];
  for (const id of MATCHES) {
    const m = b.matches[id];
    if (m.status !== "done" || m.winner !== film) continue;
    const mine: Side = m.sides[0] === film ? 0 : 1;
    const other = m.sides[mine === 0 ? 1 : 0];
    out.push({
      match: id,
      round: m.round,
      how: m.how as PathStep["how"],
      opponent: typeof other === "string" ? other : null,
    });
  }
  return out;
}
