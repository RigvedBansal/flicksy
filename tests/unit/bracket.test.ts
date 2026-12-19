import { describe, expect, it } from "vitest";
import {
  coinSide,
  matchLabel,
  MATCHES,
  pathOf,
  replay,
  seededOrder,
  tryAction,
  type Action,
} from "@/lib/bracket";

// Movie Battle's bracket (D-024). Films are plain letters in bracket order: A–B, C–D, E–F, G–H.
const FIELD = ["A", "B", "C", "D", "E", "F", "G", "H"];
const SEED = "test-seed";
const play = (log: Action[]) => replay(FIELD, SEED, log);

/** Applies actions one at a time like the screen does, failing loudly if one doesn't fit. */
function run(actions: Action[]): Action[] {
  let log: Action[] = [];
  for (const a of actions) {
    const next = tryAction(FIELD, SEED, log, a);
    if (!next) throw new Error(`refused: ${JSON.stringify(a)}`);
    log = next;
  }
  return log;
}

// The brief's fixed draw: A>B, D>C, E>F, H>G, then D>A, H>E, then H>D.
const BRIEF: Action[] = [
  { t: "pick", m: "qf1", side: 0 },
  { t: "pick", m: "qf2", side: 1 },
  { t: "pick", m: "qf3", side: 0 },
  { t: "pick", m: "qf4", side: 1 },
  { t: "pick", m: "sf1", side: 1 },
  { t: "pick", m: "sf2", side: 1 },
  { t: "pick", m: "final", side: 1 },
];

describe("Movie Battle bracket", () => {
  it("plays the brief's fixed A–H draw: seven decisions, champion H", () => {
    const log = run(BRIEF);
    const { bracket: b } = play(log);
    expect(b.decisions).toBe(7);
    expect(b.champion).toBe("H");
    expect(b.current).toBeNull();
    expect(b.matches.sf1.sides).toEqual(["A", "D"]);
    expect(b.matches.sf2.sides).toEqual(["E", "H"]);
    expect(b.matches.final.sides).toEqual(["D", "H"]);
    expect(pathOf(b, "H").map((p) => [p.match, p.how, p.opponent])).toEqual([
      ["qf4", "pick", "G"],
      ["sf2", "pick", "E"],
      ["final", "pick", "D"],
    ]);
  });

  it("rebuilds the same bracket from the log at the semi-final and after the final (reload)", () => {
    const atSemi = BRIEF.slice(0, 5);
    const a = play(atSemi).bracket;
    const b = play(JSON.parse(JSON.stringify(atSemi))).bracket;
    expect(b).toEqual(a);
    expect(a.current).toBe("sf2");
    expect(a.decisions).toBe(5);
    expect(play(JSON.parse(JSON.stringify(BRIEF))).bracket).toEqual(play(BRIEF).bracket);
  });

  it("plays one match at a time, in order, and labels progress", () => {
    const order: string[] = [];
    let log: Action[] = [];
    for (const a of BRIEF) {
      const { bracket } = play(log);
      order.push(matchLabel(bracket.matches[bracket.current!]));
      log = tryAction(FIELD, SEED, log, a)!;
    }
    expect(order).toEqual([
      "Quarter-final 1 of 4",
      "Quarter-final 2 of 4",
      "Quarter-final 3 of 4",
      "Quarter-final 4 of 4",
      "Semi-final 1 of 2",
      "Semi-final 2 of 2",
      "The final",
    ]);
  });

  it("ignores a double tap, a stale tab's action and a malformed action", () => {
    const log = run([BRIEF[0]]);
    expect(tryAction(FIELD, SEED, log, BRIEF[0])).toBeNull(); // the same tap again
    expect(tryAction(FIELD, SEED, log, { t: "pick", m: "sf1", side: 0 })).toBeNull(); // not current yet
    expect(tryAction(FIELD, SEED, log, { t: "send", m: "qf2" })).toBeNull(); // nothing to send
    expect(tryAction(FIELD, SEED, log, { t: "pick", m: "qf2", side: 2 } as never)).toBeNull();
    expect(tryAction(FIELD, SEED, log, null as never)).toBeNull();
    const r = replay(FIELD, SEED, [...log, BRIEF[0], BRIEF[0]]);
    expect(r.accepted).toHaveLength(1);
    expect(r.bracket.decisions).toBe(1);
  });

  it("Undo is the previous log: every consequence downstream goes with it", () => {
    const full = run(BRIEF);
    for (let i = full.length; i > 0; i--) {
      const undone = play(full.slice(0, i - 1)).bracket;
      const fresh = play(full.slice(0, i - 1)).bracket;
      expect(undone).toEqual(fresh);
      expect(undone.decisions).toBe(i - 1);
    }
    // Changing a quarter-final after undo changes who reaches the semi-final.
    const changed = run([BRIEF[0], { t: "pick", m: "qf2", side: 0 }]);
    expect(play(changed).bracket.matches.sf1.sides).toEqual(["A", "C"]);
  });

  it("a coin flip is fixed per pairing: replay and Undo can't reroll it", () => {
    const log = run([{ t: "coin", m: "qf1" }]);
    const first = play(log).bracket.matches.qf1;
    expect(first.how).toBe("coin");
    expect(first.winner).toBe(FIELD[first.coin!]);
    // Undo, flip again: same result. A reload (replay) too.
    const again = run([{ t: "coin", m: "qf1" }]);
    expect(play(again).bracket.matches.qf1.winner).toBe(first.winner);
    expect(coinSide(SEED, "qf1", "A", "B")).toBe(first.coin);
    // Across many seeds the coin lands on both sides about evenly.
    let heads = 0;
    for (let i = 0; i < 2000; i++) heads += coinSide(`seed-${i}`, "qf1", "A", "B");
    expect(heads).toBeGreaterThan(900);
    expect(heads).toBeLessThan(1100);
  });

  it("ruling out one side waits for the group before the other goes through", () => {
    const log = run([{ t: "out", m: "qf1", side: 0 }]);
    const m = play(log).bracket.matches.qf1;
    expect(m.status).toBe("lone");
    expect(play(log).bracket.current).toBe("qf1");
    expect(play(log).bracket.decisions).toBe(0);
    expect(tryAction(FIELD, SEED, log, { t: "pick", m: "qf1", side: 1 })).toBeNull();
    const sent = run([
      { t: "out", m: "qf1", side: 0 },
      { t: "send", m: "qf1" },
    ]);
    const b = play(sent).bracket;
    expect(b.matches.qf1).toMatchObject({ winner: "B", how: "walkover", status: "done" });
    expect(b.ruledOut).toEqual(["A"]);
    expect(b.decisions).toBe(1);
  });

  it("both ruled out leaves the branch empty; a lone film later waits for confirmation", () => {
    const log = run([
      { t: "out", m: "qf1", side: 0 },
      { t: "drop", m: "qf1" },
      { t: "pick", m: "qf2", side: 1 },
      { t: "pick", m: "qf3", side: 0 },
      { t: "pick", m: "qf4", side: 0 },
    ]);
    const b = play(log).bracket;
    expect(b.matches.qf1).toMatchObject({ winner: null, how: "dropped" });
    expect(b.ruledOut).toEqual(["A", "B"]);
    expect(b.current).toBe("sf1");
    expect(b.matches.sf1).toMatchObject({ status: "lone", sides: [null, "D"] });
    const sent = run([...log, { t: "send", m: "sf1" }]);
    expect(play(sent).bracket.matches.sf1).toMatchObject({ winner: "D", how: "bye" });
    // Nothing is revived to fill the hole.
    for (const id of MATCHES) {
      const sides = play(sent).bracket.matches[id].sides;
      expect(sides.includes("A") && id !== "qf1").toBe(false);
      expect(sides.includes("B") && id !== "qf1").toBe(false);
    }
  });

  it("an entire empty half skips its semi-final and the other side's winner needs a yes", () => {
    const log = run([
      { t: "out", m: "qf1", side: 0 },
      { t: "drop", m: "qf1" },
      { t: "out", m: "qf2", side: 1 },
      { t: "drop", m: "qf2" },
      { t: "pick", m: "qf3", side: 1 },
      { t: "pick", m: "qf4", side: 0 },
      { t: "pick", m: "sf2", side: 0 },
    ]);
    const b = play(log).bracket;
    expect(b.matches.sf1).toMatchObject({ status: "skipped", winner: null });
    expect(b.current).toBe("final");
    expect(b.matches.final).toMatchObject({ status: "lone", sides: [null, "F"] });
    const done = play(run([...log, { t: "send", m: "final" }])).bracket;
    expect(done.champion).toBe("F");
    expect(done.decisions).toBe(6); // four quarter-finals, one semi-final, the final
    expect(pathOf(done, "F").map((p) => p.how)).toEqual(["pick", "pick", "bye"]);
  });

  it("every film ruled out: nothing lands, and the game is over", () => {
    const all: Action[] = [];
    for (const m of ["qf1", "qf2", "qf3", "qf4"] as const) {
      all.push({ t: "out", m, side: 0 }, { t: "drop", m });
    }
    const b = play(run(all)).bracket;
    expect(b.champion).toBeNull();
    expect(b.current).toBeNull();
    expect(b.decisions).toBe(4);
    expect(b.ruledOut).toHaveLength(8);
    expect(b.matches.final.status).toBe("skipped");
  });

  it("a lone finalist can be ruled out too: nothing lands", () => {
    const log = run([
      { t: "pick", m: "qf1", side: 0 },
      { t: "pick", m: "qf2", side: 0 },
      { t: "pick", m: "qf3", side: 0 },
      { t: "pick", m: "qf4", side: 0 },
      { t: "pick", m: "sf1", side: 0 },
      { t: "pick", m: "sf2", side: 0 },
      { t: "out", m: "final", side: 0 },
      { t: "drop", m: "final" },
    ]);
    const b = play(log).bracket;
    expect(b.champion).toBeNull();
    expect(b.decisions).toBe(7);
  });

  it("shuffles fairly and reproducibly from the seed", () => {
    const o = seededOrder(8, "abc");
    expect([...o].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(seededOrder(8, "abc")).toEqual(o);
    expect(seededOrder(8, "abd")).not.toEqual(o);
    // Over many seeds each film lands in each position about equally often.
    const counts = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const N = 8000;
    for (let i = 0; i < N; i++) seededOrder(8, `s${i}`).forEach((film, pos) => counts[film][pos]++);
    for (const row of counts) for (const c of row) expect(Math.abs(c - N / 8)).toBeLessThan(N / 8 / 5);
  });
});
