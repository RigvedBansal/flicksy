# Hindi supply: how many more Hindi films TMDB could give us

19 December 2026, branch `feat/hindi-supply`. This follows up [REPORT.md](REPORT.md) and [D-022](../../DECISIONS.md), which found that Hindi decks feel obvious because of the catalogue, not the ranker. The proposal is [D-023](../../DECISIONS.md). Rigved accepted it on 19 Dec 2026, and it was applied on branch `feat/hindi-apply` (see [Applied](#applied-19-dec-2026) at the end).

## Method

`npm run catalog:discover -- --dry-run` works like this:

1. It reads TMDB's vote-ordered list of Hindi-original films.
2. It fetches details for every film that isn't in the catalogue yet and passes a gate (minimum TMDB votes, minimum average rating).
3. It applies the same checks as a real run: released, not a TV film, has a genre, runtime 60–300 minutes, has a usable synopsis. The checks are shared code, so the two can't drift apart.
4. It counts the survivors by genre, using the app's "up to" runtime steps (inclusive).

It writes nothing. Each TMDB answer is cut down to an id, rank, vote count, rating, year, runtime, genres and a poster yes/no before counting. Only counts are printed (D-014), and Claude saw no titles, synopses or posters. One run covers all the gates with a single fetch:

```bash
npm run catalog:discover -- --dry-run --lang hi --gates 50:6.5,50:6.0,30:6.5,30:6.0,20:6.5,20:6.0,10:6.0 --to-rank 4000
```

"Comedy" counts films the way the app's genre filter does: comedy anywhere in the genres. "Comedy first" is D-022's stricter "primarily the genre asked".

## Counts (TMDB, 19 Dec 2026)

Films each gate would add to today's 549 Hindi films (gate = minimum votes : minimum average rating). English is untouched in every row.

| Gate | Films added | Hindi ≤ 2 h | Hindi ≤ 1 h 40 | Hindi comedy, any length | Hindi comedy ≤ 2 h | of which comedy first | Hindi comedy ≤ 1 h 40 |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Today** (D-019: 50 : 6.5) | 549 in all | 76 | 11 | 224 | 27 | 17 | 2 |
| 50 : 6.5, deeper | +2 | +0 | +0 | +2 | +0 | +0 | +0 |
| 50 : 6.0 | +37 | +5 | +1 | +19 | +4 | +3 | +1 |
| 30 : 6.5 | +93 | +28 | +8 | +20 | +8 | +5 | +1 |
| 30 : 6.0 | +197 | +46 | +12 | +64 | +17 | +11 | +3 |
| **20 : 6.5 (proposed)** | **+183** | **+56** | **+20** | **+42** | **+18** | **+12** | **+3** |
| 20 : 6.0 | +349 | +87 | +26 | +100 | +30 | +20 | +5 |
| 10 : 6.0 | +600 | +164 | +45 | +165 | +57 | +38 | +12 |

With the proposed gate the Hindi catalogue would hold 732 films:
- up to 2 h: 132 (from 76);
- up to 1 h 40: 31 (from 11);
- comedies: 266 (from 224);
- comedies up to 2 h: 45 (from 27), 29 of them primarily comedies (from 17);
- comedies up to 1 h 40: 5 (from 2).

Proposed gate, genre breakdown of the 183 films it adds. A film counts under each of its genres, and smaller genres are left out.

| | ≤ 1 h 40 | ≤ 2 h | ≤ 2 h 30 | Any length |
|---|---:|---:|---:|---:|
| All genres | 20 | 56 | 131 | 183 |
| Comedy | 3 | 18 | 29 | 42 |
| Drama | 13 | 40 | 101 | 139 |
| Thriller | 4 | 15 | 36 | 44 |
| Action | 1 | 10 | 30 | 51 |
| Romance | 2 | 6 | 23 | 45 |
| Crime | 2 | 10 | 28 | 42 |
| Family | 4 | 8 | 14 | 17 |
| Horror | 1 | 2 | 4 | 5 |

Where the 183 sit:
- Rank: 105 from ranks 501–1,000 and 78 from ranks 1,001–2,000.
- TMDB votes: 90 with 20–29, 91 with 30–49 and 2 with 50–99.
- Era: 55 from before 2000, 37 from 2000–2014 and 91 from 2015 onwards.
- Every one of them has a poster. One film failing the checks (runtime) was the only drop at 20 votes or more.

## What the counts say

1. **The vote floor shuts Hindi out, not the rating bar.** Hindi films get few TMDB votes even at the top. Among the 449 scripted "most-voted" Hindi films in the catalogue (the hand-picked ones aside), the median has 111 votes and the lowest has 67. Every Hindi film with 50 or more votes that isn't in yet sits between ranks 501 and 1,000. So D-019's 50-vote floor found 49 films then and finds 2 more now. Lowering the rating bar alone (50 : 6.0) adds 37 films. Lowering the vote floor (20 : 6.5) adds 183.
2. **Depth beyond rank 2,000 adds nothing.** No film below rank 2,000 passes even the loosest gate (10 votes). Scanning to rank 4,000 or 6,000 gives identical tables, so D-019's Hindi depth of 2,000 is already enough.
3. **A 6.5 bar is not strict for Hindi.** Of those 449 films, 45% rate under 6.5 and 22% under 6.0 (median 6.59). A new film at 6.5 or more out-rates nearly half of them. But an average from 20–49 votes can move by several tenths with a few more votes, so 6.0 on thin support is a weak signal.
4. **Short Hindi comedies stay rare whatever we do.** Hindi features run long. Even the loosest gate leaves 14 comedies up to 1 h 40, and the proposed one leaves 5. The app's existing "Try up to 2 h" suggestion stays the right answer there. Only hand-picked films could change it.
5. **Fame is a guess.** TMDB votes measure mostly Western interest. A film with 25 TMDB votes may be a household name in Pilani (55 of the 183 are from before 2000), or it may be genuinely obscure. No count here says which. The blind page and the pilot do.

## Side effect to measure before merging an apply

Exposure is a percentile within Hindi films (`src/server/signals.ts`). If 183 low-vote films join at the bottom, every existing Hindi film moves up the exposure scale. Policy D's upper-tail penalty, which starts at 0.65, then touches more of the 500 most-voted films. That is the direction we want (fewer obvious picks), but it is a ranking change as well as a catalogue change. `npm run recs:compare` must show the Hindi rows before and after. Quality shrinkage also pulls the new films' thin ratings toward the Hindi mean, so they win on fit, not on rating.

## Applied (19 Dec 2026)

Rigved said "Yes, apply D-023".
- `npm run catalog:discover -- --only hi --hi-deep-min-votes 20` refreshed Hindi only, then the import rebuilt `catalog.json`.
- `npm run catalog:signals -- --only hi` refreshed Hindi signals only. English films, signals and census are byte-for-byte unchanged.

Catalogue now (one top-500 film dropped out between the dry run and the run, from vote drift):

| | ≤ 1 h 40 | ≤ 2 h | ≤ 2 h 30 | Any length |
|---|---:|---:|---:|---:|
| All Hindi | 11 → 31 | 76 → 132 | 345 → 476 | 549 → 731 |
| Hindi comedy | 2 → 5 | 27 → 45 | 152 → 181 | 224 → 265 |

Decks under policy D (the default), `npm run recs:compare`, 100 paired seeds per room, before → after:

| Room | From the old most-voted set | Distinct films dealt | Quality | Primarily comedy | Very obscure | Overlap between rooms |
|---|---:|---:|---:|---:|---:|---:|
| Hindi comedy, any length, 5 | 89% → 49% | 44 → 53 | 73% → 74% | 97% → 98% | 23% → 27% | 21% → 19% |
| Hindi comedy, up to 2 h, 5 | 72% → 42% | 16 → 21 | 74% → 77% | 83% → 98% | 58% → 50% | 76% → 64% |
| Hindi comedy, Skip the obvious ones, 5 | 86% → 37% | 51 → 49 | 72% → 72% | 95% → 98% | 30% → 36% | 21% → 21% |
| Hindi comedy, up to 1 h 40, 4 | no deck → 5 cards | 0 → 5 | – → 70% | – → 100% | – → 100% | – → 100% |

- The old most-voted set no longer supplies most Hindi comedy cards.
- Quality and fit hold or improve.
- The cost is a few more very obscure cards on an any-length night (23% → 27%). Whether those feel fresh or unknown is for the blind page (`npm run recs:blind`, regenerated) and the pilot to say.
- The up-to-1 h 40 deck is now playable but is the same five little-known films every time. Hand-picked films remain the only real fix there.
- English rooms are identical, apart from the timing column.

