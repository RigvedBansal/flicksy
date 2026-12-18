# Flicksy | Build status

Short, current record of where the build stands. Update after every milestone or significant change. Last updated 18 December 2026.

## Next action

Milestone 2 (usable in a hostel) on a new branch: visual design, filters panel, QR and share sheet, inactive-guest handling, host-away fresh room, playback follow-up. Rigved can share the pitch PDF (`pitch/Flicksy-vision.pdf`) with friends; the live app still uses fictional demo films.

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

## Test results (18 Dec 2026, all run, all passing)

- `npm test`: 32 passed. Ranking (CLAUDE.md table, reordered participants, all veto, all Fine, ties, one eligible, incomplete ballots), deck (filters, unknown values, mood, franchise cap, stable seed, short deck, limit message), labels, and service tests on real Postgres: full two-person decision, refresh and simulated process restart, repeated join, retried join, **two people racing for seat six (one wins)**, late joiner blocked, forwarded link has no host powers, duplicate and out-of-order votes, old round's delayed vote rejected, incomplete ballot rejected, no edits after submit, **guest snapshot leaks no votes or credentials**, all-Fine flagged as open, **two host tabs confirming different films (one wins)**, ineligible confirm rejected, None of these → fresh deck without repeats → then filters required, expiry blocks writes.
- `npm run test:e2e` (Playwright, Chromium, Pixel 7 viewport, separate browser contexts): 3 passed, repeated 3x = 9/9. Covers host + guest full flow, link opening doesn't take a seat, guest reload mid-ballot resumes on the right card, both see the same pick and confirmed film, both survive reload, late visitor turned away, guest gets 403 on host actions, cross-site write blocked, noindex and no-referrer headers present.
- `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`: clean.
- All browser tests are simulated (headless Chromium). No physical phone tested yet.

## Pitch for friends

`pitch/Flicksy-vision.pdf` (2 pages, A5), built from `pitch/pitch.html` with `node scripts/make-pitch.mjs`. States plainly that the app is an early pilot with demo films and invents no numbers. The second timeline is labelled as the goal, not a result.

## Bugs found and fixed during testing

1. Fast taps: replies arriving out of order overwrote newer saved votes in the browser, which disabled Finish. Now each reply updates only its own film, guarded by sequence number.
2. Reload mid-ballot: a vote in flight during reload came back as "didn't save" and blocked Finish. Restored votes are now resent automatically (server ignores duplicates); Retry only appears if the resend fails.

## Known limitations

- Visuals are deliberately plain (Milestone 2). Disabled button text has poor contrast.
- No filters UI, QR, share sheet, inactive-guest exclusion, host-away fresh room or playback question yet (Milestone 2). The service has no exclusion endpoint yet.
- Demo catalogue only (fictional, labelled DEMO). No importer yet (Milestone 3).
- No measurement events, cleanup job or rate limiting yet (Milestone 4). The `events` table exists but nothing writes to it.
- No physical-phone test yet. The five-phone test can now run on production.
- Production contains three test rooms from the post-release browser check (demo traffic, expire after two hours).

## Open questions for Rigved

1. PostHog: Claude recommends deferring it (DECISIONS.md D-006). Agree or override?
2. Optional anonymous browser ID for measurement: opt-in (Claude's default) or opt-out with notice?
3. GitHub Student Developer Pack: claim it so `main` can be protected on the private repo?
