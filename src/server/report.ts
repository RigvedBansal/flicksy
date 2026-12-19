import type postgres from "postgres";

/** A measured share, always with its numerator and denominator so nobody quotes a bare percentage. */
export interface Ratio {
  n: number;
  of: number;
  pct: number | null;
}
const ratio = (n: number, of: number): Ratio => ({
  n,
  of,
  pct: of ? Math.round((n / of) * 1000) / 10 : null,
});

export interface Report {
  traffic: string[];
  from: number;
  to: number;
  roomsCreated: number;
  roomsStartedVoting: Ratio;
  roomsDecided: Ratio;
  decidedInUnder3Min: Ratio;
  medianMinutesToDecision: number | null;
  decidedInFirstRound: Ratio;
  roundsStarted: number;
  retries: number;
  noMatchRounds: Ratio;
  everyoneOpenDecisions: Ratio;
  pickedFirstRecommendation: Ratio;
  guestsJoined: number;
  medianGroupSize: number | null;
  guestsExcluded: number;
  providerClicks: number;
  playbackYes: Ratio;
  roomsAbandoned: Ratio;
  /** First completed ballot per person per room in a multiplayer round (D: VISION.md activation). */
  activatedPeople: number;
  activationNote: string;
  /** Primary outcome (Flicksy-Next.md §6): confirmed within 180 s of room creation, of rooms that voted. */
  confirmedWithin180s: Ratio;
  medianSecondsToFirstGuest: number | null;
  /** Completed first rounds, by group size: "2", "3-4", "5-6", plus "all". */
  firstRounds: Record<string, FirstRoundStats>;
  deckPolicies: Record<string, number>;
  deckFallbackRounds: number;
  rescueRounds: Ratio;
  rescueRoundsDecided: Ratio;
  /** One answer per confirmed room; "unknown" = no answer. */
  playback: { yes: number; no: number; later: number; unknown: number; noReasons: Record<string, number> };
}

export interface FirstRoundStats {
  rounds: number;
  /** Titles blocked by Seen only or by Seen and No, over cards dealt. */
  seenAffected: Ratio;
  /** Rounds with at least one eligible film that someone wanted. */
  enthusiastic: Ratio;
  /** No-match rounds with a Seen-only title and no eligible title (diagnostic only). */
  recoverableWithoutSeen: Ratio;
  noMatch: Ratio;
}

const sizeBucket = (n: number) => (n <= 2 ? "2" : n <= 4 ? "3-4" : "5-6");

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Summary from measurement events only (room data is deleted 24 h after expiry).
 * Rooms are attributed to the window by their `room_created` time.
 */
export async function buildReport(
  sql: postgres.Sql,
  opts: { traffic: string[]; from: number; to: number },
): Promise<Report> {
  const rows = await sql`
    WITH rooms AS (
      SELECT room_ref FROM app.events
      WHERE type = 'room_created' AND traffic IN ${sql(opts.traffic)} AND at >= ${opts.from} AND at < ${opts.to}
    )
    SELECT e.type, e.room_ref, e.member_ref, e.props, e.at FROM app.events e JOIN rooms r USING (room_ref)`;
  const by = (t: string) => rows.filter((r) => r.type === t);
  const props = (r: (typeof rows)[number]) => r.props as Record<string, unknown>;
  const roomsOf = (t: string) => new Set(by(t).map((r) => r.room_ref as string));

  const created = roomsOf("room_created").size;
  const started = roomsOf("round_started");
  const confirmed = by("confirmed");
  const minutes = confirmed.map((r) => Number(props(r).msSinceCreated) / 60_000);
  const finishedRounds = by("reveal").length + by("no_match").length;
  const roundStarts = by("round_started");
  const playback = by("playback_response");
  // One answer per room: a definite yes or no outranks "later" (the app allows later → yes/no only).
  const rank: Record<string, number> = { later: 0, no: 1, yes: 2 };
  const lastAnswer = new Map<string, string>();
  for (const r of playback) {
    const a = String(props(r).answer);
    const prev = lastAnswer.get(r.room_ref);
    if (prev === undefined || rank[a] > rank[prev]) lastAnswer.set(r.room_ref, a);
  }
  const expired = by("expired");
  const activated = new Set(
    by("ballot_submitted")
      .filter((r) => Number(props(r).groupSize) >= 2)
      .map((r) => `${r.room_ref}:${r.member_ref}`),
  );

  // First completed rounds, classified per dealt film at reveal (aggregate counts only).
  const firstDone = [...by("reveal"), ...by("no_match")].filter((r) => Number(props(r).round) === 1);
  const firstRounds: Record<string, FirstRoundStats> = {};
  for (const key of ["all", "2", "3-4", "5-6"]) {
    const rs = firstDone.filter((r) => key === "all" || sizeBucket(Number(props(r).groupSize)) === key);
    const num = (r: (typeof rows)[number], k: string) => Number(props(r)[k] ?? 0);
    const nm = rs.filter((r) => r.type === "no_match");
    firstRounds[key] = {
      rounds: rs.length,
      seenAffected: ratio(
        rs.reduce((a, r) => a + num(r, "seenOnly") + num(r, "bothBlocked"), 0),
        rs.reduce((a, r) => a + num(r, "deckSize"), 0),
      ),
      enthusiastic: ratio(rs.filter((r) => num(r, "wantEligible") > 0).length, rs.length),
      recoverableWithoutSeen: ratio(
        nm.filter((r) => num(r, "seenOnly") > 0 && num(r, "allFine") + num(r, "wantEligible") === 0).length,
        nm.length,
      ),
      noMatch: ratio(nm.length, rs.length),
    };
  }

  // Time from room creation to the first guest's explicit Join.
  const createdAt = new Map(by("room_created").map((r) => [r.room_ref as string, Number(r.at)]));
  const firstGuest = new Map<string, number>();
  for (const r of by("joined")) {
    if (props(r).host !== false) continue;
    const t = Number(r.at);
    const prev = firstGuest.get(r.room_ref);
    if (prev === undefined || t < prev) firstGuest.set(r.room_ref, t);
  }
  const guestSecs = [...firstGuest].map(([room, t]) => (t - (createdAt.get(room) ?? t)) / 1000);

  const deckPolicies: Record<string, number> = {};
  for (const r of roundStarts) {
    const k = String(props(r).deckPolicy ?? "a");
    deckPolicies[k] = (deckPolicies[k] ?? 0) + 1;
  }
  const rescueStarts = roundStarts.filter((r) => props(r).rescue === true);
  const rescueRounds = new Set(rescueStarts.map((r) => `${r.room_ref}:${props(r).round}`));
  const confirmedRooms = new Set(confirmed.map((r) => r.room_ref as string));
  const noReasons: Record<string, number> = {};
  const reasonOf = new Map<string, string>();
  for (const r of playback)
    if (props(r).answer === "no" && props(r).reason) reasonOf.set(r.room_ref, String(props(r).reason));
  for (const [room, a] of lastAnswer) {
    if (a === "no") {
      const k = reasonOf.get(room) ?? "none given";
      noReasons[k] = (noReasons[k] ?? 0) + 1;
    }
  }
  const answers = [...confirmedRooms].map((room) => lastAnswer.get(room) ?? "unknown");
  const countA = (a: string) => answers.filter((x) => x === a).length;

  return {
    traffic: opts.traffic,
    from: opts.from,
    to: opts.to,
    roomsCreated: created,
    roomsStartedVoting: ratio(started.size, created),
    roomsDecided: ratio(confirmed.length, started.size),
    decidedInUnder3Min: ratio(minutes.filter((m) => m < 3).length, confirmed.length),
    medianMinutesToDecision: median(minutes) === null ? null : Math.round(median(minutes)! * 10) / 10,
    decidedInFirstRound: ratio(
      confirmed.filter((r) => Number(props(r).round) === 1).length,
      confirmed.length,
    ),
    roundsStarted: roundStarts.length,
    retries: by("retry").length,
    noMatchRounds: ratio(by("no_match").length, finishedRounds),
    everyoneOpenDecisions: ratio(
      confirmed.filter((r) => props(r).everyoneOpen === true).length,
      confirmed.length,
    ),
    pickedFirstRecommendation: ratio(
      confirmed.filter((r) => Number(props(r).rank) === 1).length,
      confirmed.length,
    ),
    guestsJoined: by("joined").filter((r) => props(r).host === false).length,
    medianGroupSize: median(roundStarts.map((r) => Number(props(r).groupSize))),
    guestsExcluded: by("guest_excluded").length,
    providerClicks: by("provider_click").length,
    playbackYes: ratio([...lastAnswer.values()].filter((a) => a === "yes").length, lastAnswer.size),
    roomsAbandoned: ratio(expired.filter((r) => props(r).abandoned === true).length, expired.length),
    activatedPeople: activated.size,
    activationNote:
      "Approximate. Counted once per person per room: the same person in two rooms counts twice, because there is no cross-room identifier yet.",
    confirmedWithin180s: ratio(
      confirmed.filter((r) => Number(props(r).msSinceCreated) <= 180_000).length,
      started.size,
    ),
    medianSecondsToFirstGuest: median(guestSecs) === null ? null : Math.round(median(guestSecs)!),
    firstRounds,
    deckPolicies,
    deckFallbackRounds: roundStarts.filter((r) => props(r).deckFallback === true).length,
    rescueRounds: ratio(rescueRounds.size, by("retry").length),
    rescueRoundsDecided: ratio(
      confirmed.filter((r) => rescueRounds.has(`${r.room_ref}:${props(r).round}`)).length,
      rescueRounds.size,
    ),
    playback: {
      yes: countA("yes"),
      no: countA("no"),
      later: countA("later"),
      unknown: countA("unknown"),
      noReasons,
    },
  };
}

export function formatReport(r: Report): string {
  const p = (x: Ratio) => `${x.n} of ${x.of}${x.pct === null ? "" : ` (${x.pct}%)`}`;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return [
    `Flicksy report · ${day(r.from)} to ${day(r.to)} · traffic: ${r.traffic.join(", ")}`,
    ``,
    `Rooms created                      ${r.roomsCreated}`,
    `  started voting                   ${p(r.roomsStartedVoting)}`,
    `  decided (of those voting)        ${p(r.roomsDecided)}`,
    `  decided in under 3 minutes       ${p(r.decidedInUnder3Min)}`,
    `  median minutes to decision       ${r.medianMinutesToDecision ?? "-"}`,
    `  decided in the first round       ${p(r.decidedInFirstRound)}`,
    `  abandoned (of expired rooms)     ${p(r.roomsAbandoned)}`,
    `Rounds started                     ${r.roundsStarted}  (retries ${r.retries})`,
    `  ended with no match              ${p(r.noMatchRounds)}`,
    `Decisions where everyone was only open ("Fine")  ${p(r.everyoneOpenDecisions)}`,
    `Decisions on the first recommendation            ${p(r.pickedFirstRecommendation)}`,
    `Guests joined ${r.guestsJoined} · median group ${r.medianGroupSize ?? "-"} · excluded ${r.guestsExcluded}`,
    `Provider clicks ${r.providerClicks} · "Did you start it?" yes ${p(r.playbackYes)}`,
    `Activated people ${r.activatedPeople}  (${r.activationNote})`,
    ``,
    `PRIMARY: confirmed within 180 s of room creation, of rooms that voted   ${p(r.confirmedWithin180s)}`,
    `Median seconds to the first guest joining   ${r.medianSecondsToFirstGuest ?? "-"}`,
    ``,
    `Completed first rounds (aggregate classes; diagnostics, not targets)`,
    `  group   rounds  Seen-affected cards   with a wanted film   no match   no match only from Seen`,
    ...["all", "2", "3-4", "5-6"].map((k) => {
      const f = r.firstRounds[k];
      return `  ${k.padEnd(6)}  ${String(f.rounds).padEnd(6)}  ${p(f.seenAffected).padEnd(20)}  ${p(f.enthusiastic).padEnd(19)}  ${p(f.noMatch).padEnd(9)}  ${p(f.recoverableWithoutSeen)}`;
    }),
    ``,
    `Deck policy by round   ${
      Object.entries(r.deckPolicies)
        .map(([k, v]) => `${k.toUpperCase()} ${v}`)
        .join(" · ") || "-"
    }   (C fell back to B: ${r.deckFallbackRounds})`,
    `Retries that were rescue rounds ("less obvious picks")   ${p(r.rescueRounds)} · rescue rounds decided ${p(r.rescueRoundsDecided)}`,
    `"Did you start it?" (per confirmed room)   yes ${r.playback.yes} · no ${r.playback.no} · later ${r.playback.later} · no answer ${r.playback.unknown}`,
    `  reasons for no   ${
      Object.entries(r.playback.noReasons)
        .map(([k, v]) => `${k} ${v}`)
        .join(" · ") || "-"
    }`,
  ].join("\n");
}
