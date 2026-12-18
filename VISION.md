# Flicksy | Product vision and operating plan

**Working name · Version 0.1 · 18 December 2026**

Owner — Rigved Bansal. First audience — friends at BITS Pilani choosing a film on one screen. Review this document after every 20 real rooms or once a fortnight during the pilot. Keep the evidence and decision log at the end. CLAUDE.md defines the current build. This roadmap describes hypotheses, not an instruction to implement every feature.

## 1. The promise

**Five friends. One film. Three minutes.**

The moment worth owning is the gap between “Let's watch something” and pressing play. Everyone has an opinion but nobody wants to be responsible for a bad pick. A quieter friend may go along with something they hate. A louder friend can spend twenty minutes arguing for a film everyone else has seen.

Give each person a private way to say what they want and what they refuse. Find common ground quickly. Explain the pick in words that the group can verify. Then get out of the way.

If the product works, a friend will eventually say “Just send the Flicksy link” without Rigved being in the room. That is the first meaningful sign of distribution.

## 2. Who to serve first

| Situation                                        | Decision              | Reason                                             |
| ------------------------------------------------ | --------------------- | -------------------------------------------------- |
| Three to five hostel friends already together    | Start here            | Easy to observe, one screen, immediate outcome     |
| Couples repeatedly picking a movie               | Test alongside groups | Easier consensus and potential repeat use          |
| Friends deciding in a WhatsApp group hours ahead | Later                 | Requires asynchronous participation and reminders  |
| Individual looking for something new             | Defer                 | Different habit and acquisition problem            |
| Large film clubs and festivals                   | Defer                 | A single veto becomes too powerful in large groups |

The most useful comparison is what the group did last Friday. Ask how long it took, who chose, whether they started the film and who gave up. A poll in WhatsApp and the friend who always has a recommendation are both credible alternatives.

## 3. Product bets and how they could fail

| Bet                                      | What to observe                                      | If wrong                                                   |
| ---------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| Everyone will join a link                | Number present versus submitted ballots              | Test one phone passed around before adding richer profiles |
| Ten cards give enough overlap            | No-match rate by group size                          | Change candidate selection or test a softer pass           |
| People trust the recommended winner      | First suggestion accepted and playback confirmed     | Test two finalists and a 15-second runoff                  |
| Streaming availability matters           | Confirmations lost because the film cannot be played | Prioritise reliable local catalogue coverage               |
| Guests become future organisers          | Guest hosts a new room with another group            | Rework sharing after success and test recurring groups     |
| Taste memory makes the next visit faster | Returning groups decide faster without more vetoes   | Keep one-off rooms and stop investing in profiles          |

The largest technical uncertainty is whether groups share enough acceptable titles. In a simplified model where each person independently accepts 60% of films, a five-person group accepts any one title together with probability 0.6⁵, about 7.8%. Across ten independent titles the chance of at least one acceptable film is only about 55%. Friends' tastes and candidate choices are correlated in reality. This example explains why the first pilot must measure vetoes and no-match rooms separately for pairs and larger groups.

## 4. What counts as progress

The one-year ambition is **more than 10,000 distinct activated people** within 365 days of the first real pilot. Track 3,000 monthly active people as a stretch goal. Neither is a forecast.

The weekly operating metric is the number of distinct real rooms where at least two people submitted ballots and the host confirmed a film. Use one decision per room even after retries. Separately report how often the host says they actually started it. A room can deliver a decision without delivering a movie night.

| Metric             | Definition                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Activated person   | First completed ballot in a real round that receives at least two completed ballots. Count qualifying participants retrospectively when the second ballot arrives. |
| Monthly active     | Distinct people with a qualifying ballot in the trailing 30 days                                                                                                   |
| Lobby conversion   | Created real rooms reaching round start divided by all real rooms created                                                                                          |
| Decision rate      | Rooms with a confirmed film divided by rooms starting voting, including abandoned rooms                                                                            |
| Fast decision rate | Started rooms confirmed within 180 seconds of room creation divided by all started rooms. Retries never reset the clock.                                           |
| No-match rate      | Completed first rounds with zero eligible titles divided by completed first rounds                                                                                 |
| Playback evidence  | Report Yes divided by all confirmed rooms, and Yes divided by Yes plus No. Show unanswered count alongside both.                                                   |
| Guest to host      | First-time guest participants who host a different qualifying room within 30 days divided by eligible first-time guests with 30 days of observation                |
| Repeat use         | Activated people with a second qualifying room on another day within 30 days divided by activated people with a full observation window                            |

Use paired browser identifiers only with the disclosed measurement choice. Browser IDs can split one person across devices or combine people on a shared device. Report linked browser estimates, unlinked participations and coverage separately. Never add anonymous sessions to a unique count. If the milestone depends on precise identity, test an optional saved account after value is delivered. Report the measurement method next to any public claim.

Review speed alongside abandonment. A median calculated only from successful rooms can improve while the overall experience gets worse. Report sample sizes, group size, catalogue version and whether the founder was present.

## 5. Pilot playbook

### First evening | Observe the failure points

Recruit two groups already intending to watch a movie. Include one pair and one group of four or five. Use real films that someone has checked on the screen available that evening. Give the host the home page and say “Try this to pick tonight's film. You can abandon it whenever you like.”

Then stay quiet. Time the first join, final join, first ballot, last ballot, reveal, decision and playback. Mark any intervention. Watch for a phone getting passed around, people revealing votes aloud, someone checking a streaming service or the host ignoring the result.

Ask each person separately afterwards.

1. Which film, if any, would you have refused to watch?
2. Where did you feel like closing the link?
3. What did the group actually put on?
4. Who would you send this to next, and when?

An answer to the last question is weaker evidence than a new room created without a reminder.

### First 20 started rooms | Fix the biggest leak

Aim for at least eight rooms with four or more people, five pairs and five rooms without the founder present. Categories may overlap. Treat these as directional thresholds.

- If fewer than 14 rooms confirm a film, investigate the largest loss between joining, submitting, matching and accepting.
- If fewer than 10 finish within three minutes, inspect where the clock goes. Shorten the lobby if joining dominates. Shorten the deck only if overlap is already healthy.
- If more than a quarter of completed first rounds have no match, inspect rejected versus already-seen titles. Test less familiar titles for the latter and better mood selection for the former.
- If confirmations look healthy but fewer than half have a reported playback start, separate missing follow-up from explicit failure. Observe five more sessions before interpreting silence.
- If even one group feels a veto was ignored, reproduce it before pursuing growth.

### First 100 activated people | Test independence

Give hosts a shareable result with a single action to start their own next room. Compare participants who return unprompted with those personally reminded. Record how many decisions happen without founder involvement. Ask five repeat hosts what triggered their return. Ask five one-time hosts what they used next time.

The early milestone is ten successful decisions in a week where the founder neither created the room nor attended. If that never happens, solve distribution or frequency before training a ranking model.

## 6. The maths behind 10,000

At four completed participants per qualifying room and a 60% first-time share, each room contributes 2.4 new people on average. Crossing 10,000 requires about 4,167 qualifying rooms, roughly 80 a week averaged across the year. If only 70% of started rooms qualify, plan for about 115 starts per week. The early months will be slower, so the later run rate has to be higher.

| First-time share at four participants | New people per qualifying room | Rooms to exceed 10,000 |
| ------------------------------------- | -----------------------------: | ---------------------: |
| 80%                                   |                            3.2 |                  3,126 |
| 60%                                   |                            2.4 |                  4,167 |
| 30%                                   |                            1.2 |                  8,334 |

These scenarios assume stable averages and adequate identity coverage. A loyal group of the same four friends improves retention without adding new people. Measure both. Recalculate monthly from observed group size, new participant share and actual days remaining.

### Acquisition sequence

1. **One hostel.** Observe real nights. Fix link previews, mobile loading and joining before promoting. Share one outcome, such as a group picking a movie in 97 seconds, only after measuring it.
2. **Other groups on campus.** Let guests start their own rooms. Invite film clubs to try small-group picks. Track the invitation source without collecting anyone's address book.
3. **A second college.** Give one willing host a link and no live walkthrough. Check whether unfamiliar users understand the language, providers and room flow.
4. **Repeatable distribution.** Test one channel at a time, such as student film pages, creator demonstrations or useful public collections. Compare activated people per hour of founder work and repeat use by source. Stop channels that produce clicks alone.

Do not assume invitations produce exponential growth. If a host brings three new guests and one in five hosts later, that is 0.6 new hosts per original host before accounting for overlap. Measure whether those new hosts reach genuinely new groups.

## 7. Development roadmap with decision gates

| Window after pilot | Question                               | Smallest useful release                                          | Evidence to move forward                                                     |
| ------------------ | -------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Weeks 1–2          | Can groups finish?                     | Fix the largest observed failure                                 | Review 20 rooms against pilot thresholds                                     |
| Weeks 3–6          | Will guests organise their own nights? | One-tap fresh room after reveal, better invite preview           | Ten independent decisions in a week or a clear diagnosis of the bottleneck   |
| Months 2–3         | Will groups return?                    | Test optional saved settings or a shared shortlist               | Compare mature 30-day cohorts and interview returners                        |
| Months 4–6         | Does personalisation help?             | Rank the shared deck using prior opt-in feedback                 | Faster accepted decisions with no material increase in vetoes or abandonment |
| Months 7–9         | Can it travel beyond BITS?             | Replicate the strongest acquisition channel on two more campuses | Independent use continues after launch week                                  |
| Months 10–12       | Can distribution sustain the target?   | Improve the best channel and reduce operational work             | Review actual unique estimates, repeat use, costs and remaining gap weekly   |

Time windows guide planning. Evidence controls scope. If the first month exposes poor catalogue coverage, work on that before adding social features.

## 8. How the intelligence should evolve

**First, learn from outcomes.** Save only the aggregate feedback needed to diagnose the current experience. A Seen vote is a constraint for tonight. It says nothing about whether the person liked the movie. Likewise, a rejected film might simply be too long tonight.

**Then improve the candidate set.** Once people opt into saved tastes, test a small genre and keyword preference model against the baseline. Generate candidates for the group, keep every hard constraint and rank for broad acceptance. Reserve a few slots for discovery. Everyone still votes on the same titles. Measure whether the model reduces cards needed or improves playback.

**Later, test more ambitious learning.** Only evaluate collaborative filtering when enough consenting users have overlapping histories. Hold out later sessions for evaluation. Compare against popularity, mood and content baselines. Keep a cold-start path. Reject a more complex model if it wins offline but increases real-world indecision.

**Taste compatibility is a separate experiment.** Explain overlap with concrete examples and the number of shared ratings. Let people choose what to share. Do not invent precise personality scores, expose private vetoes or publish campus rankings from tiny groups. Measure how often a comparison leads to an actual movie night.

## 9. Experiments worth running

| Symptom                            | Change one thing                                                     | Primary measure        | Guardrail              |
| ---------------------------------- | -------------------------------------------------------------------- | ---------------------- | ---------------------- |
| People tire halfway through        | Six cards versus ten                                                 | Fast decisions         | No-match rate          |
| Too many vetoes                    | Add a separate soft pass while preserving hard No                    | Decision rate          | Post-decision regret   |
| Winner gets debated                | Single winner versus two-film runoff                                 | Playback confirmations | Time to decision       |
| Invited guests never host          | Offer a fresh room after confirmation versus after playback feedback | Guest-to-host rate     | Playback response rate |
| Returning users see the same films | Suppress recently shown titles with consent                          | Repeat decisions       | Catalogue exhaustion   |

Randomise by room for shared experiences. Define observation window and stopping rule before launch. With small samples watch sessions and describe uncertainty. Avoid interpreting a difference of two rooms as proof. Keep a rollback path.

## 10. Founder operating rules

- Protect the guest experience. No forced registration before a result, contact uploads or automatic invitations.
- Keep the first pilot free. Track recurring costs and cost per successful decision. Require a deliberate spending decision before paid infrastructure.
- Keep recommendations independent of sponsorship. Explore paid convenience only after repeated use, such as a persistent group archive. Never sell the winning slot.
- Keep the catalogue honest. Record provenance, region, check date, permitted use and required attribution. If availability is unknown, say so.
- Do not expand into restaurants, trips or general group decisions until movie nights work without founder intervention.
- If pairs repeatedly outperform larger groups on playback and return, consider focusing on pairs. If everyone enjoys the game but nobody watches, investigate whether a social quiz is the actual opportunity. Make either pivot explicitly.

## 11. Living review template

Copy this section for each review. Keep prior entries. Ask Claude Code to implement only the selected change, add a regression test and update the build record.

| Review field                                            | Entry |
| ------------------------------------------------------- | ----- |
| Date, build and catalogue version                       |       |
| Started rooms, qualifying rooms, confirmed decisions    |       |
| Fast decisions, no matches, playback Yes / No / unknown |       |
| Estimated new activated people and identity coverage    |       |
| Independent decisions and returning hosts               |       |
| Biggest observed failure with one concrete example      |       |
| Hypothesis and proposed change                          |       |
| Success measure, guardrail and review date              |       |
| Decision after review and reason                        |       |

**Initial decision log.** Start with a shared ten-title deck, strict vetoes and host confirmation. This makes every recommendation explainable. The first question to reopen is whether strict vetoes leave larger groups with too few choices. No pilot results have been collected in this document.

From 18 December 2026, product and engineering decisions are recorded with their reasoning and rejected alternatives in DECISIONS.md. Infrastructure: Vercel, Supabase Postgres in Mumbai, free tiers during the pilot. Both Vercel Hobby and TMDB's free licence are non-commercial, so any monetisation experiment first needs a paid hosting plan and a TMDB commercial agreement (see INFRASTRUCTURE.md).
