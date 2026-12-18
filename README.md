# Flicksy

**Five friends. One film. Three minutes.**

Flicksy helps a group pick tonight's movie. One person opens a room and shares a link. Everyone votes privately on the same short list of films from their own phone. Any No is a veto. Flicksy recommends the film nobody refused, explains why in plain counts ("Three want this and two are happy with it"), and the host confirms it on every phone.

No app, no signup, no streaming. It picks, then gets out of the way.

| | |
|---|---|
| **Live** | https://flicksy-wheat.vercel.app (early pilot, fictional demo films) |
| **Stage** | Milestones 1 and 2 of 4 done: complete multiplayer decision, plus the phone-ready design, filters, QR and share sheet, and handling of friends who drop out. Milestone 3 in progress: 1,500 real Hindi and English films with posters, genre and era filters. Milestone 4 (measurement, cleanup, rate limits) built and in review. Next: the first five-phone test |
| **Pitch** | [`pitch/Flicksy-vision.pdf`](pitch/Flicksy-vision.pdf), two pages for friends |

## Try it

1. Open the live link on a laptop, type a name, press **Start a movie night**.
2. Press **Invite friends** to share the link to WhatsApp, or let friends in the room scan the QR code. They press **Join**. Filters (language, length, mood, genres to include or rule out, release era) are optional and show how many films are left.
3. The host presses **Start voting**. Everyone votes and presses **Finish voting**.
4. Everyone sees the same pick. The host presses **We're watching this**.

## How it's built

One Next.js (TypeScript) app on Vercel in Mumbai, with Supabase Postgres in Mumbai. Rooms poll a small snapshot every couple of seconds. The voting rules are enforced inside database transactions, so seats, votes and the final decision stay correct when many people tap at once. No AI services and no third-party tracking.

| Read this | For |
|---|---|
| [VISION.md](VISION.md) | Why Flicksy exists, who it's for, what counts as success |
| [CLAUDE.md](CLAUDE.md) | What to build now (the MVP brief) |
| [BUILD_STATUS.md](BUILD_STATUS.md) | What works, test results, known issues, next action |
| [docs/five-phone-test.md](docs/five-phone-test.md) | Plan for the first real movie-night test |
| [DECISIONS.md](DECISIONS.md) | Decisions, reasons and rejected alternatives |
| [INFRASTRUCTURE.md](INFRASTRUCTURE.md) | Environments, deploys, secrets handling, recovery |

## Develop locally

Needs Node 24 and PostgreSQL 17 (`brew install postgresql@17 && brew services start postgresql@17`).

```bash
createdb flicksy_dev && createdb flicksy_test && createdb flicksy_e2e
cp .env.example .env.local
npm install
npm run db:migrate
npm run build && npm run start      # http://localhost:3000
```

Checks (also run by GitHub Actions on every pull request):

```bash
npm test             # unit + service tests on Postgres
npm run test:e2e     # Playwright, separate browser contexts
npm run lint && npm run typecheck && npm run format:check
```

## How changes ship

Work happens on branches. Every branch gets a Vercel preview backed by the staging database. Merging a pull request into `main` releases to production. Secrets live in Vercel and never in this repository.
