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

## Is the outcome test accurate? (2026-11-28, `metric_audit.py`)

The old test compared players who hold 2+ of the path's late items with everyone else. That has a game-length bias.
- Followers finish more legendaries: 5.39 against 5.06 for real_full's followers.
- Win rate moves with item count, and not in a straight line: +3.0 pp vs the champion at 3 legendaries, +0.9 at 4,
  -0.2 at 5 and +0.5 at 6.

New tests:
- **strat:** players with 5+ legendaries only, compared within champion × legendary count. Agreement means half or
  more of items 4..n are on the path.
- **core:** strat, limited to players who opened with 2+ of the path's core items.
- **16.19+:** the same tests on recent patches only.

All results are vs today's real_full path, in pp, with a champion bootstrap:

| Method | old | strat | core | strat, 16.19+ | strat, thin third |
|---|---|---|---|---|---|
| chain | -2.2 ± 1.4 | +2.7 ± 1.6 | +4.1 ± 2.2 | +2.8 ± 3.3 | -1.2 ± 3.6 |
| popular | -2.1 ± 1.4 | +3.2 ± 1.7 | +4.3 ± 2.4 | +2.5 ± 3.9 | +1.3 ± 3.7 |
| cwr(5%) | +2.1 ± 1.6 | +2.5 ± 1.4 | +3.6 ± 2.2 | +2.8 ± 3.3 | -0.9 ± 2.2 |
| shrunk | +0.3 ± 0.4 | -0.2 ± 0.2 | -0.1 ± 0.2 | +0.6 ± 0.6 | -1.2 ± 1.0 |
| best_wr | +2.5 ± 4.0 | +6.8 ± 2.9 | +5.0 ± 4.2 | +11.0 ± 5.8 | +11.6 ± 5.0 |
| sim_dmg | +4.4 ± 2.7 | +3.9 ± 2.3 | +3.3 ± 3.2 | -0.9 ± 5.0 | -4.8 ± 6.0 |

What changes:
- "Chaining loses" was the length bias. Under the stratified test, chain and popular are no worse than today's path,
  and slightly better (within about 2 SE).
- best_wr is the only method ahead in every column of the stratified and core tests. 490 players agree with it.

What doesn't change: nothing clears the bar for shipping yet.
- About 18 comparisons were run per test, so one 2.3 SE result is expected by chance.
- The bigger limit is circularity. AramHex counts items held at game end, and so does the archive outcome. Items that
  players buy or keep when they're already winning look good in both, whatever the item does. best_wr picks exactly
  those, so its lead may be that loop and not the items.

Better tests to build next:
1. Score each item at purchase time against the game state then (gold or level lead from the timeline frames), so
   "bought while ahead" is controlled.
2. Pre-register best_wr and test it on games that weren't used here (patch 16.24 on).
3. Add the role scores from #780. They need the post-game stats, which live in the PC archive, not this one.

### Purchase-time state (`metric_audit.py`, test "state")

Each stratum is also split by the team level lead at the minute of the 4th legendary. Game state is the strongest
factor in the whole test: win rate is 26% when behind (1,014 players), 48% when even and 74% when ahead (1,441).

Results vs today's path:
- best_wr: +5.8 ± 2.9 overall, +9.3 ± 5.4 in the thin third, +7.1 ± 6.6 on 16.19+.
- chain: +2.3 ± 1.5.
- popular: +3.0 ± 1.8.
- shrunk: about 0.

best_wr stays ahead, but its picks fail the sanity check:
- Endless Hunger in 36 champions' paths.
- Rite of Ruin in 26.
- Madred's Bloodrazor in 14.
- Overlord's Bloodmail in 12.

Those are items that go with winning in held-at-game-end data, not a believable best item for 36 different kits. Not
shipped. Next: pre-register best_wr and chain and test them on 16.24 games that no test here has used.
## Keep the core item system? (2026-11-28, `core_test.py`)

Today the path is the best ordered 3-item core (AramHex), then the best real six-item build that holds it. Two
alternatives were tested without the core constraint:
- **nocore:** the best real six-item build.
- **nocore_pop:** the most played real six-item build.

Both were scored on the fair game-state test with whole-build agreement:

| | vs today, pp | thin third | Paths that differ | Odd picks (items under 5% of players hold) |
|---|---|---|---|---|
| today (core first) | 0 | 0 | | 64 of 921 |
| nocore | -0.1 ± 1.2 | +2.3 ± 2.4 | 68 of 172 | 27 of 925 |
| nocore_pop | -2.3 ± 1.6 | -1.8 ± 3.2 | 155 of 172 | 12 of 890 |

Choosing the build first gives the same results and less than half the odd picks. The core constraint is what pulls
in rare items: it forces a build around the best-scoring 3-item core, and when no real build holds that core, the
later slots fall back to per-slot picks.

### Three variants side by side (`core_order.py`)

The variants:
- **A core_first:** today.
- **B build_first:** the best real build, with its core taken from the most played AramHex 3-item core inside it.
- **C no_core:** the same build with no core at all, ordered by how often each item is bought inside a 3-item core.

Both tests are fair (champion × team level lead strata):

| | Whole build vs A | Opening (first 3) vs A | First three differ from A | Odd picks |
|---|---|---|---|---|
| A core_first | 0 | 0 | 0 | 64 of 921 |
| B build_first | -0.3 ± 1.4 | +0.7 ± 0.8 | 102 of 172 | 27 of 925 |
| C no_core | -0.3 ± 1.4 | +0.3 ± 0.8 | 103 of 172 | 27 of 925 |

All three win the same within noise. B and C hold the same six items and differ only in their opening. In C, the
in-game rules (must-haves, augment rushes, pen slot) would key on path positions 1 to 3, which is what B's core
already is. The real difference is the odd items, which the core-first rule (A) brings in.

## Core items: in game, and players after item 3 (2026-11-28)
- `deviation.py`: 41% of archive players (5,075 with 5+ legendaries) leave the public build that matches their first
  three after their 3rd legendary, about equally when behind, even or ahead (43/41/39%); 16% of the off-build items are
  pure armor/MR. Leaving vs staying, fair test (champion x item count x level lead): -1.1 +- 1.7 pp, no difference.
- `web/tests/unit/core-ingame.test.ts` (CORE_SIM=1): 692 simulated games (173 champions x 4, augments 1/7/11/15 from
  the pool, buys of Next). Today vs a "loose core" engine copy (core = what you own + Next): same buys in 689/692 games;
  churn per buy 0.06 vs 0.06, per augment 0.13 vs 0.13, reversals 6 vs 7, rush delay 0.33 vs 0.35 buys. The fixed core
  changes almost nothing in game: rushes already go Next and must-have items hold. What the core decides is which
  three items open the plan (core_order.py), i.e. the data source, not engine behavior.
