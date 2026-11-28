# Full build path: method benchmark (2026-11-28)

Nico asked whether the full six-item path can be extrapolated slot by slot the way lolalytics does, and whether
other methods might work better. `benchmark.py` tests 8 methods on public inputs: AramHex 16.23 singles and
ordered cores, plus 101's top-10 six-item builds. The held-out data is the owner archive (1,257 games, all ten
players, 8,000+ player rows with 4+ legendaries). Every method gets the same core and differs only in how it fills
the later slots.

| Method | Reconstructs a hidden top real build (Jaccard, 61 champions) | Followers' win rate vs current, pp (champion bootstrap) | Path is a real build |
|---|---|---|---|
| real_full (today) | 0.48 | 0 | 84% |
| shrunk (real builds shrunk toward their items) | 0.48 | +0.2 ± 0.4 | 84% |
| chain (item N given 1..N-1, lolalytics-style) | **0.65** | -2.5 ± 1.5 | 81% |
| chain_wr (chain, best win rate among likely next items) | 0.42 | -0.7 ± 1.6 | 59% |
| popular (most-held singles) | 0.67 | -2.2 ± 1.5 | 55% |
| best_wr (per-slot best win rate) | 0.05 | +2.7 ± 4.0 | 2% |
| cooc (single score + co-occurrence PMI) | 0.05 | +0.1 ± 3.5 | 3% |
| beam (beam search over cooc) | 0.06 | 0.0 ± 3.5 | 6% |

Reading (correlational; the archive is small):
- Chaining predicts what players actually finish with best (0.65 against 0.48), but players who follow its path don't
  win more. If anything they win slightly less (-2.5 ± 1.5 pp), since chaining follows popularity.
- No method beats today's real-build path on outcomes beyond noise. Co-occurrence and beam search pick rare
  high-win-rate items, which few players follow, so their outcome estimates are very wide.
- Champions with no real build holding the core (28) or a top real build under 1% of games (14) have too few archive
  players to separate methods (under 60 followers each).
- Verdict: the path method is unchanged. Retest at about 3x the archive.

`../type-switch/style_cutoff.py`: no data-picked cutoff for the build switch. Below a 12% style share, continuing
and reverting win within noise in every bucket (n 18 to 158 per arm).

## Hybrid: chaining plus win rate (2026-11-28, `hybrid.py`)

Nico asked whether to balance chaining with the best win rate items, using lolalytics as reference. Lolalytics shows
a core, then Item 4, 5 and 6 slots with each slot's options sorted by win rate, plus a "Most Common Build" /
"Highest Win Build" switch and "Extrapolated Sets". Its pages don't say whether the slots are conditioned on the
core or what sample floor they use.

Two hybrids were tested, each starting from the same core:

- **cwr(c):** item N's win rate given items 1..N-1, among the next items players build at least c of the time.
- **mix(b):** single-item win rate + b × log(conditional share).

Each parameter was picked on half the games and scored on the other half.

| | Followers' win rate vs today, pp | Rebuilds hidden real build | Path is a real build |
|---|---|---|---|
| cwr(5%), all games | +2.0 ± 1.5 | 0.38 (today 0.48) | 56% (today 84%) |
| held out, fold 1 (picked cwr 1%) | +0.7 ± 2.0 | | |
| held out, fold 2 (picked cwr 5%) | +2.7 ± 1.7 | | |
| mix(b), best b | -0.1 ± 2.8 | | |

Verdict: not shipped.
- cwr leans better on outcomes (about +1.7 pp held out, about 1.3 SE), which is not significant.
- Its paths are less coherent: fewer of them are real builds, and they rebuild hidden real builds worse.
- The 1% to 5% floor would be a hand-picked threshold.

Retest when the archive is about 3x bigger.

## Thin-data champions (2026-11-28, `coverage.py`)

Nico asked whether real builds still test better on the least-played champions, whose top-10 six-item builds cover
few games. Champions were split into thirds twice: by full-build coverage (3% to 47% of their games) and by games
played. Each method was scored against today's path within each third, using only the champion's own data. Borrowing
from similar champions was dropped at Nico's request, since every kit is unique.

Lowest-coverage third (57 champions, coverage 3% to 10%), followers' win rate vs today, pp:

| Method | vs today |
|---|---|
| chain | -7.2 ± 3.4 |
| popular | -6.1 ± 3.3 |
| cwr(5%) | -0.9 ± 3.7 |
| shrunk | -0.6 ± 0.7 |
| best_wr | +11.8 ± 6.5 (few followers; -8.0 ± 7.1 in the top third) |

The switch points (today's path above coverage x, another method below it) were picked on half the games and scored
on the other half:
- cwr: +1.6 ± 2.0 and +2.0 ± 1.5.
- chain: +0.2 ± 0.4 and -0.5 ± 0.5.
- best_wr: +1.7 ± 1.1 and -5.8 ± 4.2.

None is consistent.

Verdict: today's real-build path holds up on thin-data champions. The popularity-based fills (chain, popular) do
worst exactly there, and nothing beats today's path beyond noise. No change.
