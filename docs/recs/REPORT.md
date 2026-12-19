# A better first round: what was wrong, what changed, how to judge it

19 December 2026, branch `feat/better-first-round`, brief `Flicksy-Recs-Today.md`. Snapshot tested: real catalogue `real-2026-12-18` (3,261 films: 549 Hindi, 2,712 English) with `catalog/real/signals.json` for every film. Decision record: [DECISIONS.md D-022](../../DECISIONS.md).

Claude can't look at real titles, synopses or posters (TMDB terms, D-014). Everything below is counts, percentiles and opaque ids such as `#b97d01`. The titled version is a page only Rigved opens: `npm run recs:blind` → `reports/recs-blind-bd.html`.

## The path a deck takes

1. **Catalogue**: `scripts/discover-catalog.ts` → `catalog/real/*.json`. TMDB's 500 most-voted Hindi and 1,000 most-voted English films, plus well-rated films below them to rank 2,000 / 4,000 (≥ 50 votes, ≥ 6.5). Every film has a runtime and genres. Moods and the two card tags are derived from TMDB genres. Only the 103 hand-picked films have our own blurbs.
2. **Signals**: `src/server/signals.ts`. Exposure is a percentile of 0.75 × votes + 0.25 × popularity within language and era. Quality is a shrunk rating percentile within language.
3. **Hard filters**: `eligibleMovies` in `src/server/deck.ts`, over the whole catalogue. Nothing is truncated or paged before scoring. Duplicates are counted once.
4. **Selection**: `buildDeckDetailed` picks the policy from `FLICKSY_DECK`.
5. **Round lock**: `startRound` in `src/server/rooms.ts` stores the ids, the film snapshot and the policy that dealt them.
6. **Voting, reveal and retry**: `rankRound` and `strongNearMisses` in `src/server/ranking.ts`. A retry excludes everything already shown in the room.

## Root cause

**English: the deck no longer deals obvious hits. It deals obscure, loosely matching films.** Today's default (policy `b`, "A" below) already keeps the most-seen tenth of films out of every deck: 0% of cards in every scenario. It does that by subtracting half of each film's exposure, which also *rewards* obscurity. About a fifth of its cards come from the least-known fifth of the catalogue. Its genre fit is loose: on an English comedy night only 44% of cards are primarily comedies, and about one card per deck is a horror crossover. Its ratings are lower too. A blocks Seen votes by risking No votes, which the brief warns against.

**Hindi: supply, not ranking.** About 90% of Hindi cards come from TMDB's 500 most-voted Hindi films whatever the ranker does, because TMDB has almost no less-known, well-rated Hindi films (D-019 found 49). Runtime caps make it worse: Hindi comedy up to 2 h leaves 27 films, up to 1 h 40 leaves 2. The app says so honestly ("Only 2 films match… Try Up to 2 h · 27 choices"). No ranking change can make Hindi decks feel fresh. Only catalogue work can: hand-picked films, or other Indian languages.

## The change: policy D ("B" in the brief)

One module, [`src/server/recs.ts`](../../src/server/recs.ts), behind the existing `FLICKSY_DECK` setting.

- **Fit**: a film whose *first* genre is the one asked for beats one where it is third. Mood works the same way. A genre that clearly clashes with the mood (horror on a comedy night) costs a lot. No request means no fit term.
- **Quality**: the shrunk rating, re-ranked among tonight's eligible films. It counts up to the 75th percentile and no further, so rooms don't all race to the same few top-rated titles.
- **Exposure pressure**: only the upper tail counts, `clamp((exposure − 0.65) / 0.35, 0, 1)²`. The penalty grows with the group: 0.10 for two people, 0.16 for three or four, 0.22 for five or six. Obscurity earns nothing.
- **One slot at a time**: each new film loses up to 0.12 for resembling one already chosen. Same franchise counts fully. Sharing secondary genres counts most, and sharing only the requested genre counts a little. At most one film per franchise and one obvious hit in the first three cards, unless nothing comparable exists.
- **Variety between rooms**: a small seeded nudge per film, and a seeded pick among near-ties. Refresh never changes a deck. The round stores it.

`score = 0.65 × fit + 0.35 × quality − λ(group) × risk`. The parts are kept in a local trace (`FLICKSY_DECK_TRACE=1` in development) and are never sent to a browser.

## Before and after (100 paired rooms per row, same seeds)

From [compare.md](compare.md) (`npm run recs:compare`):

| Room | Policy | Distinct films dealt | Exposure | Very obscure | Primarily the genre asked | Mood clashes per deck | Quality | Overlap between rooms | Most frequent film |
|---|---|---|---|---|---|---|---|---|---|
| English comedy, 5 | A (b) | 119 of 813 | 42% | 19% | 44% | 1.13 | 74% | 9% | in 41% of rooms |
| | **B (d)** | 96 of 813 | 45% | 13% | **97%** | **0** | **78%** | 10% | in 44% |
| Hindi comedy, 5 | A (b) | 74 of 224 | 45% | 19% | 46% | 0.32 | 64% | 20% | in 82% |
| | **B (d)** | 44 of 224 | 44% | 23% | **97%** | **0** | **73%** | 21% | in 67% |
| Thriller, no horror, 3 | A (b) | 127 of 749 | 43% | 19% | 16% | 0.30 | 72% | 9% | in 52% |
| | **B (d)** | 73 of 749 | 47% | 18% | **85%** | **0** | **76%** | 13% | in 60% |
| Anything, 5 | A (b) | 199 of 3,261 | 37% | 20% | – | – | 77% | 5% | in 30% |
| | **B (d)** | 369 of 3,261 | 43% | 19% | – | – | **83%** | **2%** | **in 13%** |

Neither policy dealt a single top-tenth hit in any of these rooms. Both deal zero repeats on a fresh retry, and both run a 27-film pool dry after three rounds without repeating. Selection takes 0.5–5 ms per deck on this Mac.

### Two real decks, three swaps explained (seed `room-0:1`)

The full opaque tables are in [compare.md](compare.md#example-decks).

- **English comedy, card 1.** A opens with `#6831e4`, from the least-known end of the catalogue (exposure 0%, quality 70%). B opens with `#829b6c`, a primarily-comedy film that is less obscure (exposure 23%) and was chosen among 28 near-ties. A's linear penalty favoured `#6831e4` *because* nobody knows it. B gives no points for that.
- **English comedy, card 2.** A deals `#d5cae2`, where comedy is not the main genre (quality 59%). B deals `#b97d01`, primarily a comedy, quality 96% and exposure 72%: recognisable but not one of the most-seen. Being primarily a comedy and well liked outweighs the small upper-tail penalty.
- **Hindi comedy, card 1.** A deals `#de4e95`, quality 38% and comedy not its main genre. B deals `#89067b`, exposure about the same (43% vs 46%) but quality 84% and primarily a comedy. In Hindi, B can't make decks less familiar, but it can make them better and more on-request.

Overall, B swapped 10 of 10 English and 9 of 10 Hindi cards in these rooms. Dropped cards averaged quality 69% / 57% and 4 / 3 strong fits. Added cards averaged 81% / 77% and 10 / 9.

### Trade-offs, measured

- **B is a little more familiar than A**: exposure +3–6 points, and 10% vs 5% of English comedy cards come from TMDB's most-voted 1,000. That is deliberate. The brief asks for "the film someone recognises and has been meaning to watch", and A's familiarity was low only because it dealt obscure films.
- **B draws Hindi comedies from fewer films** (44 vs 74 across 100 rooms). A's extra variety came from films that aren't really comedies or are weakly rated. A thin Hindi pool can't give both fit and variety.
- **Narrow pools look the same under both**: with 27 eligible films any policy reuses most of them.
- **Exposure is a proxy.** TMDB votes measure Western interest. A Hindi film with 100 TMDB votes can be a household name in Pilani. No synthetic number here is user evidence. The blind test and the pilot are.

## What else shipped

- **"Skip the obvious ones"**: one reversible toggle under the mood buttons. It raises upper-tail pressure (risk from the 50th percentile, +0.15) and widens the search. It never removes a film or touches a hard filter. If 12 or fewer films fit, it says there's little room to vary. Saved with the room's filters and frozen with the round. On English comedy it moves exposure from 45% to 37%. On Hindi comedy, 44% to 38%.
- **Near misses, stricter**: a retry uses at most the two strongest near misses: films with real Wants, at least one Seen, no No, never one the host declined. Only the first three cards lean towards their less familiar neighbours, and the rest stay open. Nothing about this reaches a browser.
- **Rescue round** ("Same mood, less obvious picks") now runs on D with the rescue settings: five cards, no obvious picks.
- **One setting**: `FLICKSY_DECK` = `d` (new default), `b` (previous default, rollback), `e` (D plus local tags), `a`, `c`. Each round records which policy actually dealt it.

## Local AI (policy E, "C" in the brief): built, not run

- **This Mac**: Apple M4, 16 GB, 60 GB free. `llama3.2:latest` (3B, 2.0 GB) is already downloaded in `~/.ollama`, but **Ollama itself isn't installed**, so no model ran today. Policy D needs none of this.
- **Built**:
  - `npm run tags:enrich` is resumable and loopback-only, and refuses cloud models and non-local hosts.
  - It sends a JSON Schema at temperature 0, makes one retry and validates strictly.
  - Answers are cached by id, descriptor hash, model digest, prompt and schema version.
  - It writes the artifact atomically.
  - The app reads only the bundled, validated artifact (`catalog/real/tags.json`, now empty). If the artifact is missing, stale or invalid, E runs as D and records `d`.
  - Mocked-daemon tests cover success, invalid output, timeouts, wrong ids, cloud models and non-loopback hosts.
- **Coverage ceiling**: only the 103 hand-picked films (3.2% of the catalogue) have descriptions we may send to a model. TMDB synopses and titles may not go to any AI system (D-014). So even a perfect run can't change most decks, and **C stays experimental**. The judgement cases from the brief ("Grown Ups after exams", "Hera Pheri meets Andhadhun", "Kuch halka", "Tense but no horror", "Something like The Hangover") are offline tests on fictional fixtures with hand-written tags. They test the scoring logic, not the model's judgement.

## Try it, judge it, roll it back

```bash
npm run build && npm run start                 # http://localhost:3000, policy d by default
npm run recs:blind                             # → reports/recs-blind-bd.html (A vs B, titled; only for Rigved)
npm run recs:compare                           # → docs/recs/compare.md (numbers and opaque ids)
FLICKSY_DECK=b npm run start                   # the previous behaviour, locally
```

On Vercel, rollback is one environment variable: `FLICKSY_DECK=b`, then redeploy.

After installing Ollama (one step: `brew install ollama`):

```bash
OLLAMA_NO_CLOUD=1 OLLAMA_HOST=127.0.0.1:11434 ollama serve      # in its own terminal
npm run tags:enrich -- --catalog demo --sample 6                  # fictional films first
npm run tags:enrich -- --catalog real --sample 30                 # then the hand-picked films, resumable
```

### The blind test, in a minute

Open `reports/recs-blind-bd.html`. It mixes A's and B's decks for one English and one Hindi comedy room, shows each film once with identical copy, and asks for Want / Fine / Seen it / No. Friends can take turns ("Next person"). **Reveal** rebuilds both decks from the same answers with the real veto rule, and shows which swaps helped. Nothing is saved or sent.

## What a later pilot should measure (no new tracking needed)

The existing analytics already records `deckPolicy` per round and the first-round Seen/No classes. Compare `d` with `b` over completed first rounds on four measures:

- a pick with at least one Want and no blocks;
- Seen-affected and No-affected cards, counted separately;
- confirmation within 180 s of creation, per room that started voting, abandonments included;
- reported playback.

Split each by 2, 3–4 and 5–6 people.
