import type { Choice, RankedTitle, RoundResult } from "@/lib/types";

export const RANKING_VERSION = "strict-veto-v1";
export const MAX_RESULTS = 3;

export class IncompleteBallotError extends Error {}

/**
 * First pilot decision rule (CLAUDE.md, Milestone 3):
 * - A film is excluded if anyone in the final roster chose No or Seen.
 * - Every roster member must have a choice for every film.
 * - Remaining films are ordered by Want count, ties broken by frozen deck order.
 * - At most three titles are returned. All-Fine titles remain eligible.
 */
export function rankRound(
  deck: string[],
  roster: string[],
  choices: Map<string, Map<string, Choice>>,
): RoundResult {
  if (roster.length === 0) throw new IncompleteBallotError("empty roster");
  const eligible: (RankedTitle & { order: number })[] = [];
  let vetoedCount = 0;
  let seenCount = 0;

  deck.forEach((movieId, order) => {
    let want = 0;
    let fine = 0;
    let no = 0;
    let seen = 0;
    for (const member of roster) {
      const c = choices.get(member)?.get(movieId);
      if (!c) throw new IncompleteBallotError(`missing choice for ${movieId}`);
      if (c === "want") want++;
      else if (c === "fine") fine++;
      else if (c === "no") no++;
      else seen++;
    }
    if (no > 0) vetoedCount++;
    else if (seen > 0) seenCount++;
    else eligible.push({ movieId, want, fine, everyoneOpen: want === 0, order });
  });

  eligible.sort((a, b) => b.want - a.want || a.order - b.order);
  return {
    ranked: eligible.slice(0, MAX_RESULTS).map(({ movieId, want, fine, everyoneOpen }) => ({
      movieId,
      want,
      fine,
      everyoneOpen,
    })),
    eligibleCount: eligible.length,
    deckSize: deck.length,
    vetoedCount,
    seenCount,
  };
}
