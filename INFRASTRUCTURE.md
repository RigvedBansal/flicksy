# Flicksy | Infrastructure

How Flicksy is built, hosted, deployed and recovered. No secrets live in this file or anywhere in the repository. Decisions and their reasoning are in DECISIONS.md. Last reviewed 18 December 2026.

## Status at a glance

| Piece            | Intended                                                                    | Current state                                           |
| ---------------- | --------------------------------------------------------------------------- | ------------------------------------------------------- |
| Source control | Private GitHub repo `RigvedBansal/flicksy` | Created 18 Dec 2026. `main` holds the Milestone 1 bootstrap commit. Branch protection not available without GitHub Pro |
| Hosting | Vercel, Hobby (free), region Mumbai `bom1` | Production live at https://flicksy-wheat.vercel.app since 18 Dec 2026. Connected to GitHub. Previews protected by Vercel login, automation bypass enabled for tests |
| Database | Supabase Postgres, free plan, region Mumbai `ap-south-1` | `flicksy-staging` (ref `tveynarusrrsnwghftwy`) and `flicksy-prod` (ref `ltjjevthtxyvrpwjbqkz`) created and migrated. Data API cannot see schema `app` (verified). Two older unrelated paused projects untouched |
| Local database | Homebrew PostgreSQL 17 | Running as a login service. Databases `flicksy_dev`, `flicksy_test`, `flicksy_e2e` |
| Movie data       | Bundled fictional catalogue now, TMDB-assisted curated catalogue later      | Fictional catalogue written. No TMDB key                |
| Analytics        | Own `events` table plus local report. PostHog deferred (DECISIONS.md D-006) | Not built yet                                           |
| Error monitoring | Sentry, deferred until the first preview deploy                             | Not set up                                              |

## Architecture

```
Phones / laptop browser
        │  HTTPS, plain JSON requests, ~2 s polling while the room is open
        ▼
Vercel (Next.js app: pages + /api routes, Node runtime, region bom1)
        │  Postgres wire protocol via Supabase transaction pooler (port 6543)
        ▼
Supabase Postgres (ap-south-1), tables in a private schema `app`
```

- One Next.js TypeScript application. No separate backend, queue, vector store or AI service.
- The browser never talks to Supabase directly. No Supabase keys are shipped to the browser. The `app` schema is not exposed through Supabase's Data API, so the public anon key cannot read rooms even if someone finds it. Row Level Security is also enabled with no policies as a second lock.
- Server code connects with a single `DATABASE_URL` using the `postgres` driver with prepared statements off, as required by the transaction pooler.
- All room rules (membership, phase, seat limit, one decision per room) are enforced in SQL transactions and constraints, so they hold even when many serverless instances run at once.
- Times come from the database server clock (`now()`), never from the phone.

## Environments

| Environment       | Runs on                                              | Database                                                 | Who sees it                                                        | How it updates                                                           |
| ----------------- | ---------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Local development | Rigved's Mac, `npm run dev`                          | Local Postgres `flicksy_dev`                             | Only this Mac                                                      | On save                                                                  |
| Automated tests   | Mac and GitHub Actions                               | Throwaway Postgres `flicksy_test` / CI service container | Nobody                                                             | Every test run                                                           |
| Preview           | Vercel preview deployment per branch or pull request | Supabase project `flicksy-staging`                       | Anyone with the preview link, protected by Vercel login by default | Automatically on every push to a non-main branch                         |
| Production        | Vercel production                                    | Supabase project `flicksy-prod`                          | Public                                                             | Only when a pull request is merged into `main`, after Rigved approves it |

Preview and production never share a database. Production data is never copied into staging.

## Release workflow

1. Claude works on a branch named `feat/...` or `fix/...`, never directly on `main`.
2. Every push runs CI: format check, lint, type check, unit and state tests, production build, browser tests against Postgres.
3. Vercel builds a preview. Database migrations for staging run as part of that pipeline (see below).
4. Claude runs the end-to-end suite against the preview URL and posts the results in the pull request.
5. Rigved reviews the preview and approves the pull request. Merging into `main` is the production release.
6. After the production deploy, Claude runs the smoke test against production and records the outcome in BUILD_STATUS.md.

Branch protection on a private repository needs GitHub Pro (free through the GitHub Student Developer Pack). Until then, the rule "never push to main, release only by merging an approved pull request" is a working agreement recorded in CLAUDE.md.

## Database migrations

- Plain SQL files in `db/migrations/NNNN_name.sql`, applied in order by `npm run db:migrate`, which records applied files in `app.schema_migrations`. Each migration runs in a transaction.
- Migrations must be backwards compatible with the code currently in production (add first, remove later), because Vercel switches traffic to the new code after the migration has run.
- Staging migrates automatically before a preview build. Production migrates in the production build step, using the production `DATABASE_URL_UNPOOLED` (direct connection, needed for DDL).
- Never edit a migration that has run in production. Write a new one.

## Environment variables

Names only. Values live in Vercel (per environment), in `.env.local` on the Mac (git-ignored), and nowhere else. `.env.example` lists every name with placeholders.

| Name                    | Local                | Preview                  | Production        | Notes                                            |
| ----------------------- | -------------------- | ------------------------ | ----------------- | ------------------------------------------------ |
| `DATABASE_URL`          | local Postgres       | staging pooler URL       | prod pooler URL   | Server only                                      |
| `DATABASE_URL_UNPOOLED` | same as above        | staging direct URL       | prod direct URL   | Migrations only                                  |
| `FLICKSY_PUBLIC_ORIGIN` | blank or LAN address | blank (uses preview URL) | production domain | Builds invite links                              |
| `FLICKSY_TRAFFIC`       | `internal`           | `internal`               | `pilot`           | Separates test from real traffic                 |
| `FLICKSY_CATALOG`       | `demo`               | `demo` or curated file   | curated file      | Demo data is always labelled                     |
| `FLICKSY_EXPERIMENT`    | `baseline-v1`        | `baseline-v1`            | `baseline-v1`     | Attached to every event                          |
| `CRON_SECRET`           | any value            | generated                | generated         | Protects the cleanup endpoint                    |
| `TMDB_API_READ_TOKEN`   | optional             | not set                  | not set           | Used only by the offline catalogue import script |
| `SENTRY_DSN`            | not set              | later                    | later             | Deferred                                         |

Secret handling rules: secrets are entered by Rigved into a terminal prompt or the provider dashboard, or generated by Claude and piped straight into `vercel env add`, never pasted into chat or committed. A secret scan runs in CI.

## Addresses

- Production: https://flicksy-wheat.vercel.app (Vercel assigned this name because `flicksy.vercel.app` belongs to another project). A custom domain would cost money and needs Rigved's approval.
- Previews: one per branch, listed on the pull request by the Vercel bot. Require Vercel login.

## Where secrets live

- **Vercel**: `DATABASE_URL` and `DATABASE_URL_UNPOOLED` per environment, stored as Sensitive (unreadable after saving).
- **Rigved's Mac**: `~/.config/flicksy/secrets.env` (permissions 600, outside the repo). Holds both Supabase database passwords, the four connection strings and `VERCEL_AUTOMATION_BYPASS`. This is the recovery copy. If the Mac is lost, reset the database passwords in the Supabase dashboard and update Vercel.
- **Never**: the repository, chat, CI logs. GitHub Actions needs no secrets (it uses its own throwaway Postgres). Gitleaks scans every pull request.
- Connection strings use Supabase's IPv4 pooler `aws-0-ap-south-1.pooler.supabase.com`: port 6543 (transaction mode) for the app, port 5432 (session mode) for migrations. The direct `db.<ref>.supabase.co` host is IPv6-only on the free plan, so it is not used.

## Running browser tests against a deployment

```bash
set -a; source ~/.config/flicksy/secrets.env; set +a
E2E_BASE_URL=https://<preview-url> npx playwright test
```

## Scheduled jobs

- `/api/cron/cleanup` runs once a day via Vercel Cron (the Hobby plan allows daily jobs). It deletes room details and ballots for rooms that expired, and closes rooms past expiry. Room creation also triggers an opportunistic cleanup, so deletion normally happens well within 24 hours of expiry.
- The same job keeps the production Supabase project active, which matters because free projects pause after a week without activity.

## Free tier limits and what we will hit first

Checked 18 December 2026 against official pages. Recheck before relying on exact numbers.

| Limit                             | Value                                                                                  | Our expected use                                                     | When it bites                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Vercel Hobby function invocations | 1,000,000 per month                                                                    | About 750 requests per five-person room with 2 s polling             | Roughly 1,300 rooms per month. The 10,000-user plan needs about 350–500 started rooms per month, so fine with headroom |
| Vercel Hobby Active CPU           | 4 hours per month                                                                      | 375k requests at ~20 ms is about 2 hours                             | Likely the first real ceiling. Mitigation: cheap "nothing changed" responses, slower polling while waiting             |
| Vercel Hobby usage terms          | Personal, non-commercial only                                                          | Free student pilot                                                   | The moment Flicksy earns money (ads, payments, sponsorship), move to Pro, about $20 per month                          |
| Vercel over-limit behaviour       | Hobby team can be paused, and does not resume by itself                                |                                                                      | Watch usage weekly once real traffic starts                                                                            |
| Supabase free projects            | 2 per account (paused ones excluded)                                                   | staging + prod                                                       | Uses both slots. Check you have no other active free projects                                                          |
| Supabase inactivity               | Free projects pause after about one week idle                                          | Daily cron keeps prod awake. Staging may pause between work sessions | Resume staging from the dashboard. Fine                                                                                |
| Supabase database size            | 500 MB per project                                                                     | Rooms are deleted within a day. Events are tiny                      | Not a concern before 10,000 users                                                                                      |
| TMDB API                          | Free for non-commercial use with attribution. Commercial use needs a written agreement | Catalogue curation only                                              | Same trigger as Vercel: any revenue                                                                                    |

Sources: [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Vercel terms](https://vercel.com/legal/terms), [Supabase pricing](https://supabase.com/pricing), [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [TMDB API terms](https://www.themoviedb.org/api-terms-of-use), [TMDB FAQ](https://developer.themoviedb.org/docs/faq).

## Scaling risks on the way to 10,000 activated users

1. **Polling cost on serverless.** Fine for the pilot. If Active CPU nears the limit, first return a tiny "unchanged" response keyed on the room revision, then poll every 4 s while someone is only waiting. Supabase Realtime is a later option, not a default.
2. **Free projects pausing.** A paused production database means a dead link in a WhatsApp group. The daily cron mitigates this. Move prod to Supabase Pro (about $25 per month) only with Rigved's approval, once weekly real rooms are steady.
3. **Commercial use clauses.** Vercel Hobby and TMDB's free licence both stop at revenue. Budget for both before any monetisation experiment.
4. **India latency.** Vercel's default function region is the US. Functions must be pinned to Mumbai next to the database, otherwise every tap crosses the world twice.
5. **Catalogue availability freshness.** Streaming availability changes. Data older than seven days counts as unknown. Someone has to refresh the curated catalogue weekly during the pilot.
6. **Data protection.** India's DPDP Act applies to personal data of Indian users. We minimise what we collect: no accounts, no names kept beyond 24 hours after expiry, optional pseudonymous browser ID only with consent.

## Recovery procedures

| Problem                              | What to do                                                                                                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bad production deploy                | In Vercel, promote the previous production deployment (Instant Rollback). Then fix forward on a branch                                                                                                   |
| Bad migration                        | Write a new corrective migration. Restore only if data was destroyed                                                                                                                                     |
| Data loss in production              | Free plan has no point-in-time recovery. A daily logical backup of the `app` schema (excluding ballots) is planned before the pilot. Rooms are short-lived, so the main loss would be measurement events |
| Production database paused           | Supabase dashboard → project → Restore. Takes a few minutes                                                                                                                                              |
| Leaked secret                        | Rotate it at the provider, update Vercel env vars, redeploy. Check GitHub history and remove the commit if it was ever pushed                                                                            |
| Vercel Hobby team paused for overuse | Wait for the reset or upgrade with Rigved's approval. Prevent by watching the usage page weekly                                                                                                          |

## Accounts and tools

| Service  | Account owner                            | Login status on this Mac     |
| -------- | ---------------------------------------- | ---------------------------- |
| GitHub   | RigvedBansal                             | `gh` authenticated           |
| Vercel | Rigved | CLI logged in |
| Supabase | Rigved | CLI logged in |
| TMDB     | to create when curating real films       | none                         |
| PostHog  | deferred                                 | none                         |
| Sentry   | deferred                                 | none                         |

## Catalogue setting (18 Dec 2026)

`FLICKSY_CATALOG` is no longer set on Vercel (removed from Preview and Production with Rigved's approval), so deployments use the real catalogue `catalog/real/catalog.json`. Tests set `FLICKSY_CATALOG=demo` themselves. The TMDB credential lives only in `~/.config/flicksy/secrets.env` on Rigved's Mac. The app never calls TMDB at runtime; posters load from image.tmdb.org.

## Daily cleanup (Milestone 4)

Vercel Cron calls `GET /api/cron/cleanup` daily at 21:30 UTC (03:00 IST), per `vercel.json`. Vercel sends `Authorization: Bearer $CRON_SECRET`, and the route refuses without it. Hobby plan crons run once a day, at some point within the scheduled hour. To run it by hand against a database: `DATABASE_URL=... npm run db:cleanup`. Check results in Vercel → Logs, filtered to `[flicksy] cleanup`.

## Measurement

`DATABASE_URL=<prod session URL from ~/.config/flicksy/secrets.env> npm run report -- --days 7` (read only). Set `FLICKSY_TRAFFIC=pilot` on Vercel Production when the real pilot starts. Until then, production rooms count as `internal`.
