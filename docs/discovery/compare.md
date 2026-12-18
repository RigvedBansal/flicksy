# Deck comparison: A vs B vs C

Real catalogue real-2026-12-18 (3261 films), 100 seeded rooms per row, same seeds for every policy. Generated 2026-12-18 by `npm run decks:compare`. Synthetic decks, no votes: this measures what each policy *deals*, not what groups choose.

**Hits** = share of dealt cards in the most exposed tenth of their language and era (TMDB vote count and popularity, a weak proxy for "already seen"). **First 3** = hits among the first three cards. **Exposure** = mean exposure percentile (50% = a random catalogue film). **Quality** = mean shrunk-rating percentile. **Overlap** = mean Jaccard overlap between independent rooms' decks. **Collisions** = same-franchise pairs per deck. Selector time is local, on a MacBook, not real-user latency.

## Defaults

Eligible pool 3261; 10% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 532 | 7% | 7% | 45% | 60% | 2% | 0.01 | – | 3.87 |
| B (m = median) | 10.0 | 199 | 0% | 0% | 37% | 77% | 5% | 0.00 | – | 2.65 |
| B (m = ¼ median) | 10.0 | 196 | 0% | 0% | 37% | 76% | 5% | 0.00 | – | 2.67 |
| C (no index → B) (fallback ×100) | 10.0 | 218 | 0% | 0% | 37% | 77% | 4% | 0.03 | – | 2.67 |

Second round (first deck excluded):

| Policy | Cards | Hits | First 3 hits | Exposure | Quality |
|---|---|---|---|---|---|
| A (current) | 10.0 | 7% | 9% | 45% | 61% |
| B (m = median) | 10.0 | 0% | 0% | 38% | 77% |
| B (m = ¼ median) | 10.0 | 0% | 0% | 38% | 77% |
| C (no index → B) | 10.0 | 0% | 0% | 38% | 77% |

## Surprise us, English

Eligible pool 2712; 10% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 491 | 8% | 13% | 45% | 62% | 2% | 0.00 | – | 3.42 |
| B (m = median) | 10.0 | 206 | 0% | 0% | 38% | 77% | 5% | 0.03 | – | 2.30 |
| B (m = ¼ median) | 10.0 | 205 | 0% | 0% | 38% | 76% | 5% | 0.03 | – | 2.24 |
| C (no index → B) (fallback ×100) | 10.0 | 204 | 0% | 0% | 38% | 77% | 5% | 0.01 | – | 2.26 |

## English comedy

Eligible pool 813; 6% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 214 | 2% | 4% | 41% | 50% | 16% | 0.03 | 100% | 1.63 |
| B (m = median) | 10.0 | 119 | 0% | 0% | 42% | 74% | 9% | 0.00 | 100% | 0.92 |
| B (m = ¼ median) | 10.0 | 120 | 0% | 0% | 41% | 74% | 9% | 0.00 | 100% | 0.93 |
| C (no index → B) (fallback ×100) | 10.0 | 125 | 0% | 0% | 42% | 74% | 9% | 0.00 | 100% | 0.93 |

## English comedy, ≤ 2 h

Eligible pool 702; 5% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 203 | 1% | 3% | 40% | 48% | 18% | 0.01 | 100% | 1.50 |
| B (m = median) | 10.0 | 117 | 0% | 0% | 41% | 73% | 10% | 0.00 | 100% | 0.84 |
| B (m = ¼ median) | 10.0 | 110 | 0% | 0% | 41% | 73% | 11% | 0.00 | 100% | 0.82 |
| C (no index → B) (fallback ×100) | 10.0 | 121 | 0% | 0% | 41% | 72% | 10% | 0.00 | 100% | 0.83 |

## Hindi comedy

Eligible pool 224; 7% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 106 | 1% | 4% | 53% | 44% | 46% | 0.00 | 100% | 0.91 |
| B (m = median) | 10.0 | 74 | 1% | 0% | 45% | 64% | 20% | 0.00 | 100% | 0.46 |
| B (m = ¼ median) | 10.0 | 74 | 1% | 0% | 45% | 65% | 20% | 0.00 | 100% | 0.46 |
| C (no index → B) (fallback ×100) | 10.0 | 71 | 2% | 0% | 45% | 65% | 22% | 0.00 | 100% | 0.46 |

Second round (first deck excluded):

| Policy | Cards | Hits | First 3 hits | Exposure | Quality |
|---|---|---|---|---|---|
| A (current) | 10.0 | 5% | 6% | 45% | 35% |
| B (m = median) | 10.0 | 3% | 0% | 48% | 62% |
| B (m = ¼ median) | 10.0 | 3% | 0% | 48% | 62% |
| C (no index → B) | 10.0 | 3% | 0% | 48% | 62% |

## Hindi comedy, ≤ 2 h

Eligible pool 27; 0% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 27 | 0% | 0% | 29% | 50% | 69% | 0.07 | 100% | 0.76 |
| B (m = median) | 10.0 | 19 | 0% | 0% | 48% | 70% | 73% | 0.00 | 100% | 0.38 |
| B (m = ¼ median) | 10.0 | 20 | 0% | 0% | 48% | 71% | 72% | 0.00 | 100% | 0.37 |
| C (no index → B) (fallback ×100) | 10.0 | 19 | 0% | 0% | 48% | 70% | 73% | 0.00 | 100% | 0.39 |

## Hindi, ≤ 100 min

Eligible pool 11; 0% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 11 | 0% | 0% | 27% | 49% | 94% | 0.00 | – | 0.72 |
| B (m = median) | 10.0 | 11 | 0% | 0% | 28% | 55% | 98% | 0.00 | – | 0.37 |
| B (m = ¼ median) | 10.0 | 11 | 0% | 0% | 28% | 55% | 98% | 0.00 | – | 0.36 |
| C (no index → B) (fallback ×100) | 10.0 | 11 | 0% | 0% | 28% | 55% | 97% | 0.00 | – | 0.36 |

## Hindi comedy, ≤ 100 min

Eligible pool 2; 0% of the pool are hits. **Catalogue limitation:** fewer than ten films fit, so every policy deals the same pool.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.69 |
| B (m = median) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.35 |
| B (m = ¼ median) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.35 |
| C (no index → B) | 0.0 | 0 | 0% | 0% | 0% | 0% | 0% | 0.00 | – | 0.35 |

## Feel-good, no horror

Eligible pool 2966; 11% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 289 | 11% | 8% | 46% | 68% | 8% | 0.00 | 100% | 4.04 |
| B (m = median) | 10.0 | 138 | 0% | 0% | 41% | 79% | 10% | 0.00 | 100% | 2.72 |
| B (m = ¼ median) | 10.0 | 138 | 0% | 0% | 41% | 79% | 9% | 0.00 | 100% | 2.73 |
| C (no index → B) (fallback ×100) | 10.0 | 149 | 0% | 0% | 42% | 79% | 8% | 0.00 | 100% | 2.66 |

## Thriller, no horror

Eligible pool 749; 8% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 201 | 4% | 7% | 38% | 54% | 18% | 0.01 | 100% | 1.53 |
| B (m = median) | 10.0 | 127 | 0% | 0% | 43% | 72% | 9% | 0.00 | 100% | 0.92 |
| B (m = ¼ median) | 10.0 | 128 | 0% | 0% | 43% | 71% | 9% | 0.00 | 100% | 0.91 |
| C (no index → B) (fallback ×100) | 10.0 | 129 | 0% | 0% | 43% | 72% | 9% | 0.01 | 100% | 0.91 |

## Largest franchise cell

Eligible pool 734; 15% of the pool are hits.

| Policy | Cards | Unique titles | Hits | First 3 hits | Exposure | Quality | Overlap | Collisions | Mood fit | ms |
|---|---|---|---|---|---|---|---|---|---|---|
| A (current) | 10.0 | 192 | 7% | 8% | 42% | 48% | 23% | 0.01 | – | 1.49 |
| B (m = median) | 10.0 | 116 | 1% | 0% | 43% | 72% | 11% | 0.01 | – | 0.92 |
| B (m = ¼ median) | 10.0 | 115 | 0% | 0% | 43% | 72% | 11% | 0.01 | – | 0.91 |
| C (no index → B) (fallback ×100) | 10.0 | 112 | 0% | 0% | 43% | 73% | 12% | 0.02 | – | 0.91 |

## Catalogue composition

**Hindi**: 549 films in the catalogue. 2 more well-rated films (≥ 50 votes, ≥ 6.5) exist on TMDB within the next 1,500 by vote count.

| Genre | In catalogue | Well-rated, not carried |
|---|---|---|
| drama | 341 | 1 |
| comedy | 224 | 1 |
| romance | 200 | 0 |
| action | 155 | 0 |
| thriller | 138 | 0 |
| crime | 116 | 0 |
| adventure | 36 | 0 |
| family | 24 | 0 |
| mystery | 19 | 0 |
| musical | 18 | 0 |
| horror | 16 | 0 |
| sci-fi | 9 | 0 |
| sports | 5 | 0 |
| animation | 2 | 0 |

**English**: 2712 films in the catalogue. 17 more well-rated films (≥ 50 votes, ≥ 6.5) exist on TMDB within the next 3,000 by vote count.

| Genre | In catalogue | Well-rated, not carried |
|---|---|---|
| drama | 1223 | 4 |
| adventure | 836 | 9 |
| comedy | 813 | 12 |
| action | 790 | 5 |
| thriller | 726 | 0 |
| crime | 459 | 2 |
| sci-fi | 438 | 3 |
| romance | 423 | 1 |
| family | 353 | 8 |
| horror | 279 | 2 |
| animation | 264 | 9 |
| mystery | 246 | 1 |
| musical | 72 | 0 |
| documentary | 14 | 0 |
| sports | 2 | 0 |

