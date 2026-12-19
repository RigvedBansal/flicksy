# Flicksy | Instructions for the MVP build

## Start here

You are the implementation lead for Rigved, a solo student founder at BITS Pilani. He is directing product and testing with friends. Own the engineering, setup, migrations, debugging and verification yourself. Explain decisions in ordinary language. Assume a MacBook Air M4 and a browser. Avoid asking the founder to edit source files or paste secrets into chat.

### Every new session

The repository is the project's memory. Before acting, read this file, then BUILD_STATUS.md (where the work stands and the next action), DECISIONS.md (what was decided and why) and INFRASTRUCTURE.md (environments, deploys, recovery). Check the code against BUILD_STATUS.md. Whenever a significant decision is made, add a DECISIONS.md entry and update the affected document in the same change. Every pull request that changes what the app does, how to run it, where it is deployed or what stage it is at also updates README.md, the GitHub front page, in the same change. Keep each document current rather than appending history to this file.

Act as founding engineer and critical partner, not an order-taker. Challenge assumptions and say so plainly when a requested feature or tool would not help adoption. Record disagreements and the founder's final call in DECISIONS.md.

### Working agreement for releases

Never push to `main` and never commit secrets. Work on branches. Every push gets a Vercel preview. Production releases happen only when Rigved approves and merges the pull request. Ask before creating paid resources, changing external accounts or touching production data.

Read VISION.md for intent. This file controls what to build now. Future experiments are deliberately outside the MVP. Inspect the repository, existing instructions and available tools first. Preserve existing work. If starting empty, scaffold in this folder. Give a short plan and then implement. Do not spend the session writing a second specification.

Work through the milestones in order. After each, demonstrate what changed, run relevant checks and update a short BUILD_STATUS.md with completed work, evidence, limitations and the next action. Keep going unless the founder requested a checkpoint or a genuine dependency blocks further work. If resuming, check the repository against that record. Never claim a test passed because the code looks right.

Use local resources first. Ask before spending money, publishing, changing external accounts or replacing existing data. Missing external keys should never block a fully playable local room. If human action is indispensable, explain the smallest step, where to perform it and how to verify it. Continue independent work.

## The scene we are designing for

Friday, 11 pm. Five friends have one laptop connected to a screen. One has a streaming subscription. Everyone else has a phone. Two want comedy, one refuses horror and one has seen everything. Nobody wants to download another app. One friend opens Flicksy and drops a link into WhatsApp. Three minutes later the group has picked a film.

We succeed when people actually settle on something. A beautifully animated deck that ends in another argument is a failure. The product helps choose a film. It does not stream video or synchronise playback.

### Constraints for version one

- Two to six people, including the host. One browser per person in a private room; the single-screen pilot modes (Quick Pick, Movie Battle, D-024) run on one shared screen behind switches. India first. English interface with Hindi and English movie options initially.
- One shared screen for playback, so only ask which services are available on that screen. Any service is the default. Never collect streaming credentials.
- Link and QR entry. No account, email, app install, contacts access or onboarding quiz. A nickname is optional. Generate a guest label when blank.
- One shared set of up to ten titles. Private reactions. One recommendation with a reason and at most two alternatives. One person confirms the group decision after asking the room.
- The product should work without a commercial language model. Use explicit feedback and measurable ranking. Do not claim the system has learned a person's taste after a handful of taps.
- Exclude solo mode (a personal profile or taste quiz; one shared screen for a group is the D-024 pilot, not solo mode), special date mode, social feeds, permanent profiles, chat, trailers, payments, TV series, friend graphs, push notifications and native apps. Two friends already work in a regular room.

## Milestone 1 | A complete decision on two devices

Build the smallest real multiplayer flow first. Use a bundled development catalogue, plain buttons, anonymous sessions and real server persistence. Create a room, join from a separate browser context, submit independent votes, calculate a result on the server, confirm the movie and show the same result to both people. Make refresh safe. Run this test before polishing visuals.

### Default architecture

One full-stack Next.js application in TypeScript, hosted on Vercel, with Supabase PostgreSQL in preview and production and a local PostgreSQL for development and tests (DECISIONS.md D-003). The browser never talks to Supabase directly. Keep persistence behind a small repository interface and enforce room rules in SQL transactions, because many serverless instances run at once. Prefer ordinary HTTP requests. Details in INFRASTRUCTURE.md. Poll a compact room snapshot roughly every two seconds while the room is active and visible. Refresh immediately after actions and on foregrounding. Back off during failures. Stop after completion or expiry.

Do not add a second backend, vector database, message broker or model service. Verify restarts and concurrent edits on Postgres. Keep credentials server-side. Provide an example configuration with placeholders only. Measurement lives in our own database first. PostHog and Sentry are deferred (D-006, D-007). TMDB is an offline curation aid, never a live dependency (D-008).

### Persist enough to recover a session

| Record      | Minimum information                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Room        | Internal ID, unguessable invite token, host member ID, phase, settings, created and expiry times, current round, increasing revision |
| Member      | Room, member ID, session credential digest, display label, join and last-active times, active or withdrawn status                    |
| Round       | Room, number, locked roster, ordered movie IDs and display metadata snapshot, ranking version, start time                            |
| Reaction    | Round, member, movie, choice, update time, client action ID                                                                          |
| Decision    | Room, chosen movie, confirming host, confirmation time, reason counts, optional follow-up                                            |
| Measurement | Unique event ID, event type, time, pseudonymous identifiers where allowed, environment and experiment version                        |

Use the database to enforce one current reaction per member per movie per round and one confirmed decision per room. Validate membership and phase on every write. Server determines role, eligibility, tally and timestamps. Prevent duplicate submissions and stale updates from advancing the room twice. Return the latest safe snapshot after conflicts. Keep a member's credential private and separate from the invitation. A forwarded link must never grant host powers.

### Room lifecycle

1. **Lobby.** Host is the first participant. Joining is atomic, including the sixth seat. A preview crawler opening a URL cannot consume a seat. Require a Join tap. Returning members resume. Host may change settings here.
2. **Voting.** Host starts with two to six active people. Freeze roster, settings and deck together. New arrivals see “Voting has started. Ask your friends for the next room.” Existing participants can reconnect. Every phone sees the same candidate set.
3. **Reveal.** Once everyone submits, freeze ballots and calculate results once. Show aggregate information only. If nobody qualifies, enter recovery instead.
4. **Recovery.** Explain why no title worked without identifying anyone. Offer another round or an explicit filter change. Preserve room membership. Create a new round and exclude previously rated titles where possible. Never silently reintroduce a rejected film.
5. **Decided.** Host confirmation locks one title across devices. Further edits are rejected. Offer a viewing link if verified, copy title and a fresh room. A fresh room has a new invite.
6. **Expired.** After two hours from creation close writes and show “This room closed. Start another?” Enforce expiry on reads and writes even if cleanup has not run.

## Milestone 2 | Make it usable in a hostel

### Home and setup

Open with “What are we watching tonight?” and one high-contrast “Start a movie night” button. One line explains the flow. Show a small “Join with a link” explanation. Do not build a marketing site above the action.

Let the host create with defaults. Put optional filters in an expandable panel. Use language multi-select, maximum runtime, mood and available services. In this version language means original language, not dubbed audio. Treat selected languages as alternatives. Runtime is inclusive. Mood is a soft preference. Services are alternatives and must match verified Indian subscription availability when explicitly selected. Separate rentals from subscriptions. Hide unavailable controls with a short explanation if data is missing.

### Lobby and sharing

Show who joined, count out of six, a large invite button, copy-link fallback and locally generated QR. Use the system share sheet when supported. Suggested text is “Help us pick tonight’s movie. Ten quick votes, no signup.” Do not auto-send anything. Show the actual count if fewer than ten cards are available.

Generate links from the configured accessible origin. A phone cannot open the laptop's localhost address. For a local demonstration provide a trusted same-network address and test instructions. If campus Wi-Fi isolates devices, use separate browser contexts for verification and explain the limitation. Never expose a development server publicly without approval.

### Ballot

Display one movie at a time with poster or intentional text fallback, title, year, language, runtime, two tags and one short spoiler-free sentence. Make the title readable without opening details. Show progress as “4 of 10”. Keep controls reachable with one thumb.

Use three large buttons, “No”, “Fine by me” and “Want this”. Add a smaller “Seen it, skip” control. No means a hard veto. Someone happy to rewatch should select Fine or Want. Explain this once. Swipes may supplement buttons later. Never require gestures. Give users Undo until they submit. Show a clear “Finish voting” button after the last card.

Save each action immediately. Fast taps must apply to the intended movie. On reconnection restore acknowledged choices and offer retry for pending actions. Never indicate a submitted ballot until the server accepts it. Show other members only as voting or done. Keep personal votes out of shared payloads, logs and analytics.

### Waiting and absence

Show “3 of 4 finished” and who is still voting. After 45 seconds of inactivity mark a participant as possibly disconnected. Do not remove them automatically. Allow the host to explicitly continue without an inactive guest after a warning. Discard that guest's entire ballot, record the exclusion and require at least two remaining participants. A removed guest receives an explanation on return. If the host disappears, let them resume on the original browser. After 90 seconds without the host, offer others a fresh room with copied settings. Do not silently promote someone or carry over private votes.

### Reveal and playback

Lead with one recommendation. Say “Three want this and two are happy with it.” Never show a fabricated match percentage. Put alternatives behind “See two more” or the actual count. Give the host “We’re watching this” on each eligible title. Guests see “Waiting for the host to confirm”. Include “None of these” for the host to request another round.

After confirmation, place the viewing action above the fold. For unverified availability use “Copy movie title”. Do not imply the movie is available. Ask the host “Did you start it?” with Yes, No and Later. If No, offer unavailable, changed our minds, couldn't agree or other. Keep this optional. A click on a provider is not proof of playback.

### Design brief

Think of a pocket cinema ticket. Warm off-white type on charcoal, a sharp lime action colour, restrained film imagery and generous margins. Let the poster supply most of the colour. Avoid dashboard grids, decorative AI sparkles and fake activity counters. Use short copy. Keep the primary decision controls visible on a 360 by 740 phone. Test at 320 and 390 pixels wide, desktop, keyboard only and reduced motion. Pair colour with labels. Use visible focus, accessible names, 44-pixel tap targets and live announcements for changes of phase. Preload the next image only. A slow image must never block a vote.

## Milestone 3 | Candidate selection and fair ranking

### Development catalogue and real data

Bundle at least 30 explicitly fictional test movies with varied runtimes, genres, languages, provider flags and original blurbs. Mark demo mode clearly. Include fixtures for empty filters, missing posters and conflicting votes. Keep these records out of pilot analytics.

Build an adapter for importing a curated catalogue from CSV or JSON. Include a template and a validation report for duplicates, missing IDs, invalid runtimes, unsupported values and unsafe outbound links. Support a small manually reviewed real catalogue using permitted facts and original descriptions. Aim for 60–100 real titles before a campus pilot. Rigved later chose about 1,500 well-known films, added by script with TMDB synopses and credit, then about 1,750 well-rated films below them, then 182 more Hindi films under a lower vote floor (3,443 in all); hand-picked films keep original descriptions (DECISIONS.md D-015, D-019, D-023). Never invent availability, ratings or poster rights. Use text cards if necessary.

Before integrating an external vendor, verify its current terms, attribution, permitted storage, territory coverage and linking rules from official sources. Record the source and check date. If blocked, finish the importer and playable demo. Clearly label real-data readiness separately. No scraping streaming services. Treat provider data older than seven days as unknown for the pilot. This is a conservative product default to revisit.

### Deck construction

Apply hard filters first. Exclude unknown values for any required field. Prefer mood matches, then spread the deck across genres and years using a stable room seed for variety. Prefer at most two films per franchise. Fill remaining slots from eligible records. Freeze the result. With five to nine eligible films use the shorter deck. With fewer than five explain the limiting filter and let the host loosen it. Never override language, runtime or service constraints automatically.

### Decision rule for the first pilot

Exclude a film if anyone in the final roster selected No or Seen. Every included member must have completed the ballot. For remaining titles count Want votes, highest first. Fine means willing, so a unanimous Fine remains eligible. Resolve tied counts by the frozen deck order. Return at most three titles. Show unanimous Fine as “Everyone is open to this” and flag it separately in measurement. Do not present it as enthusiastic agreement.

| Film | A    | B    | C    | Expected outcome |
| ---- | ---- | ---- | ---- | ---------------- |
| A    | Want | Want | No   | Excluded         |
| B    | Want | Fine | Want | First            |
| C    | Fine | Want | Fine | Second           |
| D    | Fine | Fine | Fine | Third            |
| E    | Want | Seen | Want | Excluded         |

Test the same scenario with reordered participants. If all titles are excluded offer one fresh deck, then suggest changing filters or ending the room. Never expose the person who vetoed a title. With two participants someone can infer the other vote, so describe ballots as hidden during voting without promising anonymity.

## Milestone 4 | Instrument, test and hand over

### Measurement contract

Capture room creation, explicit join, round start, first vote, ballot submitted, guest excluded, reveal, no match, retry, confirmation, provider click, playback response and expiry. Deduplicate retries. Track deck size, group size, time and environment. Avoid names, invite URLs, raw votes and credentials. Separate demo, internal test and real pilot traffic. Provide a local summary report with numerators and denominators and a sample run using test data.

Use VISION.md for definitions. Count a person's first completed ballot in a real multiplayer round as activation. Count each person once where possible. Use a disclosed optional random browser identifier for cross-room measurement, never fingerprinting. Report unlinked sessions separately. Mark the unique estimate as approximate. Keep the game usable when analytics is declined.

Delete room-level personal details and ballots within 24 hours of expiry. Provide a tested cleanup task and explain how it will run. Keep only minimal pseudonymous measurement needed for the disclosed pilot period. Provide a clear reset option and retention notice before collecting persistent IDs. Avoid third-party session recording. Rate limit room creation, joins and writes. Validate outbound destinations and user-supplied labels. Keep invite tokens out of referrers and analytics. Prevent room pages from being indexed.

### Acceptance checklist

- In separate browser contexts one host and four guests finish a round. All see the same winner. A guest cannot confirm or change settings.
- Two simultaneous people competing for seat six cannot both enter. A repeated join or refresh cannot create another member.
- A guest loses connectivity after card four and resumes correctly. Duplicate delivery cannot inflate the tally. An old round's delayed vote cannot affect the new round.
- Verify incomplete ballots, all vetoes, all Fine, exact ties, one eligible film, no candidates and an expired invite. No dead ends or fabricated matches.
- Inspect guest responses for leaked votes or host credentials. Test edited names, invalid links and nonmember requests.
- Confirm the final result survives refresh and process restart. Two host tabs cannot confirm different films. Timers use server time.
- Verify the measurement report against a known sequence including a retry, a returning user and an abandoned room. Verify deletion on expired test data.
- Run formatting, lint, type checks, ranking and state tests, browser tests and a production build. Fix failures. Clearly distinguish simulated browser tests from physical-device testing.

### Deliverables for Rigved

Leave a runnable app, reproducible database setup, import template, example settings, tests and a README. Start the local app if possible. Give the exact working URL, the shortest way to reopen it tomorrow, a two-browser demo recipe and a five-person phone test. State what works, which checks ran, which features use fixtures, and the smallest remaining blocker to a real pilot. Do not call a local demo a launch.

Before adding features, show the founder the first working room. If he asks for a change, preserve the tested multiplayer flow and update BUILD_STATUS.md. Keep this file short enough to remain useful by moving historical implementation notes into that status record.
