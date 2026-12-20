# Flicksy

**Five friends. One film. Three minutes.**

Flicksy helps a group pick tonight's movie. One person opens a room and shares a link. Everyone votes privately on the same short list of up to 10 films from their own phone. Any No is a veto. Flicksy recommends the film nobody refused, explains why in plain counts ("Three want this and two are happy with it"), and the host confirms it on every phone.

No app, no signup, no streaming. It picks, then gets out of the way.

| | |
|---|---|
| **Live** | https://flicksy-wheat.vercel.app (early pilot, 3,443 real Hindi and English films) |
| **Stage** | Milestones 1–4 and the discovery sprint are live. That covers the multiplayer decision, the phone-ready redesign, real films and measurement. It also covers a discovery deck that deals fewer obvious hits, a "less obvious picks" rescue when a round is lost to *Seen it*, and 1,761 more well-rated films so decks aren't all famous titles ([docs/discovery/REPORT.md](docs/discovery/REPORT.md)). A private founder analytics dashboard is live for Rigved ([D-020](DECISIONS.md)). Deck policy D picks films that fit the request first, keeps the most-seen ones out and adds a "Skip the obvious ones" toggle ([docs/recs/REPORT.md](docs/recs/REPORT.md), [D-022](DECISIONS.md)). A lower vote floor for Hindi only added 182 Hindi films, for 3,443 in all ([docs/recs/hindi-supply.md](docs/recs/hindi-supply.md), [D-023](DECISIONS.md)). A **single-screen pilot** is live: the homepage offers *Show us 3 films* (Quick Pick, three films to talk about), *Movie Battle* (an 8-film knockout the group argues out loud) and *Vote privately* (the room) ([D-024](DECISIONS.md), [docs/pilot/observation-plan.md](docs/pilot/observation-plan.md)). Each page load shows one of three homepage versions at random, each leading with one of those ([D-026](DECISIONS.md)). Chosen films show **where to watch in India** (Netflix, Prime Video, JioHotstar, SonyLIV, ZEE5), and groups can filter by service, from JustWatch data refreshed twice a week ([D-025](DECISIONS.md)). Next: the first five-phone test and three observed groups |
| **Pitch** | [`pitch/Flicksy-vision.pdf`](pitch/Flicksy-vision.pdf), five phone-sized pages for friends: what Flicksy is, the three ways to pick (Quick Pick, Movie Battle, the private vote), how the pick is decided, where to watch, and what’s coming next. Famous real films appear as our own title cards. `node scripts/make-pitch.mjs --posters` makes a private edition with the real posters, which is not committed. Its QR code is tagged `?src=warm`. `node scripts/make-pitch.mjs --stories` also writes 1080 × 1920 images for WhatsApp status |

## Try it

1. Open the live link on a laptop, type a name, press **Start a movie night**. The poster fan on the home page deals in a new film every 10 seconds, drawn from the most-voted Hindi and English films, and every visit gets its own line-up. Swipe it, tap a poster, or use the arrows to flip through it yourself ([D-021](DECISIONS.md)).
2. Press **Invite on WhatsApp** or let friends scan the QR code. They press **Join**. Filters (language, length, mood, genres, era) are optional; if too few films fit, Flicksy offers the smallest change as a one-tap preview. **Skip the obvious ones** leans the deck away from the films most people have already seen without removing anything.
3. The host presses **Start with N**. Everyone votes and presses **Finish voting**.
4. Everyone sees the same pick. The host presses **We're watching this**. If nothing works because the group had seen most of the films, the host can deal **Same mood, less obvious picks**.
5. Lost the tab? The home page shows **Return to your room** in the same browser.

## Single-screen pilot (live since 19 Dec 2026, behind switches)

Some groups enjoy arguing about what to watch. The pilot tests whether one shared screen can make that argument fun and still end with a film ([D-024](DECISIONS.md)). With `FLICKSY_QUICK_PICK=on` and `FLICKSY_BATTLE=on` the homepage asks "Still deciding what to watch?" and offers three ways in:

- **Show us 3 films** (`/pick`): three films with one plain reason each. *Seen it · swap* replaces one film, *Three more* replaces all three, and *Undo* reverses the last change. A film already shown is never dealt again.
- **Movie Battle** (`/battle`): everyone backs a film, Flicksy deals wildcards up to 8, then a knockout of seven matches. The group argues, and the person holding the device taps the winner, flips a coin or rules a film out. It ends with *Tonight's champion* and the path it took.
- **Vote privately**: the existing room, unchanged.

Each page load shows one of three versions of the homepage at random ([D-026](DECISIONS.md)): "Still deciding what to watch?" leads with *Show us 3 films*, "Let the films fight it out." with *Movie Battle*, and "Less scrolling. More watching." with the private vote. The other two ways in sit beside the lead. `/?v=quick`, `/?v=battle` or `/?v=room` shows one version without counting it. The founder dashboard compares versions on films chosen per view.

Both switches are on in production. Turning both off restores the previous homepage exactly, and rooms are unaffected either way. Counts per mode appear on the founder dashboard; no titles, searches or brackets are stored.

```bash
# local pilot demo: demo films, both switches on, http://127.0.0.1:3400
export PILOT_DB=postgres://localhost:5432/flicksy_pilot
createdb flicksy_pilot && DATABASE_URL_UNPOOLED=$PILOT_DB npx tsx scripts/migrate.ts
DATABASE_URL=$PILOT_DB DATABASE_URL_UNPOOLED=$PILOT_DB FLICKSY_CATALOG=demo FLICKSY_QUICK_PICK=on FLICKSY_BATTLE=on npx next dev -H 127.0.0.1 -p 3400
```

## Where to watch (D-025)

Films show which of Netflix, Prime Video, JioHotstar, SonyLIV and ZEE5 have them on a subscription in India. Rentals are shown separately. A button opens that service's own search for the title. The services filter ("On the big screen") narrows any deck to the services on your screen. Data comes from TMDB's India watch providers (by JustWatch) and counts as unknown seven days after it was fetched, so links and the filter disappear rather than mislead.

```bash
npm run catalog:providers   # fetch India data for every film into catalog/real/providers.json (prints counts only)
```

A GitHub Action, *Refresh streaming data*, runs this on Monday and Thursday mornings and keeps one pull request up to date. Merge it to put the fresh data in production. It needs the `TMDB_API_KEY` repository secret.

## How it's built

One Next.js (TypeScript) app on Vercel in Mumbai, with Supabase Postgres in Mumbai. Rooms poll a small snapshot every couple of seconds. The voting rules are enforced inside database transactions, so seats, votes and the final decision stay correct when many people tap at once. No AI services and no third-party tracking. Analytics lives in the same database as daily counts with no identifiers (see "Founder dashboard" below).

| Read this | For |
|---|---|
| [VISION.md](VISION.md) | Why Flicksy exists, who it's for, what counts as success |
| [CLAUDE.md](CLAUDE.md) | What to build now (the MVP brief) |
| [BUILD_STATUS.md](BUILD_STATUS.md) | What works, test results, known issues, next action |
| [docs/five-phone-test.md](docs/five-phone-test.md) | Plan for the first real movie-night test |
| [DECISIONS.md](DECISIONS.md) | Decisions, reasons and rejected alternatives |
| [docs/discovery/REPORT.md](docs/discovery/REPORT.md) | Why decks felt obvious, deck policies A/B/C compared, what to pilot |
| [docs/recs/REPORT.md](docs/recs/REPORT.md) | Deck policy D: root cause, before and after, blind test, local tags, rollback |
| [docs/recs/hindi-supply.md](docs/recs/hindi-supply.md) | How many more Hindi films TMDB could add, by genre and length (counts only), and the proposal |
| [docs/pilot/observation-plan.md](docs/pilot/observation-plan.md) | Five minutes with each of three groups using the single-screen pilot |
| [INFRASTRUCTURE.md](INFRASTRUCTURE.md) | Environments, deploys, secrets handling, recovery |

## Founder dashboard

A private, phone-friendly dashboard at `/admin/analytics` answers: how many groups chose a film, where groups drop out, how many said they pressed play, which link brought the groups that finished, and what to check next. It covers acquisition, recommendations, timing and data quality, with every rate shown as "n of d".

- **Access:** owner passphrase (`FLICKSY_ADMIN_KEY`, set on Vercel), entered once on `/admin/login`. Without the key the admin area doesn't exist (404).
- **Sample:** `/admin/analytics/demo` shows clearly labelled fictional data.
- **Sources:** share `/?src=ig`, `/?src=warm` or `/?src=partner`; guests' "Host your own" link is `/?src=next`.
- **Terminal:** `npm run report` prints the same readout.

How it counts, what it never measures, rollout and rollback: [DECISIONS.md D-020](DECISIONS.md) and [INFRASTRUCTURE.md](INFRASTRUCTURE.md#measurement-and-the-founder-dashboard-d-020). Screens: [docs/analytics](docs/analytics).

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
npm run report       # founder readout (add --range 30d, --internal or --csv)
```

Deck experiments (no code edits needed):

```bash
npm run recs:compare        # previous default (b) vs new (d) vs d + tags (e), numbers and opaque ids → docs/recs/compare.md
npm run recs:blind          # blind taste test page, titles, votes in memory only → reports/ (git-ignored)
FLICKSY_DECK=b npm run start   # pick the deck policy: d (default), b (previous default, rollback), e (d + local tags), a, c
npm run tags:enrich -- --catalog demo --sample 6   # local tone tags via Ollama on 127.0.0.1 (optional, offline)
```

Catalogue supply, offline and read-only (needs the TMDB token in `~/.config/flicksy/secrets.env`, writes nothing, prints counts only):

```bash
npm run catalog:discover -- --dry-run --lang hi --gates 50:6.5,20:6.0 --to-rank 6000
```

## How changes ship

Work happens on branches. Every branch gets a Vercel preview backed by the staging database. Merging a pull request into `main` releases to production. Secrets live in Vercel and never in this repository.
