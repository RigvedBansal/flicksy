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
  const blocks = { seenOnly: 0, noOnly: 0, both: 0, allFine: 0, wantEligible: 0 };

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
    // Each dealt film lands in exactly one class (Flicksy-Next.md §6).
    if (seen > 0 && no > 0) blocks.both++;
    else if (seen > 0) blocks.seenOnly++;
    else if (no > 0) blocks.noOnly++;
    else if (want > 0) blocks.wantEligible++;
    else blocks.allFine++;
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
    blocks,
    seenAffected: blocks.seenOnly + blocks.both,
  };
}

/**
 * Private near-miss clue for the next round, kept inside the room (Flicksy-Next.md §5): films that at
 * least one person wanted, nobody said No to, but someone had already seen. Never sent to anyone.
 */
export function nearMisses(
  deck: string[],
  roster: string[],
  choices: Map<string, Map<string, Choice>>,
  declined: Set<string> = new Set(),
): string[] {
  return deck.filter((movieId) => {
    if (declined.has(movieId)) return false;
    let want = 0;
    let seen = 0;
    for (const member of roster) {
      const c = choices.get(member)?.get(movieId);
      if (c === "no") return false;
      if (c === "want") want++;
      if (c === "seen") seen++;
    }
    return want > 0 && seen > 0;
  });
}

/**
 * The strongest near misses, at most `max`: real Wants, at least one Seen skip, no No, never a
 * declined result. Most Wants first, then deck order. Used privately to steer the next deck.
 */
export function strongNearMisses(
  deck: string[],
  roster: string[],
  choices: Map<string, Map<string, Choice>>,
  declined: Set<string> = new Set(),
  max = 2,
): string[] {
  const wants = (id: string) => roster.filter((m) => choices.get(m)?.get(id) === "want").length;
  return nearMisses(deck, roster, choices, declined)
    .map((id) => ({ id, w: wants(id), order: deck.indexOf(id) }))
    .sort((a, b) => b.w - a.w || a.order - b.order)
    .slice(0, max)
    .map((x) => x.id);
}
