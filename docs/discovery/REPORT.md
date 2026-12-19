# Make the first ten films count: sprint report

19 December 2026 · branch `feat/discovery` · tested on `main` at `c067c66` plus this branch. Brief: `Flicksy-Next.md`.

Labels used below: **Real data** = the real catalogue and TMDB signals (1,500 films for the A/B table; 3,261 after the update below). **Synthetic** = simulated decks with no votes. **Demo** = the fictional catalogue used in tests and screenshots.

## What was actually wrong

| Suspect from the brief | Finding |
|---|---|
| Popularity-sorted sampling, early LIMIT, top-rated cutoff | **No.** `buildDeck` shuffles the whole eligible pool with a seeded PRNG, then spreads genres and decades (`src/server/deck.ts`, policy A). |
| Identical seeds across rooms / unstable on refresh | **No.** Seed is `room.seed:roundNumber`, random per room, frozen in `app.rounds`. |
| Retries reusing cards | **No.** Every previously dealt id in the room is excluded (`previouslyShown`). |
| Franchise duplicates | Rare: 0–0.13 collisions per deck. |
| **The catalogue** | **Yes.** `catalog:discover` takes the 500 Hindi and 1,000 English films with the most TMDB votes (D-015). 102 of the 103 hand-picked films are inside that set too. A uniform sample from a pool of hits is a deck of hits. |

Real data: English catalogue films have 5,800 TMDB votes at the 10th percentile and 8,600 at the median. Hindi films have 73 and 121. No film has zero ratings, and no metadata is missing.

## A vs B (synthetic decks on real data, 100 rooms each, same seeds)

"Hits" = cards in the most exposed tenth of their language and era. "Exposure" = mean familiarity percentile (50% = average catalogue film). "Quality" = shrunk-rating percentile. "Overlap" = how alike two rooms' decks are. Full table: [compare.md](compare.md).

| Scenario | Pool | Hits A → B | Exposure A → B | Quality A → B | Overlap A → B |
|---|---|---|---|---|---|
| Defaults | 1,500 | 11% → 0% | 46% → 40% | 62% → 75% | 5% → 6% |
| English comedy | 262 | 3% → 0% | 43% → 45% | 46% → 68% | 26% → 13% |
| Hindi comedy | 212 | 2% → 2% | 49% → 46% | 45% → 63% | 47% → 20% |
| Hindi comedy, round 2 | 202 | 5% → 3% | 39% → 49% | 37% → 62% | – |
| Hindi comedy, ≤ 2 h | 20 | 0% → 0% | 33% → 40% | 46% → 68% | 76% → 73% |
| Hindi, ≤ 100 min | **9** | same 9 films | | | 100% |
| Hindi comedy, ≤ 100 min | **1** | no deck | | | |
| Feel-good, no horror | 1,391 | 22% → 1% | 54% → 43% | 68% → 73% | 15% → 11% |
| Thriller, no horror | 340 | 3% → 0% | 44% → 44% | 57% → 70% | 28% → 11% |

Hits never appear in B's first three cards (A: up to 22%). Selector time is 0.2–1.3 ms locally, faster than A.

**What this means.** On broad filters, B removes hits and lowers familiarity while dealing better-rated films. On narrow filters, familiarity barely moves and sometimes rises, because better-rated films in this catalogue tend to be better known. B can't deal unfamiliar films that aren't in the catalogue. The two-hit cap does little, because A was already dealing about one hit per deck.

**C (semantic)** is built, but not run with a real model: that needs a ~120 MB download of `multilingual-e5-small`, which I haven't done without your OK. More importantly, TMDB's terms bar feeding their synopses to an AI model (D-014). For 1,397 of 1,500 films, C could only embed our own genre, mood and tag words, which B already uses. In the table, C is identical to B (fallback). **I don't recommend spending time on C** until we have permitted descriptions of tone and humour for most films.

**The catalogue is the bigger lever** (real data, from TMDB's next 1,500 Hindi and 3,000 English films by vote count, with at least 50 votes and a rating of at least 6.5):

| | In catalogue | Well-rated, not carried |
|---|---|---|
| English | 1,001 | **1,728** (drama 929, comedy 563, thriller 467, romance 317, crime 315) |
| Hindi | 499 | **52** (drama 39, thriller 17, romance 14, comedy 13) |

## Update: catalogue deepened (D-019, approved 19 Dec 2026)

Rigved approved adding the well-rated films. The catalogue is now **3,261 films**: the same 1,500 most-voted, plus 1,712 English and 49 Hindi films further down TMDB's vote list, each with at least 50 votes and a rating of at least 6.5.

The percentiles in the A/B table above are relative to whichever catalogue is loaded, so they can't compare two catalogues. These measures are absolute (synthetic decks on real data, 200 rooms each, `npx tsx scripts/compare-catalogues.ts <old catalog> <old signals>`):

| Scenario | Films that fit, before → after | Dealt cards from the old 1,500 (B before → B after; A after) | Median TMDB votes of a dealt card (B) | Mean TMDB rating (B) |
|---|---|---|---|---|
| Defaults | 1,500 → 3,261 | 100% → 8% (A 34%) | 7,316 → 2,453 | 7.6 → 7.5 |
| Surprise us, English | 1,001 → 2,712 | 100% → 0% (A 27%) | 7,667 → 2,593 | 7.7 → 7.6 |
| English comedy | 262 → 813 | 100% → 5% (A 22%) | 8,277 → 2,890 | 7.5 → 7.5 |
| English comedy, ≤ 2 h | 224 → 702 | 100% → 5% (A 21%) | 8,277 → 2,786 | 7.5 → 7.5 |
| Feel-good, no horror | 1,391 → 2,966 | 100% → 9% (A 33%) | 6,976 → 2,948 | 7.5 → 7.6 |
| Thriller, no horror | 340 → 749 | 100% → 18% (A 32%) | 7,464 → 2,786 | 7.4 → 7.4 |
| Hindi comedy | 212 → 224 | 100% → 89% (A 99%) | 115 → 104 | 6.9 → 6.9 |
| Hindi, ≤ 100 min | 9 → 11 | 100% → 80% (A 80%) | 92 → 79 | 6.4 → 6.7 |

**What this means.** For English and mixed filters, B now deals mostly films outside the old famous set. Those films are still widely rated (about 2,500 TMDB votes each) and just as well rated. A on the new catalogue would still deal about a third famous films. Hindi is unchanged, because there is almost nothing well-rated left to add. **Risk:** English decks may now feel too unfamiliar. Watch for more No votes in the blinded review and the five-phone test. If that happens, guarantee one or two familiar films per deck in B rather than shrinking the catalogue.

## Seen rescue: example from the browser test (demo data)

The host votes Want on all ten films, and the guest marks all ten "Seen it, skip". Nobody said No, so all ten are "Seen only". The host sees **Seen it all? All 10 films had already been seen by someone.** with **Same mood, less obvious picks** as the one primary action. The guest sees "Waiting for the host to deal again" and never sees the rescue button or which films were seen. One tap deals five new films with no hits, none of them from round 1. Both phones show "1 of 5". When the main loss is No votes instead, the host sees the usual fresh deck and "Change the mood or filters".

Screenshots (demo films): [deck control at 1363 px](shots/deck-control-1363.png) · [nine films](shots/nine-films-sheet.png) · [too few, with suggestion](shots/too-few-suggestion.png) · [rescue](shots/rescue-host.png).

## Lobby and count fixes (verified in browser tests)

- **Deck button at desktop:** the `.icon` size only applied inside `.btn`, so the slider SVG grew to fill the button's width. Every icon now has a 20 px box. Geometry is checked at 1363, 1440, 768, 390 and 320 px, plus 150% text.
- **Counts** come from one server rule: eligible count, playable count and readiness. With "Up to 1 h 40" in the demo catalogue the sheet says "9 films fit. A round would deal all 9." The invite always says "Up to 10 quick votes", because settings can still change after it is sent.
- **Too few:** for example, "Only 3 films match. A round needs at least 5." The save button reads "Needs 5 films" and is disabled. **Try Up to 2 h · 8 choices** previews the change, and the host still saves or cancels. Singular "Only 1 film matches" is tested.
- **Lobby:** "Invite one friend to start · up to 6 people", then **Start with N**. The invite tools stay visible.
- **Return to your room:** shown on the home page only to a browser that already holds that room's cookie.

## Recommendation

**Pilot B, and deepen the English catalogue before calling the problem fixed.** B is safe to ship now. It never weakens a veto or a hard filter, and it is better than A on hits, quality and room-to-room variety. Rigved approved adding the well-rated English films outside the catalogue, and that is now done (see the update above). Hindi needs hand curation or other Indian languages, because TMDB has almost nothing well-rated left. That partly reverses D-015, so it's your decision.

## Measurement now recorded (aggregate only)

`round_started` now records the deck policy, whether it fell back to B, whether it was a rescue round, the pool size and whether near-miss seeds were used. `reveal` and `no_match` now record per-round counts of Seen only, No only, both, all Fine and eligible-with-Want, plus the number of films affected by a Seen skip. No film ids, member ids or votes. `npm run report` breaks these down for completed first rounds by group size (2, 3–4, 5–6). It shows the Seen-affected share of dealt cards, the share of rounds with a film someone wanted, no-match rounds, and no-match rounds caused only by Seen. It leads with the primary outcome, confirmed within 180 s of room creation out of rooms that started voting, timed from room creation across retries. It also reports time to first guest, deck policy and fallback use, rescue rounds, and playback yes/no/later/no answer, with "unavailable" kept separate from "changed our minds".

## Unknowns

- The exposure estimate is global TMDB votes, not what Indian students have seen. The blinded review is the first real check: `npm run decks:blind`, open `reports/blind-ab.html`, and mark which films each reviewer has seen.
- Nothing here is tested on physical phones yet.
- C has not run with a real model.

## How to compare decks without editing code

- `npm run decks:compare`: numbers for A, B and C on 11 scenarios.
- `npm run decks:blind`: 12 blinded A-vs-B scenarios for people (use `-- --pair b,c` for B vs C).
- Switch the live policy by setting `FLICKSY_DECK=a`, `b` or `c` on Vercel. **Rollback** is `FLICKSY_DECK=a` plus a redeploy. Older rounds keep the policy recorded in `rounds.deck_policy`.

## The question for the next movie night

**Of the ten films you were dealt, how many had someone already seen, and did the pick feel like a discovery or like a compromise?**
