# Flicksy | Build status

Short, current record of where the build stands. Update after every milestone or significant change. Last updated 20 December 2026 (where to watch, D-025, and three homepage versions, D-026, live; new five-page vision PDF).

## Next action

**Where to watch and random homepage versions are live in production** (D-025, D-026; PR #19, merged by Rigved on 20 Dec 2026). The production build applied migration `0006_home_versions.sql`. Production checks (status codes, fixed strings and counts only):
- 15 plain homepage loads showed all three versions (7 Battle, 6 private vote, 2 three films), and `?v=` forces each one.
- The services filter narrows decks: 3,443 films with no filter, 595 on Netflix, 271 on SonyLIV or ZEE5, 236 on Netflix in Hindi.
- A Quick Pick deal had service links on 2 of 3 cards, all on allowed hosts.
- `/pick`, `/battle` and room links return 200, and admin redirects to sign-in.
- Chosen films show which of Netflix, Prime Video, JioHotstar, SonyLIV and ZEE5 have them in India, with a button that opens the service's search for the title. Cards show a quiet "On Netflix" line. The services filter now appears in rooms, Quick Pick and Battle.
- First fetch: 3,443 films, 0 failures, 1,852 on at least one of the five subscriptions (Netflix 595, Prime 718, JioHotstar 832, SonyLIV 142, ZEE5 130).
- The data counts as unknown after seven days. The *Refresh streaming data* Action keeps a pull request fresh on Mondays and Thursdays. **Merge it at least once a week**, or the links and filter disappear (nothing breaks).
- The homepage shows one of three versions at random on each load. `/admin/analytics` compares them in "Homepage versions": films chosen per view. Expect noise until each version has a few dozen chosen films.
- **Not done, Rigved's step:** the refresh Action needs the `TMDB_API_KEY` repository secret. Claude's attempt to add it was blocked by the app's auto mode. Run `gh secret set TMDB_API_KEY` in this repository and paste the key, or use GitHub → Settings → Secrets and variables → Actions. Also tick *Allow GitHub Actions to create and approve pull requests* under Settings → Actions → General. Then run the Action once from the Actions tab. Until then the shipped data is fresh until 26 Dec 2026.
- Evidence: unit tests for links, freshness, provider mapping, version picking and per-version counts. Browser tests cover every version at 360×740 and 390×844, random visits, and where-to-watch in Quick Pick. All checks were run locally before the merge.

**The single-screen pilot is live in production** (D-024, 19 Dec 2026). Rigved merged #15 and #18 and asked for the preview "asap". Both `FLICKSY_QUICK_PICK` and `FLICKSY_BATTLE` are `on` for Production.
- Also live: deck policy D (D-022; rollback `FLICKSY_DECK=b`) and 182 more Hindi films, 3,443 in all (D-023).
- Rollback for the pilot: unset both switches on Production and redeploy. The previous homepage returns exactly.

Production checks after the switch, 19 Dec 2026 (status codes, fixed strings and counts only, D-014):
- With the switches still off, the production build applied migration `0005_solo_sessions.sql` (`solo_sessions` has 0 rows). `/pick` and `/battle` returned 404, and the homepage was the old one.
- Hindi comedies up to 2 h: 45 films, via `/api/deck-count`.
- After the redeploy with the switches on:
  - `/` shows "Still deciding what to watch?" with all three ways in;
  - `/pick` and `/battle` return 200 and are noindex;
  - `POST /api/pilot/pick` and `/search` return 200, and junk events get 204;
  - `/r/…` and `/admin/analytics` (307 to sign-in) are unchanged.
- `pilot-switches.spec.ts` against production: 2 of 2 read-only tests passed. The room test was skipped so no room was created in production.
- CI on #18 and on `main` was still running at the time of the switch. The same code passed `npm run check` locally.

Rigved, next:
1. Play one Quick Pick and one Battle on https://flicksy-wheat.vercel.app (Claude can't view real films, D-014).
2. Observe three groups ([docs/pilot/observation-plan.md](docs/pilot/observation-plan.md)).
3. Read the "Single-screen pilot" section of `/admin/analytics` after a few days. Compare modes on what happens after the first tap, not on tap share (D-024).

A local tagging run (99 of 103 films) sits on the unpushed branch `feat/local-tags`. Re-run `npm run tags:enrich` now that D-023 is in, or its tags will be ignored.

**Founder analytics is in production** (PR #12, merged 19 Dec 2026). The production build applied migration `0004_analytics.sql`. `/admin/analytics` redirects to sign-in, and the export refuses requests without an owner session.

**New vision PDF (20 Dec 2026), five pages, with posters.** At Rigved's request it covers the latest features:
1. The cover.
2. *Three ways to pick*, with real phone screens of Quick Pick, Movie Battle and the private vote.
3. *Fair by design*, the private vote's rules.
4. *Then press play*, where to watch and the services filter, with the JustWatch credit.
5. *Coming soon*.

The private poster edition is `pitch/out/Flicksy-vision-posters.pdf`, with Story images in `pitch/out/stories/`. Both are git-ignored, and Claude has not viewed them (D-014). Evidence: 41 of 41 films placed, 60 of 60 images loaded, and the result screen has 1 real streaming button. The layout was checked on the grey-box copy. The committed title-card edition, `pitch/Flicksy-vision.pdf`, can't use streaming data (D-014), so its result screen shows the "Copy movie title" fallback. "The film we almost watched" idea page was dropped to keep five pages. The idea is still Act 2 on the plan page.

**Earlier friends' vision PDF, five pages** (branch `feat/vision-live-hero`): 9:16 pages that each fill a phone screen. They cover the cover, how it works, the rules and how the pick is decided (a worked example), "the film we almost watched" (labelled as an idea), and a "Coming soon" programme where each act has a sign it's working and waits for the last. Only real, famous films are shown (Rigved's request), as our own title cards (D-014). At Rigved's request a separate poster edition swaps in the real posters (see Pitch for friends). The phone screens are the real app running `pitch/showcase-catalog.json`. The plan is a document only. Nothing beyond the pilot is approved for building.

Waiting on Rigved, in order:
1. Sign in once on his phone at `/admin/analytics`. The passphrase is in `~/.config/flicksy/secrets.env`.
2. The five-phone test ([docs/five-phone-test.md](docs/five-phone-test.md)), then the campus pilot. The first milestone is ten confirmed nights in one week that he didn't organise.
3. Share the new vision PDF with friends (`pitch/out/Flicksy-vision-posters.pdf` on the Mac, rebuild with `node scripts/make-pitch.mjs --posters --stories`).

## Single-screen pilot (19 Dec 2026, `feat/movie-battle`, D-024)

| What | Where | Evidence |
|---|---|---|
| Homepage "Still deciding what to watch?" with **Show us 3 films** (prominent), **Movie Battle** and **Vote privately**. The old homepage renders when both switches are off | `app/page.tsx` | Browser tests for each switch combination: off, both on, Quick Pick only and Battle only. All three actions fit at 360×740 and 390×844 |
| Quick Pick: 3 films from policy D, a one-line reason each, swap one, three more, Undo, no repeats across settings changes, exhaustion message, confirm with copy title and playback question | `/pick`, `src/components/pilot/QuickPick.tsx`, `src/server/picks.ts`, `app/api/pilot/[action]` | Unit tests for 0/1/2/3/10 films, swap in place, exhaustion over all 40 demo films and settings changes. Browser tests: swap, Undo, double tap, reload, Hindi filter, confirm, reload. On a laptop (1024×768, 1280×800, 1440×900) all three choices sit in one row above the pinned bar |
| Movie Battle lineup: search by title or year, nominate, deal wildcards, duplicate refused, clashes flagged with Keep or Remove, short pools explained (no 4-film bracket) | `/battle`, `Battle.tsx`, `searchFilms`, `checkField` | Unit tests for 0/5/8 nominations, 5 + exactly 3 wildcards, same-name films and tiny pools. Browser test for same-name films, the duplicate, a clash and a 3-film pool |
| Bracket: a pure reducer replayed from (field, seed, log). Pick, coin flip, rule out, send through, rule out too. Undo, and no double advance | `src/lib/bracket.ts`, `battle-state.ts` | 12 reducer tests, including the brief's A–H draw (7 decisions, champion H) and coin fairness. Browser test of A–H with reloads at the semi-final and after the reveal |
| Champion reveal with a truthful path, wildcard line only if it won, whole bracket, We're watching this, Just played for fun, Play again and Share (public link only) | `Battle.tsx`, `app/globals.css` | Browser tests for path text, confirm lock after reload, share text and a new session on replay. "Nothing landed this time" when everything is ruled out |
| Measurement: `mode` counts in `daily_metrics`, deduplicated by `app.solo_sessions` (hashed random ref, marks only), 24 h cleanup, dashboard section, `npm run report` line | `src/server/solo.ts`, `0005_solo_sessions.sql`, `dashboard.ts` | Unit tests for dedupe, 180 s, playback correction, replay, expiry, a failed write and analytics off. Browser tests read the session marks |
| Demo fixtures: d38 and d39 share the title "Second Innings", d40 has a very long title, and d35–d37 have no poster | `scripts/gen-demo-catalog.mjs`, `catalog/demo-catalog.json` | Long-title browser test at 360×740, 390×844 and 1280×800 |

Screens (demo films): [docs/pilot/screens](docs/pilot/screens), made by `npx tsx scripts/pilot-screens.ts` against the local demo. Checks run 19 Dec 2026, local only: `npm run check` (format, lint, types, 216 unit and service tests, production build, 53 browser tests across four servers: switches off, both on, Quick Pick only, Battle only). All browser tests are simulated Chromium (Pixel 7 profile with set viewports), not physical phones. Nothing is pushed or deployed.

Vercel preview checks, 19 Dec 2026 (status codes and test results only, D-014):
- The first deployment, built before the switches were set, is the switches-off check: `/` 200 with the old homepage, `/pick` and `/battle` 404, room links resolve, and `pilot-switches.spec.ts` passed 2 with 1 skipped.
- The redeploy with both switches on: `/`, `/pick`, `/battle`, `POST /api/pilot/pick` and `/search` all return 200, and the homepage is the new one. `pilot-switches.spec.ts` passed 3 of 3, including a host and guest private room on staging.
- Staging has migration `0005_solo_sessions.sql` applied, and the table exists with 0 rows.

**Open issues**
- No physical-phone or group test yet.
- Real-catalogue Battle and Quick Pick were not viewed by Claude (D-014). Rigved should play one round on real films before observing groups.
- Battle search matches titles and years only, so a film known by another name won't be found.
- Placement biases first taps toward Quick Pick (D-024). Compare modes on what happens after the tap.
- The local demo is bound to 127.0.0.1, so phones can't reach it. Use the preview link for phones.

## Hindi supply (19 Dec 2026, `feat/hindi-supply` and `feat/hindi-apply`, D-023)

| What | Where | Evidence |
|---|---|---|
| `--dry-run` for discovery: counts per genre and runtime band of films not yet in the catalogue, for one or more gates, with one fetch. Writes nothing and prints counts only | `scripts/discover-catalog.ts`, `scripts/lib/supply.ts` | 13 unit tests (`tests/unit/supply.test.ts`), including a check that fixture titles, synopses and poster paths never reach the output |
| Real run shares the dry run's checks; `--hi-deep-min-votes` / `--hi-deep-min-rating` set the well-rated gate per language | same | Argument tests: the defaults reproduce D-015 and D-019. The real run was **not** re-run, because that would rewrite `catalog/real/` |
| Counts for 7 Hindi gates against TMDB | `docs/recs/hindi-supply.md` | Run twice, to rank 4,000 and 6,000: identical tables. Every output line was checked against the counts-only format before reading |
| Applied, `feat/hindi-apply`: `--only hi` for discover and signals, then a Hindi-only refresh at 20 : 6.5 | `scripts/lib/merge.ts`, `catalog/real/*.json`, `docs/recs/compare.md` | 3,443/3,443 valid, all with runtime and poster. English films, signals and census byte-identical. English compare rows identical apart from timing. 3 new unit tests |
| Vercel preview (PR #17, staging) | `/api/deck-count`, Playwright | Count API: Hindi comedy up to 2 h gives 45 films (10 cards), up to 1 h 40 gives 5, Hindi up to 1 h 40 gives 31. Full suite: 25 passed, 4 skipped, 2 admin failures expected (owner area off on previews), the same as the PR #16 control run. Two earlier runs had extra failures where room creation hung on "Setting up your room…". The PR #16 preview passed in between, and a later re-run on PR #17 was clean, so those were staging slowness, not the catalogue |



| What | Where | Evidence |
|---|---|---|
| Root cause: the old default dealt obscure, loosely matching films (44% primarily comedies on a comedy night, ~1 horror crossover per deck). Hindi is a supply limit | `docs/recs/REPORT.md`, `docs/recs/compare.md` | `npm run recs:compare`, real catalogue, 100 paired seeds per room, counts and opaque ids only |
| Policy `d`, the new default: fit, pool-relative quality, upper-tail exposure risk by group size, slot-by-slot diversity, seeded near-ties | `src/server/recs.ts`, `src/server/deck.ts` | English comedy: 97% primarily comedies, 0 clashes, quality 78% vs 74%, same variety. Defaults: 369 vs 199 distinct films |
| "Skip the obvious ones" toggle (soft, reversible, saved with filters) | `Filters.tsx`, `settings.ts` | Unit tests plus a browser test at 360 px. Checked by eye at 320 px on demo films |
| At most two strongest near misses, first three cards only | `ranking.ts strongNearMisses`, `rooms.ts` | Unit tests: 4 Want + Seen yes, 4 Want + No no, Seen alone no, declined never |
| Policy `e` and local tagging (`npm run tags:enrich`, loopback Ollama, schema, cache, atomic artifact) | `src/server/tags.ts`, `scripts/tags-enrich.ts`, `scripts/lib/tagger.ts` | Mocked-daemon tests only. **No model run**: Ollama not installed. The 2 GB `llama3.2` weights are on disk. Ceiling: 103 films (D-014) |
| Blind A/B page for Rigved (titles, in-memory votes, real veto rule on reveal) | `scripts/recs-blind.ts` → `reports/` (git-ignored) | Logic checked on the demo copy. Claude never opened the real page |
| Rounds record the policy that actually dealt them. The dashboard shows `d` and `e` | `rooms.ts`, `dashboard.ts` | Room tests: default `d`, `FLICKSY_DECK=b` deals `b`, `e` without tags records `d`, a started round never reshuffles |

**Resume here after a context reset:** read `docs/recs/REPORT.md`, then `git diff origin/main...feat/better-first-round`. Every stage is done except running a model (stage 3). That needs `brew install ollama` and the daemon, then `npm run tags:enrich -- --catalog demo --sample 6`. Don't redo the comparison work.

Checks run 19 Dec 2026 on Rigved's Mac:
- `npm run check`: format, lint, types, 156 unit and service tests (37 new), production build, and 31 browser tests (1 new) all pass.
- Vercel preview (PR #15, staging): Playwright 25 passed, 4 skipped. 2 admin tests failed because the owner area is off on previews (no `FLICKSY_ADMIN_KEY` there).
- The preview's test rounds were recorded as policy `d` in staging.

All browser tests are simulated (headless Chromium), not physical phones.

## Founder analytics (19 Dec 2026, `feat/founder-analytics`)

| What | Where | Evidence |
|---|---|---|
| Room outcomes derived from room state, folded once into daily counts at close, live rows for open rooms | `src/server/analytics.ts`, migration `0004` | 8-room fixture: funnel 8→7→6→5→4→3, 14 participations, decision 3/6, fast 2/6, first-round no match 2/5 (1 of 2 recovered), playback 1/1/1, median 180 s. Identical live, aggregated (twice), and after deletion |
| Cleanup: count, then delete at 24 h regardless; gaps recorded; opportunistic every 10 min; concurrency-safe | `src/server/maintenance.ts` | Tests: concurrent and repeated cleanup, failed aggregation → gap 1 and deletion still happens |
| Event writes can't break the game; kill switch | `src/server/measure.ts` (savepoint), `FLICKSY_ANALYTICS=off` | Test: a trigger that rejects every event; room still reaches "decided" |
| Sources and best-effort client signals | `CreateRoom.tsx`, `/api/m`, `RoomClient.tsx` | Invalid sources become `direct`, never overwritten; fresh rooms direct |
| Owner login, dashboard, aggregate CSV, sample view | `src/server/owner.ts`, `app/admin/*`, `app/api/admin/*`, `src/components/admin/*` | Browser tests: redirect without session, 404 export, forged cookie, wrong passphrase, keyboard login at 390 px, no-store and noindex headers, 320 px sample view |
| Dashboard maths, windows, readout | `src/server/dashboard.ts` | Windows in India time (last 7 complete days, Mon–Sun week, equal prior period); six-card classes 2/1/1/1/1 with Seen 3 of 6; cross-midnight retry counted on creation day |
| Nickname exclusion (`FLICKSY_EXCLUDE_NAMES`) | `analytics.ts outcomesFor` | Test: host "Rigved B" and guest "rigved123" rooms leave the live view; a 2-letter name is ignored; no name stored |
| Optional repeat-use question (off), playback "Change answer" | `rooms.ts recordPriorUse`, `RoomClient.tsx` | Host-only, 404 when off, 403 for guests |

Checks run 19 Dec 2026 on Rigved's Mac:
- `npm test`: 105 passed (23 new).
- `npm run test:e2e`: 22 passed (3 new), including the existing 2- and 5-person flows.
- Lint, types and the production build: clean.
- The rollback SQL was run on the test database and the migration re-applied.

All browser tests are simulated in headless Chromium, not physical phones. The old event-based report was removed. Its assertions moved to dashboard tests.

## Home page poster rotation (19 Dec 2026, branch `feat/vision-live-hero`, D-021)

The home page fan used to show the same five hand-picked posters all day. It now samples 12 of the 40 most-voted films with posters in each language on every visit, alternates Hindi and English, and deals in a new poster every 10 seconds. It holds still for reduced motion, while hovered and in a hidden tab, and preloads only the next poster.

**Browsable by hand** (branch `feat/interactive-fan`, D-021 update):
- Swipe or drag the fan, scroll it sideways on a trackpad, tap a poster to centre it, or use the arrow buttons and keys.
- It turns like a wheel under the finger and snaps to a poster on release. A quick flick moves on.
- It waits 10 seconds after the last touch before turning on its own.
- Vertical swipes and vertical scrolling still scroll the page.
- The fan now follows the main button in tab order.

Evidence:
- 10 unit tests on the geometry and snapping (`tests/unit/fan.test.ts`).
- 5 new browser tests: buttons, keys and taps; real touch swipes through Chrome; trackpad scrolling; the 10-second wait after a touch; reduced motion.
- Full suite: 119 unit and 30 browser tests passing, with lint, types, format and build clean.
- Checked by eye on the demo catalogue at 320 px, 375 px and desktop widths, including the keyboard focus ring.

Not yet tried on a physical phone.

Evidence: 4 new unit tests (only top-40 films by votes, languages alternate, different line-up per visit, demo catalogue still works) and 3 new browser tests (rotates, holds still for reduced motion, new line-up per visit). Full suite: 109 unit and 25 browser tests passing; lint, types, format and build clean. Visual check was on the demo catalogue only, because Claude can't view real posters (D-014). **Rigved should glance at the real line-up on the preview.**

## Discovery sprint (19 Dec 2026, `feat/discovery`, merged as PR #9)

| What | Where | Evidence |
|---|---|---|
| Root cause: the catalogue is all top-voted films; A already samples uniformly | `docs/discovery/REPORT.md` | Counts from `catalog/real/signals.json` |
| Offline exposure and quality signals | `scripts/catalog-signals.ts`, `src/server/signals.ts` | 3,261/3,261 films have signals |
| Deck policies A / B / C behind `FLICKSY_DECK` (default b), recorded per round | `src/server/deck.ts`, migration `0003` | `npm run decks:compare` → `docs/discovery/compare.md` |
| C: offline semantic index and fallback | `scripts/semantic-build.ts`, `src/server/semantic.ts` | Fixture tests only. **Untested with the real model** (needs a ~120 MB download) |
| Seen classification, rescue round of five, private near-miss seeds | `src/server/ranking.ts`, `rooms.ts`, `RoomClient.tsx` (Recovery) | Regression fixture 2/1/1/1/1 passes |
| One count rule, smallest-change preview, no dead-end saves, "up to 10" copy, inclusive runtime labels | `describeLimit`, `Filters.tsx`, `RoomClient.tsx` | Unit + browser tests |
| Deck control icon bug (SVG had no size outside `.btn`) | `app/globals.css` `.icon` | Geometry test at 1363, 1440, 768, 390, 320 px |
| Lobby next action, "Start with N", Return to room | `RoomClient.tsx`, `app/page.tsx`, `app/return` | Browser tests |
| Blinded human review pack | `scripts/blind-decks.ts` → `reports/` | Generated; not yet reviewed |
| Catalogue 1,500 → 3,261: well-rated films below the most-voted set (D-019) | `scripts/discover-catalog.ts`, `catalog/real/*.json`, `scripts/compare-catalogues.ts` | 3,261/3,261 valid, all with runtime and poster, signals for all. Under B, English decks: 0–18% of cards from the old 1,500 (was 100%); median TMDB votes per card ~2,500 (was ~7,500); rating ~7.5 either way. Hindi +49 only |

Checks run 19 Dec 2026 on Rigved's Mac: format, lint, types clean; `npm test` 83 passed (25 new); `npm run test:e2e` 19 passed (12 new: deck control at five widths, nine-film counts, too-few suggestion, lobby action, Return to room, all-Seen rescue for host and guest, all-No recovery, five-person decision); production build OK. Preview (staging database, real catalogue): Playwright 15 passed, 2 skipped (local-only database tests), 2 failed only because they asserted demo-catalogue counts; those two now run on the demo catalogue only. The real-data count API returned "Hindi, up to 1 h 40 → 9 films ready". All browser tests are simulated (headless Chromium), not physical phones. After the catalogue update (D-019), the preview reported 3,261 films ("Hindi, up to 1 h 40": 11; English comedy: 813), and Playwright against it gave 15 passed and 4 skipped (2 local-database and 2 demo-count tests), 0 failed.

## Deployment (18 Dec 2026)

| Piece | State |
|---|---|
| GitHub | Private repo `RigvedBansal/flicksy`. PR #1 (deployment setup) merged 18 Dec 2026. CI green on `main` |
| Supabase | `flicksy-staging` and `flicksy-prod` in Mumbai, migrated, Data API can't see the `app` schema (verified) |
| Vercel | Project `flicksy`, connected to GitHub, Mumbai region, env vars per environment. Preview of PR #1 is READY, served from `bom1` |
| Preview verification | Playwright against the PR #1 preview: 6/6 passed, test rooms landed in staging only. ~65 ms per database-backed request from Rigved's Mac |
| Production | **Live at https://flicksy-wheat.vercel.app** (merge commit 4627307), served from `bom1`, public without login. Playwright against production: 3/3 passed. (Note: `flicksy.vercel.app` is someone else's project) |
| CI | GitHub Actions (checks + gitleaks) runs on every PR |

Deployment issues found and fixed: the gitleaks GitHub Action needed pull-request API access, so CI now runs the gitleaks container read-only. Vercel blocked the first build because commits were authored as the Mac's hostname. This repo now commits as Rigved's GitHub noreply address.

## Milestone 1 | A complete decision on two devices: DONE (local)

Works on Rigved's Mac against local Postgres. Also verified on a Vercel preview (see above).

| What | Where |
|---|---|
| Schema with integrity rules in the database (one reaction per member/film/round, one decision per room, unique seats and join keys) | `db/migrations/0001_init.sql`, runner `scripts/migrate.ts` |
| Room service: create, explicit join (atomic sixth seat, retry-safe), leave, settings, start (frozen roster and deck), private votes (newest tap wins, duplicates ignored), submit, reveal calculated once, confirm (host only, once), None of these, fresh deck excluding shown films, end room, 2-hour expiry enforced on every read and write | `src/server/rooms.ts` |
| Snapshot per viewer: own votes only, others shown as voting/done, no credentials | `getSnapshot` in `src/server/rooms.ts` |
| HTTP: private httpOnly cookie per room (stored as SHA-256 digest), invite token separate from credential, JSON-only writes with same-origin check, latest snapshot returned after conflicts | `src/server/http.ts`, `app/api/rooms/**` |
| Plain UI: home, join, lobby, ballot (Undo, unsaved-tap retry, survives reload), waiting, reveal, recovery, decided, closed, bad link | `src/components/*` |
| Polling: ~2 s while visible, immediate after actions and on foregrounding, exponential backoff, stops when final | `src/components/useRoom.ts` |
| Ranking and deck logic | `src/server/ranking.ts`, `src/server/deck.ts` |
| Headers: no-referrer everywhere, noindex on room pages and API, no-store on API | `next.config.ts` |

## Milestone 2 | Usable in a hostel: DONE (local and preview)

PR #3. CI green. Playwright against the Vercel preview (staging database): 5 passed, 2 skipped (the two absence tests need direct database access, so they run locally and in CI only).

| What | Where |
|---|---|
| Pocket-ticket design: charcoal, off-white type, lime actions, Didot headings, ticket cards, visible focus rings, 44 px+ targets, reduced-motion respected | `app/globals.css` |
| Home: "What are we watching tonight?", one lime button, optional name, expandable filters (original language, max runtime, mood as a nudge, services only when fresh subscription data exists) | `app/page.tsx`, `src/components/CreateRoom.tsx`, `src/components/Filters.tsx` |
| Lobby: count of six, Invite friends (system share sheet with the suggested text, copy fallback), copy-link field, QR generated by our own server, host can change filters, live deck-size message | `RoomClient.tsx` (Lobby), `app/api/qr/route.ts` |
| Ballot: poster or designed text card, title/year/language/runtime, two tags, blurb, "4 of 10" plus progress bar, No / Fine by me / Want this in thumb reach, smaller Seen it, Undo, preloads only the next poster | `src/components/Ballot.tsx` |
| Waiting: "3 of 4 finished", Done / Voting / May have disconnected (45 s). Host can continue without a quiet guest after a warning. Their ballot is deleted, exclusion recorded, at least two must remain. The guest gets an explanation on return | `excludeMember` in `src/server/rooms.ts`, `RoomClient.tsx` (Waiting) |
| Host away 90 s: guests can start a fresh room with copied settings. Nobody is promoted and no votes carry over. Everyone else is pointed to the same new room | `freshRoom` in `src/server/rooms.ts`, `Banners` |
| Reveal: one pick with its reason, "See two more", host's "We're watching this" on each, guests wait, None of these | `RoomClient.tsx` (Reveal) |
| Decided: copy title (we never imply availability), optional host-only "Did you start it?" Yes / No / Later, with reasons for No, fresh room | `recordFollowup` in `src/server/rooms.ts`, `RoomClient.tsx` (Decided) |
| Phase changes announced to screen readers | `RoomClient.tsx` |

## Milestone 3 (in progress) | Real films and more filters

| What | Where | State |
|---|---|---|
| 103 curated films (51 Hindi, 52 English), original blurbs, tags, moods, franchises | `catalog/real/selection.csv` | Done, all rows valid |
| CSV/JSON importer, template, validation report, TMDB matching (language + year ±1), 150-day refresh, pin with `tmdb_id` | `scripts/import-catalog.ts`, `src/server/importer.ts`, `catalog/template.csv` | Done, tested offline |
| TMDB runtime and posters | `catalog/real/tmdb-facts.json` | Done: 103/103 matched, nothing to review. Preview serves real films; Playwright on preview 5 passed, 2 skipped (local-only) |
| App uses the real catalogue by default, TMDB credit on home | `src/server/catalog.ts`, `app/page.tsx` | Done |
| Genre include/rule-out, release era, live "N films match" count | `src/components/Filters.tsx`, `src/server/deck.ts`, `app/api/deck-count` | Done. 51 unit tests, 7 browser tests pass |

Production since 18 Dec 2026 15:28 UTC (PR #4): 103 real films, verified (home shows TMDB credit, 51 Hindi films, Playwright 5 passed, 2 skipped).

| ~1,500 well-known films by script (D-015) | `scripts/discover-catalog.ts`, `catalog/real/discovered.json` | Done on branch: 1,500/1,500 valid (499 Hindi, 1,001 English), all with runtime and poster. "Hindi, up to 2 h, no horror" 3 → 54 films. "Hindi, up to 100 min" only 9 (Hindi films run long). Deck build ~1.5 ms. Catalogue file ~0.9 MB |

Refresh TMDB data before 150 days (by mid-May 2027): `npm run catalog:discover` then `npm run catalog:import -- catalog/real/selection.csv --tmdb`.

## Milestone 4 | Instrument, test and hand over: BUILT (branch `feat/milestone-4`)

| What | Where |
|---|---|
| 13 events (room created, join, round start, first vote, ballot, exclusion, reveal, no match, retry, confirm, provider click, playback answer, expiry), deduplicated, no personal data | `src/server/measure.ts`, calls in `rooms.ts` |
| Report with numerators and denominators: `npm run report -- --days 7 --traffic internal,pilot` | `src/server/report.ts`, `scripts/report.ts` |
| Daily cleanup: deletes room data 24 h after expiry, keeps anonymous events. `npm run db:cleanup` by hand, Vercel Cron in production | `src/server/maintenance.ts`, `app/api/cron/cleanup`, `vercel.json` |
| Rate limits on create, join and writes (hashed address, generous for campus NAT) | `src/server/ratelimit.ts`, migration `0002` |
| Privacy line on the home page | `app/page.tsx` |

Tests: 58 unit, including a known sequence with a retry, a returning user and an abandoned room checked against the report, plus a privacy check on stored events, cleanup on expired data and rate limits. 7 browser tests pass. Preview (staging): Playwright twice, 10 passed, 4 skipped (local-only). Bug found and fixed on preview: the rate-limit upsert ran outside a transaction, and through the Supabase transaction pooler it left connections stuck mid-transaction, so votes hung. It now runs in its own transaction like every other write. Not yet: a `CRON_SECRET` on Vercel (needs Rigved's OK), and an opt-in cross-room id (open question).

## Test results (18 Dec 2026, all run, all passing)

- Milestone 2 additions: `npm test` 36 passed (new: continue without a quiet guest, cannot below two, host-away fresh room and single next room, follow-up rules). `npm run test:e2e` 7 tests, run twice = 14/14: filters on create, QR renders, no sideways scroll at 320 / 390 / 1280 px, keyboard-only voting with reduced motion, vote buttons inside a 360×740 screen, continue without a guest end to end, removed guest's explanation, follow-up, group moves to a fresh room.

- `npm test`: 32 passed. Ranking (CLAUDE.md table, reordered participants, all veto, all Fine, ties, one eligible, incomplete ballots), deck (filters, unknown values, mood, franchise cap, stable seed, short deck, limit message), labels, and service tests on real Postgres: full two-person decision, refresh and simulated process restart, repeated join, retried join, **two people racing for seat six (one wins)**, late joiner blocked, forwarded link has no host powers, duplicate and out-of-order votes, old round's delayed vote rejected, incomplete ballot rejected, no edits after submit, **guest snapshot leaks no votes or credentials**, all-Fine flagged as open, **two host tabs confirming different films (one wins)**, ineligible confirm rejected, None of these → fresh deck without repeats → then filters required, expiry blocks writes.
- `npm run test:e2e` (Playwright, Chromium, Pixel 7 viewport, separate browser contexts): 3 passed, repeated 3x = 9/9. Covers host + guest full flow, link opening doesn't take a seat, guest reload mid-ballot resumes on the right card, both see the same pick and confirmed film, both survive reload, late visitor turned away, guest gets 403 on host actions, cross-site write blocked, noindex and no-referrer headers present.
- `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`: clean.
- All browser tests are simulated (headless Chromium). No physical phone tested yet.

## Pitch for friends

`pitch/Flicksy-vision.pdf` (5 pages, 108 × 192 mm, about 3.8 MB), built from `pitch/pitch.html` with `node scripts/make-pitch.mjs --preview --stories`. The PDF is assembled from high-resolution page renders with links on top, because Chrome's vector output showed tile seams in some viewers. `--stories` writes 1080 × 1920 PNGs for WhatsApp status.

Films: only real, famous Hindi and English titles. Each was typed by hand and checked present in the catalogue by a script that prints yes or no only. They appear as our own type-only title cards. Phone screens come from the real app running `FLICKSY_CATALOG=pitch/showcase-catalog.json`: ten of those films with our own blurbs and no posters, captured by `node scripts/pitch-screens.mjs`. Numbers come from the repository: 3,261 films; deletion a day after a room closes; 2–6 people. "Three minutes" is the promise, not a measured result.

**Poster edition** (Rigved's call, DECISIONS.md "Poster edition"): `node scripts/make-pitch.mjs --posters --stories` writes `pitch/out/Flicksy-vision-posters.pdf` and Story images with every title card replaced by the film's real poster. The phone screens are recaptured with posters first:

1. `node scripts/pitch-showcase-posters.mjs` writes `pitch/.cache/showcase-posters.json`.
2. Run the server with `FLICKSY_CATALOG=pitch/.cache/showcase-posters.json`, `FLICKSY_QUICK_PICK=on` and `FLICKSY_BATTLE=on`.
3. Run `PITCH_SCREENS_OUT=pitch/.cache/screens node scripts/pitch-screens.mjs`.

All output is git-ignored. Claude never opens it (D-014). Evidence that it worked, from 19 Dec 2026:
- Layout checked on the grey-box copy (`--blind`).
- 41 of 41 films matched a poster.
- 62 of 62 images loaded (56 wall cards, 3 fan cards, 3 phone screens).

Rigved is the first person to see the real posters.

## Bugs found and fixed during testing

1. Fast taps: replies arriving out of order overwrote newer saved votes in the browser, which disabled Finish. Now each reply updates only its own film, guarded by sequence number.
2. Reload mid-ballot: a vote in flight during reload came back as "didn't save" and blocked Finish. Restored votes are now resent automatically (server ignores duplicates); Retry only appears if the resend fails.

## Known limitations

- Once a film is confirmed the page stops polling (as specified). Others see "Join the next room" when they reopen or refresh the page.
- Services filter is wired but hidden for real data until verified availability exists. Demo data marks availability as fresh so the control can be tested.
- Swipe gestures not added (buttons only, as specified).
- Demo catalogue only (fictional, labelled DEMO). No importer yet (Milestone 3).
- No measurement events, cleanup job or rate limiting yet (Milestone 4). The `events` table exists but nothing writes to it.
- No physical-phone test yet. The five-phone test can now run on production.
- Production contains three test rooms from the post-release browser check (demo traffic, expire after two hours).

## Open questions for Rigved

1. PostHog: Claude recommends deferring it (DECISIONS.md D-006). Agree or override?
2. Optional anonymous browser ID for measurement: opt-in (Claude's default) or opt-out with notice?
3. GitHub Student Developer Pack: claim it so `main` can be protected on the private repo?
