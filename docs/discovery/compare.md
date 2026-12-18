# Deck comparison: A vs B vs C

Real catalogue real-2026-12-18 (1500 films), 100 seeded rooms per row, same seeds for every policy. Generated 2026-12-18 by `npm run decks:compare`. Synthetic decks, no votes: this measures what each policy *deals*, not what groups choose.

**Hits** = share of dealt cards in the most exposed tenth of their language and era (TMDB vote count and popularity, a weak proxy for "already seen"). **First 3** = hits among the first three cards. **Exposure** = mean exposure percentile (50% = a random catalogue film). **Quality** = mean shrunk-rating percentile. **Overlap** = mean Jaccard overlap between independent rooms' decks. **Collisions** = same-franchise pairs per deck. Selector time is local, on a MacBook, not real-user latency.

## Defaults

Eligible pool 1500; 10% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 398 | 11% | 10% | 46% | 62% | 5% | 0.00 | – | 1.82 |
| B (m = median) | 10.0 | 163 | 0% | 0% | 40% | 75% | 6% | 0.00 | – | 1.27 |
| B (m = ¼ median) | 10.0 | 164 | 0% | 0% | 40% | 75% | 6% | 0.00 | – | 1.28 |
| C (no index → B) (fallback ×100) | 10.0 | 164 | 0% | 0% | 40% | 75% | 7% | 0.00 | – | 1.22 |

Second round (first deck excluded):

| Policy | Cards | Hits | First 3 hits | Exposure | Quality |
|---|---|---|---|---|---|
| A (current) | 10.0 | 12% | 13% | 48% | 63% |
| B (m = median) | 10.0 | 0% | 0% | 40% | 75% |
| B (m = ¼ median) | 10.0 | 0% | 0% | 40% | 75% |
| C (no index → B) | 10.0 | 0% | 0% | 40% | 74% |

## Surprise us, English

Eligible pool 1001; 10% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 347 | 8% | 9% | 46% | 64% | 7% | 0.01 | – | 1.34 |
| B (m = median) | 10.0 | 152 | 0% | 0% | 41% | 74% | 7% | 0.00 | – | 0.84 |
| B (m = ¼ median) | 10.0 | 150 | 0% | 0% | 41% | 74% | 7% | 0.00 | – | 0.84 |
| C (no index → B) (fallback ×100) | 10.0 | 151 | 0% | 0% | 41% | 74% | 7% | 0.00 | – | 0.83 |

## English comedy

Eligible pool 262; 5% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 130 | 3% | 3% | 43% | 46% | 26% | 0.02 | 100% | 0.63 |
| B (m = median) | 10.0 | 90 | 0% | 0% | 45% | 68% | 13% | 0.03 | 100% | 0.35 |
| B (m = ¼ median) | 10.0 | 89 | 0% | 0% | 45% | 68% | 13% | 0.02 | 100% | 0.34 |
| C (no index → B) (fallback ×100) | 10.0 | 96 | 1% | 0% | 44% | 67% | 12% | 0.02 | 100% | 0.33 |

## English comedy, ≤ 2 h

Eligible pool 224; 4% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 118 | 1% | 2% | 39% | 44% | 33% | 0.01 | 100% | 0.57 |
| B (m = median) | 10.0 | 83 | 0% | 0% | 44% | 67% | 14% | 0.02 | 100% | 0.30 |
| B (m = ¼ median) | 10.0 | 81 | 0% | 0% | 44% | 67% | 14% | 0.01 | 100% | 0.30 |
| C (no index → B) (fallback ×100) | 10.0 | 79 | 0% | 0% | 45% | 68% | 14% | 0.01 | 100% | 0.30 |

## Hindi comedy

Eligible pool 212; 7% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 100 | 2% | 3% | 49% | 45% | 47% | 0.00 | 100% | 0.50 |
| B (m = median) | 10.0 | 77 | 2% | 0% | 46% | 63% | 20% | 0.00 | 100% | 0.27 |
| B (m = ¼ median) | 10.0 | 77 | 2% | 0% | 46% | 64% | 20% | 0.00 | 100% | 0.27 |
| C (no index → B) (fallback ×100) | 10.0 | 72 | 1% | 0% | 46% | 63% | 19% | 0.00 | 100% | 0.26 |

Second round (first deck excluded):

| Policy | Cards | Hits | First 3 hits | Exposure | Quality |
|---|---|---|---|---|---|
| A (current) | 10.0 | 5% | 4% | 39% | 37% |
| B (m = median) | 10.0 | 3% | 0% | 49% | 62% |
| B (m = ¼ median) | 10.0 | 3% | 0% | 49% | 62% |
| C (no index → B) | 10.0 | 4% | 0% | 49% | 63% |

## Hindi comedy, ≤ 2 h

Eligible pool 20; 0% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 20 | 0% | 0% | 33% | 46% | 76% | 0.13 | 100% | 0.34 |
| B (m = median) | 10.0 | 15 | 0% | 0% | 40% | 68% | 73% | 0.00 | 100% | 0.18 |
| B (m = ¼ median) | 10.0 | 15 | 0% | 0% | 45% | 65% | 74% | 0.00 | 100% | 0.18 |
| C (no index → B) (fallback ×100) | 10.0 | 15 | 0% | 0% | 40% | 68% | 71% | 0.00 | 100% | 0.17 |

## Hindi, ≤ 100 min

Eligible pool 9; 0% of the pool are hits. **Catalogue limitation:** fewer than ten films fit, so every policy deals the same pool.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 9.0 | 9 | 0% | 0% | 28% | 46% | 100% | 0.00 | – | 0.33 |
| B (m = median) | 9.0 | 9 | 0% | 0% | 28% | 46% | 100% | 0.00 | – | 0.17 |
| B (m = ¼ median) | 9.0 | 9 | 0% | 0% | 28% | 46% | 100% | 0.00 | – | 0.17 |
| C (no index → B) (fallback ×100) | 9.0 | 9 | 0% | 0% | 28% | 46% | 100% | 0.00 | – | 0.18 |

## Hindi comedy, ≤ 100 min

Eligible pool 1; 0% of the pool are hits. **Catalogue limitation:** fewer than ten films fit, so every policy deals the same pool.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.34 |
| B (m = median) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.17 |
| B (m = ¼ median) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.16 |
| C (no index → B) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.16 |

## Feel-good, no horror

Eligible pool 1391; 11% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 191 | 22% | 22% | 54% | 68% | 15% | 0.00 | 100% | 1.76 |
| B (m = median) | 10.0 | 117 | 1% | 0% | 43% | 73% | 11% | 0.00 | 100% | 1.26 |
| B (m = ¼ median) | 10.0 | 117 | 1% | 0% | 43% | 73% | 11% | 0.00 | 100% | 1.26 |
| C (no index → B) (fallback ×100) | 10.0 | 116 | 1% | 0% | 43% | 72% | 11% | 0.00 | 100% | 1.24 |

## Thriller, no horror

Eligible pool 340; 8% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 148 | 3% | 7% | 44% | 57% | 28% | 0.00 | 100% | 0.66 |
| B (m = median) | 10.0 | 104 | 0% | 0% | 44% | 70% | 11% | 0.15 | 100% | 0.40 |
| B (m = ¼ median) | 10.0 | 97 | 0% | 0% | 44% | 70% | 12% | 0.15 | 100% | 0.40 |
| C (no index → B) (fallback ×100) | 10.0 | 102 | 0% | 0% | 44% | 70% | 12% | 0.11 | 100% | 0.40 |

## Largest franchise cell

Eligible pool 385; 10% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 140 | 11% | 9% | 52% | 52% | 27% | 0.11 | – | 0.71 |
| B (m = median) | 10.0 | 99 | 0% | 0% | 46% | 66% | 13% | 0.17 | – | 0.42 |
| B (m = ¼ median) | 10.0 | 97 | 0% | 0% | 45% | 66% | 13% | 0.16 | – | 0.42 |
| C (no index → B) (fallback ×100) | 10.0 | 100 | 1% | 0% | 46% | 67% | 13% | 0.14 | – | 0.41 |

## Catalogue composition

**Hindi**: 499 films in the catalogue. 52 more well-rated films (≥ 50 votes, ≥ 6.5) exist on TMDB within the next 1,500 by vote count.

| Genre | In catalogue | Well-rated, not carried |
|---|---|---|
| drama | 303 | 39 |
| comedy | 212 | 13 |
| romance | 186 | 14 |
| action | 142 | 13 |
| thriller | 121 | 17 |
| crime | 106 | 10 |
| adventure | 34 | 2 |
| family | 22 | 2 |
| musical | 18 | 0 |
| horror | 16 | 0 |
| mystery | 15 | 4 |
| sci-fi | 9 | 0 |
| sports | 5 | 0 |
| animation | 1 | 1 |

**English**: 1001 films in the catalogue. 1728 more well-rated films (≥ 50 votes, ≥ 6.5) exist on TMDB within the next 3,000 by vote count.

| Genre | In catalogue | Well-rated, not carried |
|---|---|---|
| adventure | 445 | 400 |
| action | 424 | 371 |
| drama | 298 | 929 |
| sci-fi | 268 | 173 |
| comedy | 262 | 563 |
| thriller | 259 | 467 |
| family | 154 | 207 |
| crime | 146 | 315 |
| animation | 121 | 152 |
| romance | 107 | 317 |
| horror | 93 | 188 |
| mystery | 79 | 168 |
| musical | 13 | 59 |
| sports | 2 | 0 |

