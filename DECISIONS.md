# Flicksy | Decision log

One entry per significant decision. Newest at the bottom. Each entry records what was decided, why, what was rejected and when to revisit. Do not rewrite old entries; add a new one that supersedes them.

---

### D-001 · Strict veto, shared ten-title deck, host confirms

**Date** 18 Dec 2026 · **By** Rigved (VISION.md initial decision log)
**Decision** Everyone votes on the same deck. Any No or Seen excludes a film. The host confirms one result.
**Why** Every recommendation is explainable and nobody is forced into a film they refused.
**Rejected** Scores or match percentages, which feel precise but cannot be verified by the group.
**Revisit** If larger groups hit no-match too often in the first 20 rooms.

### D-002 · One Next.js TypeScript app, no separate backend, no AI service

**Date** 18 Dec 2026 · **By** Claude, consistent with CLAUDE.md
**Decision** Pages and API routes in one Next.js app. Pure functions for ranking and deck building with unit tests.
**Why** Smallest thing that can be deployed to Vercel and tested end to end by one person.
**Rejected** Separate API server, message broker, language-model features.

### D-003 · Supabase Postgres from the start, replacing SQLite

**Date** 18 Dec 2026 · **By** Rigved (infrastructure choice), implemented by Claude
**Decision** Use Postgres everywhere: Homebrew Postgres locally and in tests, Supabase Postgres for preview and production. The SQLite draft written earlier on 18 Dec is dropped before any data existed.
**Why** Vercel functions have no durable disk, so SQLite cannot hold rooms in production. Running one database engine everywhere avoids a second code path and bugs that only appear after deploy.
**Rejected** SQLite locally plus Postgres in production (two dialects to test). Supabase local stack in Docker for development (heavier on a MacBook Air; plain Postgres gives the same SQL). Supabase JS client in the browser (would expose tables to the public internet through the Data API).
**Consequence** Local work needs Postgres running, but still needs no external account or key.

### D-004 · Plain SQL migrations with our own small runner

**Date** 18 Dec 2026 · **By** Claude
**Decision** Numbered `.sql` files in `db/migrations`, applied by `npm run db:migrate` using `DATABASE_URL_UNPOOLED`.
**Why** Works the same on the Mac, in CI and on Vercel without depending on the Supabase CLI or an ORM.
**Rejected** Prisma or Drizzle (extra abstraction for about seven tables). Supabase CLI migrations (ties CI to their tooling).

### D-005 · Release gate is the pull request merge

**Date** 18 Dec 2026 · **By** Claude, implementing Rigved's "approve before production"
**Decision** Claude never pushes to `main`. Every change ships as a branch with a Vercel preview. Rigved approving and merging the pull request is the production release.
**Why** Vercel's GitHub integration already deploys previews per branch and production on `main`, so no custom pipeline is needed.
**Rejected** Manual `vercel promote` after each deploy (more steps, easy to forget).
**Gap** Without GitHub Pro, `main` is not technically protected on a private repo. GitHub Pro is free with the Student Developer Pack.

### D-006 · Keep measurement in our own database. Defer PostHog

**Date** 18 Dec 2026 · **By** Claude, **disagreeing with** Rigved's proposed PostHog setup, pending his decision
**Decision (proposed)** Build the measurement contract as an `events` table plus a local report script, as CLAUDE.md requires. Add PostHog later only as a server-side mirror of those sanitised events, if and when dashboards are actually needed.
**Why** The pilot is about 20 rooms. A SQL report answers every VISION.md metric exactly, including the dedupe and activation rules that are awkward to express in a generic analytics tool. PostHog's browser snippet by default captures page URLs (which contain invite tokens), autocaptures clicks and can record sessions, which CLAUDE.md forbids. Adding it now adds a consent surface and a data-transfer question under India's DPDP Act for no new insight.
**Rejected** PostHog browser snippet with autocapture or session replay.
**Revisit** After 20 real rooms, or when Rigved wants self-serve dashboards.

### D-007 · Sentry only from the first preview deploy, with URL scrubbing

**Date** 18 Dec 2026 · **By** Claude
**Decision** Add Sentry (free developer plan) when the app first runs on Vercel. Strip `/r/<token>` paths and request bodies from error reports.
**Why** Locally, the terminal shows errors. On Vercel, errors from friends' phones are otherwise invisible.

### D-008 · TMDB is a curation aid, not a live dependency

**Date** 18 Dec 2026 · **By** Claude
**Decision** The app reads only the reviewed catalogue file. An offline import script may fetch facts and posters from TMDB to speed up curation, with TMDB attribution and, for streaming data, JustWatch attribution. India availability is checked by a human against the screen being used, recorded with a check date, and treated as unknown after seven days.
**Why** TMDB's free licence is non-commercial and requires attribution. Its watch-provider data comes from JustWatch, refreshes daily and has no deep links. CLAUDE.md forbids inventing availability. A live API dependency would also mean a TMDB outage breaks a movie night.
**Note** TMDB's API terms restrict using TMDB content with a chatbot or large language model. The import script therefore fetches and writes data directly, without passing TMDB content through Claude. Confirm the current terms before the first import.
**Revisit** Before any revenue: a commercial TMDB agreement is required.
**Superseded in part by D-025 (19 Dec 2026)** India availability now comes from TMDB's JustWatch data by script, not a human check. The seven-day rule stands.

### D-009 · Functions and database pinned to Mumbai

**Date** 18 Dec 2026 · **By** Claude
**Decision** Vercel function region `bom1`, Supabase region `ap-south-1`.
**Why** Users are in India. Vercel defaults to a US region, which would add a long round trip to every vote.

### D-010 · Deployment wiring
**Date** 18 Dec 2026 · **By** Claude, approved by Rigved ("Yes, set them up")
**Decision** Private repo `RigvedBansal/flicksy`. Vercel project `flicksy` connected to it, functions pinned to `bom1`, migrations run as part of every Vercel build against that environment's database. Supabase `flicksy-staging` for all previews, `flicksy-prod` for production. Previews stay behind Vercel login. An automation bypass secret lets Claude run browser tests against previews. Recovery copies of secrets live in `~/.config/flicksy/secrets.env` on Rigved's Mac.
**Why** Smallest setup that gives per-branch previews, a separate production database and no secrets in Git.
**Rejected** Running migrations from GitHub Actions (would need database secrets in GitHub). Unprotected previews (anyone with a preview URL could write to staging).
**Caveat** The initial commit went straight to `main` as a one-time bootstrap. Everything after goes through pull requests.

### D-011 · No live updates after a film is confirmed

**Date** 18 Dec 2026 · **By** Claude
**Decision** Polling stops once a room is decided, as CLAUDE.md says. If someone then starts a fresh room, the others see "Join the next room" the next time they open or refresh the page, not instantly.
**Why** After confirming, phones go down and the film starts. Keeping five phones polling for two hours costs serverless invocations on the free tier for a rare case. The person starting the fresh room can also just share its link.
**Revisit** If the five-phone test shows people expect the next room to appear on its own.

### D-012 · Continue-without and fresh rooms

**Date** 18 Dec 2026 · **By** Claude
**Decision** Only the host can exclude a guest, only during voting, only after 45 s of server-measured inactivity, and never below two people. The guest's reactions are deleted, not hidden. A fresh room (after a decision, or by a guest once the host is gone 90 s) copies settings, starts with the creator as host, and records `next_invite` on the old room so the group lands in one place instead of splitting.
**Why** Matches the CLAUDE.md rules on absence while avoiding two guests creating two competing rooms.

### D-013 · More filters, kept folded away

**Date** 18 Dec 2026 · **By** Rigved asked for more comprehensive filters; Claude chose which
**Decision** Added genres as one tap-cycling list (include → rule out → clear), release era (2015 onwards, 2000–2014, before 2000) and a live "N films match" count pinned at the top of the panel. Included genres are alternatives. A ruled-out genre removes any film that has it. An unknown year never passes an era filter. Old rooms without these keys get defaults.
**Claude's caution** Every filter is a reason to fiddle before sharing the link, and strict combinations empty a ~100-film catalogue quickly. The panel stays collapsed with defaults, and the live count shows the cost of each tap.
**Rejected** Age ratings, critic scores and popularity: we have no licensed or verified source and must not invent them. Cast and director search: too slow for a 3-minute decision.
**Revisit** After the five-phone test, check which filters hosts actually touch.

### D-014 · Real catalogue is the default

**Date** 18 Dec 2026 · **By** Claude, at Rigved's request for real films
**Decision** `catalog/real/selection.csv` holds 103 hand-picked Hindi and English films with blurbs written by Claude. `npm run catalog:import -- catalog/real/selection.csv --tmdb` adds only TMDB id, runtime and poster path and writes `catalog/real/catalog.json`, which the app uses unless `FLICKSY_CATALOG=demo` (all tests). TMDB terms checked 18 Dec 2026 (last updated 20 Oct 2023): at most six months of caching (we refresh at 150 days), attribution with the terms' wording, no use with AI systems. So the importer writes TMDB data straight to disk and prints only counts. Posters load from image.tmdb.org. Streaming availability stays unknown.
**Pitch materials (19 Dec 2026)** Rigved asked for real, popular films in the friends' PDF instead of the demo catalogue. The PDF names famous films that Claude typed from general knowledge, after a script confirmed each is in the catalogue and printed yes or no only. They appear as our own type-only title cards. App screenshots use `pitch/showcase-catalog.json` (ten of those films, our own blurbs, no posters). The demo catalogue stays for automated tests only.
**Poster edition (19 Dec 2026, Rigved's call)** Rigved asked for the films' real posters in the PDF. Claude's concern: studio artwork isn't ours to hand out, and Claude can't check pages it may not look at (D-014). Rigved decided to include them for a private send to friends. How it works: `node scripts/make-pitch.mjs --posters` downloads each poster from TMDB into `pitch/.cache/` and writes `pitch/out/Flicksy-vision-posters.pdf`. Both folders are git-ignored, so TMDB images never enter git history (TMDB allows caching for six months at most). The cover carries the TMDB credit. Claude checks the layout on a grey-box copy (`--blind`) and checks by count that every image loaded. The committed `pitch/Flicksy-vision.pdf` stays the title-card edition. Revisit before sharing it any wider than friends.

### D-015 · About 1,500 well-known films, added by script

**Date** 18 Dec 2026 · **By** Rigved asked for at least 10,000 films. Claude recommended ~1,500 well-known ones, and Rigved chose that
**Decision** `npm run catalog:discover -- --hi 500 --en 1000` takes the most-rated released feature films per original language on TMDB and fetches runtime, genres, collection and synopsis. The 103 hand-picked films keep their own descriptions and always win. Discovered films get tags and moods derived from their genres, and TMDB's official synopsis shortened to 160 characters on sentence boundaries, credited to TMDB. TV films, films without a runtime between 60 and 300 minutes, and films without a synopsis are dropped. Franchises use TMDB collections, so the two-per-franchise cap still works.
**Why** A 10-card deck drawn from 10,000 films is mostly titles nobody in the group knows, which means more "Seen it" and "No" and slower decisions. 103 films ran dry under common filters (Hindi, up to 2 hours, no horror left 3). ~1,500 well-known films fix the filters without filling decks with obscure titles.
**Changes CLAUDE.md's rule** CLAUDE.md asked for original descriptions. For scripted films that is impossible at this scale, so they use TMDB's synopsis with attribution. Synopses can contain mild spoilers. Hand-picked films keep original blurbs.
**Revisit** After pilot data: whether vote-count order matches what Indian groups recognise. Consider weighting decks toward hand-picked films. Extended by D-019 (well-rated films below the top set).

### D-016 · Measurement, cleanup and rate limits (Milestone 4)

**Date** 18 Dec 2026 · **By** Claude
**Decision**
- Thirteen event types are written to `app.events` inside the same transaction as the action. Ids are deterministic hashes, so retries count once.
- Room and member references are one-way hashes of internal ids, and those ids are deleted with the room.
- Events never contain names, invite tokens, credentials, addresses or anyone's votes. A unit test checks this.
- Traffic classes: `demo` (fictional catalogue), `test` (automated tests send `x-flicksy-test: 1`), `internal` (default, including Rigved's five-phone test) and `pilot` (set `FLICKSY_TRAFFIC=pilot` on Vercel when the campus pilot starts).
- `npm run report` prints every share with its numerator and denominator.
- Activation is counted once per person per room and labelled approximate. **No cross-room browser id yet**: that stays an open question for Rigved, and if added it needs a notice and a reset option first.
- Daily cleanup (Vercel Cron, 03:00 India time) records `expired` with an abandoned flag. It deletes rooms 24 h after expiry, with their members, rounds, ballots, votes and decision.
- Rate limits are per hashed address in Postgres: 40 rooms, 150 joins and 3,000 writes per 10 minutes. They are generous because a whole hostel can share one address. Reads aren't limited, so polling stays cheap.
**Why** CLAUDE.md Milestone 4. Keeping it in our own database avoids a third-party tracker (PostHog deferred, D-006).
**Needs Rigved** A `CRON_SECRET` on Vercel (any random string) so only Vercel can trigger the cleanup. Without it, the endpoint refuses to run.

### D-017 · Redesign "Late show"

**Date** 18 Dec 2026 · **By** Rigved asked for a full product and design overhaul; Claude chose the direction
**Decision** Poster-led home with one-tap start, names and filters moved to the lobby, swipe ballot with the same three buttons, cinematic reveal. Shipped as PR #8. Audit and rejected directions in [docs/redesign/AUDIT.md](docs/redesign/AUDIT.md).

### D-018 · Discovery deck (policy B), Seen rescue, one count rule

**Date** 19 Dec 2026 · **By** Claude, from Rigved's sprint brief (Flicksy-Next.md) after he found decks full of films the group had seen
**Finding** The deck selector wasn't the cause. It samples uniformly from the eligible pool, and the pool *is* the 500 Hindi and 1,000 English most-voted films on TMDB (D-015). Even 102 of the 103 hand-picked films are in that top set. Policy A already deals hits at their share of the pool (~10%). Every card is "well-known" by construction.
**Decision**
- Offline signals (`npm run catalog:signals`, `catalog/real/signals.json`): TMDB vote count, average and popularity, never sent to browsers. Exposure is a percentile of 0.75 × votes + 0.25 × popularity within language and broad era, over the whole catalogue before room filters (eras under 40 films fall back to the language). Quality is a shrunk rating with prior weight m = the cohort's median vote count. m = ¼ median gave nearly identical decks, so the simpler standard stays.
- Policy B (`src/server/deck.ts`): same hard filters and franchise cap. Relevance = mood + quality as a floor (stops counting above the 75th percentile, because top-rated ≈ most-seen) − 0.5 × exposure + seeded jitter. At most two films from the top exposure decile, about two well-supported less familiar films, none of the hits in the first three cards. Backfill reasons are traced in development (`FLICKSY_DECK_TRACE=1`).
- One server setting, `FLICKSY_DECK=a|b|c`, default `b`. Each round records its policy (`rounds.deck_policy`, migration 0003). **Rollback: set `FLICKSY_DECK=a` on Vercel and redeploy.**
- Policy C (offline semantic, `npm run semantic:build`) is built but **untested**: running the model needs a one-time ~120 MB download, which needs Rigved's OK. TMDB synopses may not be embedded (D-014), so for 1,397 of 1,500 films the descriptor is only our genre/mood/tag fields. C therefore can't add much on this catalogue. Without an index, C runs as B and says so.
- Seen rescue: every reveal classifies each dealt film once (Seen only / No only / both / all Fine / eligible with a Want), stored as aggregate counts only. If at least half the deck had a Seen skip, recovery offers **Same mood, less obvious picks**: five films, no hits, discovery-weighted. Films that someone wanted, nobody vetoed and someone had seen become private, room-only near-miss seeds for the next round, capped, never sent to any browser. A declined result is never a seed.
- One count rule (`describeLimit`): eligible, playable (0 below five, exact for 5–9, ten above) and ready, used by the editor, lobby, start and retry. Drafts that can't make a deck can't be saved. The smallest single change is offered as a one-tap preview ("Try Up to 2 h · 8 choices"). Public text says "up to 10". Runtime labels say "Up to 1 h 40" because the limit is inclusive.
- Return to room: the home page checks the browser's existing room cookies and links to `/return`, which redirects. No new identifier and no token on the page.
**Why not more** B alone moves familiarity only a few points on narrow filters, because there is nothing unfamiliar to deal. The real lever is the catalogue: about 1,700 well-rated English films (≥ 50 votes, ≥ 6.5) sit just outside it, against only 52 Hindi ones. That reverses part of D-015, so it is Rigved's call (see docs/discovery/REPORT.md). He approved it: D-019.
**Revisit** After the five-phone test and the blinded review (`npm run decks:blind`).

### D-019 · Add well-rated films below the most-voted set

**Date** 19 Dec 2026 · **By** Claude proposed it in the discovery report, and Rigved said "Yes, add them"
**Decision** `npm run catalog:discover` keeps the 500 Hindi and 1,000 English most-voted films (D-015). It also adds every film further down the same vote-ordered TMDB list, to rank 2,000 for Hindi and 4,000 for English, that has at least 50 votes and an average of 6.5 or more. The same checks apply: released, not a TV film, runtime 60–300 minutes, a synopsis. The catalogue grows from 1,500 to 3,261 films: 549 Hindi (+49) and 2,712 English (+1,712). All films have a runtime and a poster. Each discovered film records `source: top | deep` in `discovered.json`. `catalog.json` grows from 0.9 MB to 2.0 MB (server only). Signals were refreshed for all 3,261 films.
**Why** The discovery report showed that policy B can't deal unfamiliar films that aren't in the catalogue. The rating gate keeps the new films well-supported rather than obscure.
**Evidence** (synthetic decks, 200 rooms, `scripts/compare-catalogues.ts`). For English and mixed filters, under B the share of dealt cards from the old most-voted 1,500 falls from 100% to 0–18%. The median TMDB vote count of a dealt card falls from about 7,500 to about 2,500, and the mean rating holds at about 7.5. Hindi barely changes (89–80% still old films), because TMDB has almost no well-rated Hindi films left to add.
**Partly reverses D-015**, which chose well-known films so decks would not be full of titles nobody knows.
**Risk** English decks under B now hold almost none of the most famous films. That may feel too unfamiliar and bring more No votes. The blinded review and the five-phone test should check for this. If it does, the next lever is a small guaranteed share of familiar films in B, not a smaller catalogue. Rollback: revert the `catalog/real/*.json` files from this change.
**Revisit** After the five-phone test. Hindi needs hand curation, or other Indian languages.


### D-020 · Founder analytics: counts from room state, owner-only dashboard

**Date** 19 Dec 2026 · **By** Claude, from Rigved's brief (Flicksy-Analytics.md)
**Audit of what existed**
- `app.events` was written inside each action's transaction. A failed event write would have rolled back the player's action.
- Events kept hashed room and member refs **forever**, which the brief rules out.
- No room source. No owner login. Home views were counted once per tab session, not per page load.
- **Production cleanup has never run.** The cron route refuses without `CRON_SECRET`, which was never set, and room creation did not clean up either, despite what INFRASTRUCTURE.md said. So the homepage's "deleted a day after a room closes" promise has probably not been kept on production. This branch fixes it without the secret (see below), and it should still be set.

**Decision**
- *Source of truth.* The room tables are the source of truth while a room exists. Outcomes (funnel stage, timings, playback, first-round Seen/No classes) are derived from them by `outcomesFor`, never from the event stream.
- *Counting closed rooms.* When a room closes, its outcome is added once to `app.daily_metrics`, keyed by creation day (India time), traffic class, dimension and metric. No identifiers of any kind. `rooms.aggregated_at` stops double counting, and row locks make concurrent runs safe.
- *Live dashboard.* It sums stored counts for closed rooms plus live derivations for unaggregated rooms. Open rooms are marked provisional and never counted as lost.
- *Cleanup order.* Count closed rooms (may fail), then delete rooms 24 h after expiry regardless. A room that could not be counted becomes a `lost_unaggregated` gap, never a guess.
- *Opportunistic cleanup.* It now runs at most every 10 minutes, after room creation (`after()`), so the deadline holds even without the cron.
- *Events.* They are now a short-lived trail: deleted when the room is counted, or after 3 days at most. Every event write runs in a savepoint, so a failure only loses the event. `FLICKSY_ANALYTICS=off` stops all analytics writes.
- *Source.* `?src=ig|warm|partner|next` on the homepage, else `direct`. It is carried in sessionStorage only to a room created in that tab, set once and never overwritten. Rooms from before the migration are `unmeasured`. Guests' "Host your own" link is now `/?src=next`.
- *Best-effort client signals, no identifiers.* Home views (once per visible page load) and Start taps are daily counters per source. Whether a room used WhatsApp, Copy or Share, saw a too-few-films warning, or took a suggested filter is stored as a true/false flag on the room, deleted with it.
- *Owner access.* `FLICKSY_ADMIN_KEY` (24+ characters, server-only). `/admin/login` sets a 30-day http-only, SameSite=Strict cookie signed with HMAC over its expiry; rotating the key signs everyone out. Login is rate limited (8 per 15 min per address).
- *Admin pages.* Without a key the admin pages and API answer 404. There is no public fallback. They are dynamic, `private, no-store`, `noindex`.
- *Owner traffic.* Rooms started while signed in are `internal` (an explicit sign-in, not device tracking). The live view shows `pilot` only, with a toggle to include `internal`. `test` and `demo` never appear.
- *Sample view.* `/admin/analytics/demo` is fictional, deterministic and generated in memory through the same code. It is open on preview and local builds, owner-only in production, and labelled "Sample data".
- *Excluding Rigved's own rooms by nickname* (Rigved's request). `FLICKSY_EXCLUDE_NAMES=rigved`: when a room is counted, if the host's or any guest's nickname contains a listed name (any case), the room is `internal`. The name is never stored in analytics. Caveats: a stranger who types "Rigved" is excluded too, and rooms where he joins without that name are missed. Signing in as owner is still the more reliable way to mark his rooms.
- *Optional repeat-use question.* "Last time you used Flicksy, were you…" sits behind `FLICKSY_PRIOR_USE_SURVEY=on` (off by default): host only, after the playback question, one answer per room, labelled self-reported. Playback answers can now be changed ("Change answer"); the latest replaces the previous.
- *Report and export.* `npm run report` now prints the dashboard readout. The old event-based report (`src/server/report.ts`) is removed, because events no longer live long enough to report on. The CSV export is aggregate-only.

**Why**
- Accuracy over breadth: the outcome comes from the same tables the game uses.
- No third party, no new cost, nothing to maintain beyond the existing cleanup.
- The privacy promises stay true: nothing links people across rooms, and nothing survives a room except counts.

**Not measured, by design** Unique people, daily actives, retention, guest-to-host conversion, messages actually sent, QR scans, which Reel someone saw.
**Done with Rigved's OK (19 Dec 2026)** Set `FLICKSY_ADMIN_KEY`, `CRON_SECRET` and `FLICKSY_EXCLUDE_NAMES=rigved` on Vercel Production. `FLICKSY_TRAFFIC` was already `pilot`. All take effect from the next production deploy.

### D-021 · Home page posters rotate through the most-voted films

**Date** 19 Dec 2026 · **By** Rigved asked for the landing-page film to change constantly and to be very popular. Claude built it
**Decision** On every visit the server samples 12 of the 40 most-voted films with a poster in each original language (TMDB vote counts in `catalog/real/signals.json`, which never reach the browser) and interleaves Hindi and English. The fan deals in a new poster every 10 s (Rigved first saw 3.2 s and asked for 10). It holds still for reduced motion, while hovered and while the tab is hidden, and preloads only the next poster. This replaces the daily rotation of five hand-picked films.
**Why** A fixed line-up looked static. Posters people recognise make "pick tonight's movie" concrete in a second. Vote count is the best "people have heard of it" signal we have (same reasoning as D-015).
**Caveat** Claude can't look at real posters (D-014). The visual check used the demo catalogue, and the real line-up is covered by unit tests on film ids only. Rigved checks the real posters on the preview.
**Revisit** If an unsuitable poster turns up, add an exclusion list rather than hand-picking the pool.
**Update (19 Dec 2026)** At Rigved's request the fan can be browsed by hand. People can swipe or drag it, scroll it sideways on a trackpad, tap a poster to bring it to the centre (tapping the centre one moves on), or use the previous and next buttons and arrow keys. After any touch it waits a full 10 seconds before turning on its own. Vertical swipes and vertical wheel scrolling still scroll the page, because the home page must never trap someone on their way to "Start a movie night". For the same reason the fan now comes after that button in reading and tab order, though phones still show it first. Screen readers hear the centre film's name only after a manual flip, never on the automatic turns.

### D-022 · Deck policy D: fit first, fewer obvious picks, without a model

**Date** 19 Dec 2026 · **By** Claude, from Rigved's brief (Flicksy-Recs-Today.md: "Too many obvious films we'd already seen")
**Finding** On the real catalogue the previous default (policy `b`, D-018) already deals 0% of cards from the most-seen tenth. It gets there by subtracting half of every film's exposure, which rewards obscurity. A fifth of its cards come from the least-known fifth. On an English comedy night only 44% of cards are primarily comedies, with about one horror crossover per deck. Hindi is a supply problem: about 90% of Hindi cards come from TMDB's 500 most-voted Hindi films under any policy, and Hindi comedy up to 1 h 40 leaves 2 films. Full report: [docs/recs/REPORT.md](docs/recs/REPORT.md).
**Decision**
- New policy `d` (`src/server/recs.ts`) becomes the default. Score = 0.65 × fit + 0.35 × quality − λ × risk.
  - Fit: the requested genre or mood counts more when it is the film's first one. Mood clashes such as horror on a comedy night cost 0.4.
  - Quality: re-ranked within tonight's pool, counting up to its 75th percentile.
  - Risk: only the upper tail of exposure counts, `clamp((e − 0.65)/0.35, 0, 1)²`. λ is 0.10, 0.16 or 0.22 for 2, 3–4 or 5–6 people. No bonus for obscurity.
  - Slots are filled one at a time, with up to −0.12 for resembling a chosen film. One film per franchise and at most one obvious pick in the first three cards where alternatives exist.
  - A seeded nudge (±0.06) and a seeded pick among near-ties (within 0.04) make rooms differ.
- "Skip the obvious ones" (`settings.skipObvious`): one reversible toggle under the moods. Soft only: risk starts at the 50th percentile and λ gains 0.15.
- Retries use at most the two strongest near misses (`strongNearMisses`), only for the first three cards and only towards films no more familiar than the example. The rescue round runs on D.
- Policy `e` = D plus reviewed local tags, read from a bundled, validated artifact (`catalog/real/tags.json`). Written offline by `npm run tags:enrich` against a loopback Ollama. Without a valid artifact E runs as D and records `d`.
- Rounds record the policy that actually dealt them (`ranAs`). The founder dashboard breaks results down by `d` and `e` too.
**Evidence** `npm run recs:compare`, 100 paired seeds per room, `docs/recs/compare.md`. English comedy for 5 people under D:
- 97% primarily comedies (was 44%), 0 mood clashes (was 1.13), quality percentile 78% (was 74%);
- similar variety between rooms: 96 vs 119 distinct films, overlap 10% vs 9%;
- exposure 45% (was 42%), 0% top-tenth under both.

On the default "anything" room D is both better rated (83% vs 77%) and more varied (369 vs 199 distinct films, overlap 2% vs 5%). Hindi comedy: 97% vs 46% primarily comedies, quality 73% vs 64%, but drawn from fewer films (44 vs 74 over 100 rooms).
**Why not more** Exposure is a TMDB proxy, weakest for Hindi. Synthetic decks aren't user evidence, so the blind page (`npm run recs:blind`) and the pilot decide. A local model can tag only the 103 hand-picked films: TMDB text may not go to any AI system (D-014). E therefore stays experimental. Ollama isn't installed on this Mac, so no model ran. The 2 GB `llama3.2` weights are already on disk.
**Brief vs task** The brief said no pushing or previews. The session that started this work asked for a pull request and a working Vercel preview, which is the release path in CLAUDE.md. Claude followed the session's instruction. Merging is still Rigved's call.
**Rollback** `FLICKSY_DECK=b` on Vercel, then redeploy. Rounds already started keep their decks.
**Revisit** After the blind test and the first pilot rooms. Compare `d` with `b` on first-round picks with a Want and no blocks, Seen-affected and No-affected cards, and confirmation within 180 s, split by 2, 3–4 and 5–6 people. Hindi needs hand-picked films, not ranking.

### D-023 · A lower vote floor for Hindi only (20 votes, rating still 6.5)

**Status** Proposed 19 Dec 2026, **accepted by Rigved the same day** ("Yes, apply D-023"). Applied on branch `feat/hindi-apply`; it goes live when he merges that pull request.
**Date** 19 Dec 2026 · **By** Claude, following up D-022's "Hindi needs catalogue work, not ranking"
**Finding** A new dry run (`npm run catalog:discover -- --dry-run`) counts what each gate would add without writing anything. It prints counts only (D-014). Full table: [docs/recs/hindi-supply.md](docs/recs/hindi-supply.md).
- The 50-vote floor is what keeps Hindi thin, not the 6.5 rating bar.
  - Hindi films get few TMDB votes: the scripted most-voted 449 have a median of 111 and a minimum of 67.
  - D-019's gate now finds 2 more films. A 20-vote floor at the same 6.5 bar finds 183, all with posters and all within rank 2,000.
- With 20 : 6.5, Hindi grows from 549 to 732 films:
  - Comedies up to 2 h: 27 → 45 (17 → 29 primarily comedies).
  - All Hindi up to 2 h: 76 → 132.
  - All Hindi up to 1 h 40: 11 → 31.
- Hindi comedies up to 1 h 40 stay rare under any gate: 2 → 5 here, 14 at the loosest gate tried (10 votes).

**Proposal** Discover Hindi with a well-rated gate of at least 20 votes and an average of 6.5 or more, to rank 2,000. English stays at 50 : 6.5.
**Why this gate**
- It keeps D-019's rating bar. A film at 6.5 out-rates 45% of the scripted most-voted Hindi films.
- It lowers only the vote count, which mostly measures Western interest.
- It is one command and reverts cleanly.

**Rejected**
- **20 : 6.0** (+349, comedies up to 2 h → 57): it adds 166 more films that are both thinly voted and middling. Try it only if the pilot still finds Hindi decks obvious.
- **10 votes** (+600): ratings from 10–19 votes are close to noise.
- **Hand curation as the main lever**: it is the best quality and the only way to get more short Hindi comedies. But matching this gate's +18 comedies alone means Rigved naming about 20 films, without seeing which are already in.
  - A hand list stays the right tool for one narrow cell (comedies up to 1 h 40) if the pilot shows people use it.
  - Rigved would write the titles and Claude the blurbs (D-014).
  - It would need a script that checks each title against the catalogue and prints yes or no only.

**Risks**
- New films may be obscure rather than "known but not obvious". 55 of the 183 predate 2000, and TMDB votes undercount Indian fame.
- Exposure is a percentile within Hindi. 183 low-vote films at the bottom raise every existing Hindi film's exposure, so policy D's upper-tail penalty reaches more of the most-voted films. That is the wanted direction, but it is a ranking change as well as a catalogue change.
- Scripted films use TMDB synopses (D-015).

**How it was applied**
1. A new `--only hi` option for `catalog:discover` and `catalog:signals` refreshes Hindi and keeps every other language's rows as they were.
2. `npm run catalog:discover -- --only hi --hi-deep-min-votes 20`
3. `npm run catalog:import -- catalog/real/selection.csv`. No TMDB fetch was needed, because the hand-picked facts are fresh.
4. `npm run catalog:signals -- --only hi`
5. `npm run recs:compare` and `npm run recs:blind`.

**Result**
- 3,443 films, 731 of them Hindi (+182; one top-500 film dropped out between the dry run and the run, from vote drift).
- All have a runtime and a poster.
- Hindi comedies up to 2 h: 27 → 45. All Hindi up to 2 h: 76 → 132. All Hindi up to 1 h 40: 11 → 31.
- Hindi comedies up to 1 h 40: 2 → 5, so a five-card deck now exists. It's the same five films every time.
- English is byte-for-byte unchanged: films, signals and census. Its compare rows are identical apart from the timing column.

**Evidence** `npm run recs:compare`, 100 paired seeds per room, policy D (the default), before → after:
- Hindi comedy, any length:
  - Cards from the old most-voted set: 89% → 49%.
  - Distinct films dealt: 44 → 53.
  - Quality 73% → 74%; primarily comedies 97% → 98%.
  - Very obscure: 23% → 27%.
- Hindi comedy up to 2 h:
  - Most-voted set: 72% → 42%.
  - Distinct films: 16 → 21.
  - Quality 74% → 77%; primarily comedies 83% → 98%.
  - Overlap between rooms: 76% → 64%.
  - Very obscure: 58% → 50%.
- Hindi comedy with "Skip the obvious ones": most-voted set 86% → 37%.
- Defaults (mixed languages): quality holds at 83%, distinct films 369 → 388.

**Local tags** A tagging run (99 of 103 hand-picked films, llama3.2) was committed during this work. It is kept on its own local branch `feat/local-tags`, outside this change. Its artifact names catalogue `real-2026-12-18`. After this change the catalogue is `real-2026-12-19`, so the app would ignore those tags (policy E runs as D) until `npm run tags:enrich` is re-run.

**Rollback** Revert the `catalog/real/*.json` files from that change.
**Revisit** After the five-phone test and the first Hindi pilot rooms. If Hindi rooms show more No or Seen it on the new films than on the old ones, go back to 50 : 6.5 and hand-pick instead.

### D-024 · Single-screen pilot: Quick Pick and Movie Battle, behind two switches

**Status** Built 19 Dec 2026 on the local branch `feat/movie-battle` at Rigved's request. It is not pushed, deployed or merged. Both switches are off unless set, so production keeps the current homepage.
**Date** 19 Dec 2026 · **By** Rigved (brief `Flicksy-Movie-Battle.md`, written after feedback from potential users). Claude designed and built it
**Assumption under test** Flicksy so far assumed groups want the "what do we watch" talk to end. Some people enjoy that talk. The pilot tests whether making the choice entertaining, social and quick on *one* screen settles more nights than private voting on every phone.
**Decision**
- **Homepage.** "Still deciding what to watch?" and three ways in, in a fixed order:
  1. **Show us 3 films** (One screen · No setup). This is the prominent lime button.
  2. **Movie Battle** (8 films · 1 winner).
  3. **Vote privately** (Everyone joins by link). This starts the existing room.

  New modes show no names, headcounts, logins, QR codes or rooms. With both switches off the original homepage renders unchanged. Room links (`/r/…`) never pass through the chooser.
- **Quick Pick (`/pick`).** Three films from the existing deck selector (policy D, D-022) with the room's filters. Each has one sentence built from its metadata: the genre or mood fit, its length against the filter, its year or language. Unknown facts are omitted. There are no percentages and no invented availability.
  - "Seen it · swap" replaces one card in place. "Three more" replaces the set.
  - A film shown once is never dealt again in that session, including after a settings change.
  - Undo reverses the last swap or refresh.
  - Replies carry a sequence number, so a slow or stale reply can't overwrite a newer screen.
  - With fewer films than three it shows what exists. When it runs out it keeps the cards and says so. It never widens filters by itself.
- **Movie Battle (`/battle`).** "What's everyone backing?" builds an 8-film lineup.
  - People search by title or year and nominate. "Deal all 8" or "Fill remaining spots (N)" adds wildcards from the same selector. A duplicate is refused.
  - A nomination that clashes with the settings is flagged and never removed silently: the operator chooses "Keep it" or "Remove".
  - Starting needs 8 distinct films. With a smaller pool it shows the count and offers settings or Quick Pick. There is no 4-film bracket.
  - The field is frozen and shuffled once by a seed: 4 quarter-finals, 2 semi-finals and a final, so 7 decisions.
  - Each match shows both films with one reason each, chosen against the other film ("Shorter by 22 min", "The older one, from 1998").
  - Every advance is a labelled tap: "This one wins", "Flip a coin" or "Rule it out". Opening details never advances.
  - A coin flip is a hash of the seed and the match. It is shown plainly, and Undo then flipping again gives the same answer, so a reroll is impossible.
  - Ruling a film out asks whether to send the other through or rule it out too. Empty pairings are skipped. If everything goes, the screen reads "Nothing landed this time", never a fake champion.
- **Champion.** "Tonight's champion", with the path told truthfully: who it beat, any coin flip or walkover, and a wildcard mention only if the winner was one. The whole bracket is one tap away.
  - The buttons are "We're watching this", "Just played for fun" and "Play again".
  - Share text: "Our movie night champion was [title]. What wins yours?" The link is to the public homepage (`/?from=share`), never to a session.
  - Reduced motion removes every animation. There is no sound.
- **State.** The bracket is a pure reducer replayed from (field, seed, action log), so reloads, Undo, double taps and stale tabs are deterministic and can't advance twice. The tab keeps the snapshot in `sessionStorage`. The server validates every film, nomination and deal. A session lasts 2 hours.
- **Measurement** goes into the existing anonymous daily counts (`app.daily_metrics`) under dimension `mode` (`quick`, `battle`):
  - entries, starts, first matchup resolved, champion reached, nothing landed, confirmations, confirmations within 180 s, playback yes, no or later, played for fun, and replays;
  - deduplicated through a short-lived `app.solo_sessions` row: a hashed random id, mode, traffic class, two server times and true/false marks;
  - no titles, film ids, search text or bracket history are stored;
  - rows are deleted 24 hours after expiry, with the room cleanup;
  - a replay counts as `replay`, never as a new entry or person;
  - a failed or switched-off analytics write never breaks the game;
  - the founder dashboard and `npm run report` show a "Single-screen pilot" section.
- **Switches.** `FLICKSY_QUICK_PICK=on` and `FLICKSY_BATTLE=on`, read at request time. Off means the page and its API return 404 and the homepage drops the action. Both are off unless set.

**Why the homepage order matters** Position and emphasis drive clicks more than names do. The first, brightest button gets most first taps whatever it says. So "Show us 3 films" will look most popular partly because it is on top. Compare modes on what happens *after* the tap (confirmed ÷ starts, within 180 s, playback yes), not on share of taps. If Battle needs a fair test of interest, swap the order for a week rather than reading tap share.
**The clock is different** A room's 180 s clock starts when the host creates the room. A single-screen session's clock starts when the page opens, and for Battle that includes building the lineup. The two "within 180 s" numbers aren't comparable one to one.
**Conflict with CLAUDE.md, and Rigved's call** CLAUDE.md's version-one constraints said "Exclude solo mode" and "One browser per person". Rigved chose to test one-screen play because users said they like the discussion. These modes are one shared screen for a group, not a solo profile or taste quiz, so the MVP's other exclusions still hold: no accounts, chat, feeds or AI. CLAUDE.md's constraint lines are updated to say so.
**Claude's challenge** One screen gives up private vetoes, which D-001 relied on. The quietest person may not get heard. The observation plan watches for exactly that, who holds the device and whether anyone goes quiet, and the private room stays one tap away.
**Rejected**
- A 4-film bracket for small pools: it is three decisions, too short to be fun and too thin to trust.
- Automatic coin flips for ties: the group must ask for one.
- Reviving ruled-out films to fill a hole.
- Scores or "match" percentages.
- A live model for reasons. Metadata sentences are explainable and cost nothing.

**Zero cost** No new provider, model, paid API, job, public endpoint or service. It uses the same app, database and catalogue.
**Rollback** Unset `FLICKSY_QUICK_PICK` and `FLICKSY_BATTLE`, or set them to `off`, and redeploy. Migration `0005_solo_sessions.sql` is additive and can stay.
**Revisit** After observing 3 groups ([docs/pilot/observation-plan.md](docs/pilot/observation-plan.md)). Recommend the next experiment only from what was seen.
**Update (19 Dec 2026)** Rigved merged the release (#15, then #18) and asked for the preview in production "asap". Both switches were set to `on` for Production and production was redeployed. Every visitor now gets the new homepage.
- **Claude's caution:** nobody has yet played Quick Pick or Battle on real films; Claude can't view them (D-014). Rigved should play one round of each on production before observing groups.
- **What production checks showed** (status codes and fixed strings only):
  - the homepage has all three ways in; `/pick` and `/battle` return 200 and are noindex;
  - their APIs answer; junk events get 204;
  - room links and admin sign-in are unchanged;
  - migration 0005 is applied, with 0 rows.
- **Rollback:** unset both switches on Production and redeploy.

### D-025 · Where to watch: India streaming data from TMDB/JustWatch, refreshed by a scheduled job

**Date** 19 Dec 2026 · **By** Rigved (choices), Claude (build)
**Decision** Show where a film streams in India and let groups filter by service. Rigved chose all three options Claude recommended:
- **Source:** TMDB's watch-provider data for India (supplied by JustWatch), fetched by an offline script, `npm run catalog:providers`. It writes `catalog/real/providers.json` with the fetch time; the app merges it into the catalogue at load. The app never calls TMDB live (D-008 stands).
- **Freshness:** a GitHub Action (`.github/workflows/providers.yml`) runs the script on Monday and Thursday mornings and keeps one pull request, "Streaming data: India refresh", up to date. It reaches production only when Rigved merges it. Data older than seven days counts as unknown (CLAUDE.md), so links and the filter disappear rather than mislead.
- **Links:** TMDB gives no deep links, so each button opens that service's own search with the title filled in. The five search addresses were checked by hand in a browser on 19 Dec 2026. SonyLIV needs `?q=`, not `?searchTerm=`.
**Where it shows**
- Ballot cards and Quick Pick cards: a quiet "On Netflix · Prime Video" line.
- After a film is chosen (rooms, Quick Pick, Movie Battle) and in film details:
  - one button per subscription service, the first prominent;
  - rentals as plain links;
  - a "Streaming info from JustWatch, checked 19 Dec" credit.
- No fresh option: "Copy movie title" stays, with an honest note.
- The "On the big screen" services filter, built earlier and hidden without data, now appears in room settings, Quick Pick and Battle.
**Mapping** Ads plans count as the service. JioCinema and Disney+ Hotstar count as JioHotstar. "Amazon Video" is Prime's rental store. Other services, such as Apple TV, MUBI or Amazon channels, are ignored.
**First fetch (19 Dec 2026)**
- 3,443 films, 0 failures.
- 1,852 are on at least one of the five subscriptions: Netflix 595, Prime Video 718, JioHotstar 832, SonyLIV 142, ZEE5 130.
- Prime rentals: 1,148.
**Measurement** A tap on a service button counts as `provider` once per single-screen session, after a choice ("Opened a streaming service" on the dashboard). Rooms already counted provider clicks. A tap is not proof of playback.
**Terms** Checked 19 Dec 2026 against developer.themoviedb.org (watch providers, FAQ) and themoviedb.org/api-terms-of-use:
- watch-provider data must be credited to JustWatch;
- caching is allowed for up to six months;
- free use is non-commercial;
- TMDB content must not go to AI systems. The script prints counts and service names only (D-014).
**Setup** The Action needs a `TMDB_API_KEY` repository secret. It also needs the repository setting that lets Actions create pull requests. Its pull requests are opened with the Actions token, so CI doesn't run on them automatically. They change one data file. The Vercel preview still builds.
**Rejected**
- A human check per film: it can't keep 3,443 films inside seven days.
- Live API calls: an outage would break a movie night.
- Scraping services: forbidden.
- Auto-merging the refresh: production changes stay Rigved's merge.
**Revisit** If the refresh pull request is regularly merged late, consider a longer freshness window. That would loosen a CLAUDE.md rule, so it is Rigved's call.

### D-026 · Three homepage versions, one at random per page load

**Date** 19 Dec 2026 · **By** Rigved (request), Claude (build)
**Decision** Rigved asked for several homepage versions, "each prioritising one of the 3 options", changing on every reload. The server picks one uniformly at random on each load, among the modes switched on:
- **3 films first:** "Still deciding what to watch?"
- **Movie Battle first:** "Let the films fight it out."
- **Private vote first:** "Less scrolling. More watching."
Each leads with its own big button, and the other two sit beside it as quieter options. With both pilot switches off, the original homepage shows unchanged.
**Why** It answers D-024's open question. On the old homepage, "Show us 3 films" always led, so its tap share was inflated by position. Rotating the lead gives each mode the same placement and makes the modes comparable.
**Measurement** All counts are daily, under `dim 'home'`, with no identifier:
- views and taps per version;
- the version travels to the mode it opens (`?home=` for Quick Pick and Battle, read once and removed from the address; a `home` column on the room);
- starts and chosen films are counted per version.
The dashboard's "Homepage versions" table shows chose a film ÷ views per version, the headline comparison. Migration `0006_home_versions.sql` adds a nullable `home` column to `app.rooms` and `app.solo_sessions`. It holds one of three fixed words and is deleted with the row.
**Forced versions** `/?v=quick|battle|room` shows a given version for checking or sharing. Such visits are left out of the counts.
**Claude's caution** With a handful of groups, the per-version differences will be noise. Read it after at least a few dozen chosen films per version.
**Rollback** Turn both pilot switches off for the original homepage, or revert this change. The migration is additive and can stay.
