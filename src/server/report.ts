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
}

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
    SELECT e.type, e.room_ref, e.member_ref, e.props FROM app.events e JOIN rooms r USING (room_ref)`;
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
  ].join("\n");
}
