# Estimated stats

Stats the Mayhem feed (`data/cn/`) doesn't have, estimated from it. `build.py` runs daily in
`.github/workflows/fill.yml` and writes `estimates.json` for the live patch (sections are listed at
the top of `build.py`). Every value is an estimate and should be labelled as one on the site.

`fit_games.py` fits the per-game pieces into `fitted.json` from the owner's own Mayhem game archive
(994 games, all 10 players each). The archive stays on the owner's computer; only aggregates and
coefficients are stored. Refit after big changes:

    python3 data/estimates/fit_games.py ~/path/to/mayhem-backup.json

## Methods and how well they hold up (held-out checks on the archive)

| Section | Method | Check |
| --- | --- | --- |
| `augments` (win rate of an augment on a champion) | logit(champion WR) + λ·(augment's fair WR vs the champions who take it) + a step for the feed's per-champion grade S/A/B/C. λ and the grade steps are fitted. | Binned by predicted lift, games show −3.3 / −1.4 / +1.2 / +2.8 pp for predicted −3.4 / −1.0 / +1.0 / +2.7 pp. Grades alone: S +1.9, A −0.6, B −3.0, C −4.0 pp vs champion WR. |
| `augment_pairs` | Pair share = product of the two pick rates. Win rate adds both lifts on the logit scale. | No pair data to check against. Popularity and win rate are both model output. |
| `profiles` (kills, deaths, assists, damage, split, healing, crowd control, gold, turret damage, CS, largest killing spree, pentakills, game minutes) | Regression on the feed's damage/tank share, kill participation, time dead, melee and class tags, blended with the archive's per-champion average (40 games of weight to the regression). | Correlation with the other half of games across 100 champions: regression alone 0.75 to 0.96 (true damage 0.44); blended 0.89 to 0.98. CS 0.85/0.94, largest spree 0.84/0.89. Pentakills is rough (0.44/0.36; pentas are rare), fine for a top 10, not for exact rates. Game minutes is weak (0.19 regression, 0.09 games): show as a band, not a ranking. |
| `item_timing` | Minute each core item is finished: cumulative cost minus 1,400 starting gold, divided by the profile's gold per minute minus the starting gold spread over the game. | Derived from `profiles` and core builds; no timeline data to check against. |
| `rarity_odds` | Overall: share of all augment picks per rarity in the feed. Per stage and stage to stage: counted in the archive (~9,900 picks per stage). | Counting, ±1 pp. |
| `augment_stages` | Share of each augment's picks at each stage, counted in the archive (augments with 10+ picks). | Counting. Small augments are noisy. |
| `items` | Item WR and lift = pick-weighted over champions (champion pick × item pick). Slots 1 to 3 from the order in core builds. Augment-granted items flagged from `guide/augment_rules.json`. | Exact aggregation of the feed. Full builds are unordered, so there's nothing past slot 3. |
| `item_slots.json` (`item_slots.py`, run by hand on the owner's computer) | Legendary slot (1st to 6th) each item is first bought in, per champion and over all champions, from the purchase timelines of all ten players in the owner's archive (1,206 games, 12,060 player rows). Champion cards put the items after the core into 4th, 5th and 6th item columns with it: the champion's own counts (the item's all-champion split only when the champion has no buys of it; Nico 2026-11-29, no pulling from other champions), listed in each slot holding 34%+ of its later buys. Which items show and their DeepScore still come from the feed. | Counting. Slot 6 is thin (few players finish six legendaries). |
| `augment_starts.json` (`augment_starts.py`, run by hand on the owner's computer) | What each augment's first-screen pickers start with (Mayhem offers the first augment before the first shop), against what the same champions' other players start with, from the other players in the owner's archive (12,139 player rows, augments with 15+ first picks). `merge.py` marks a champion's starting row when the champion's first-screen picks of such augments explain at least half of its games, or when those augments explain at least half of all the start's archive buyers (10+ buyers, and enough first picks on the champion to fill half the row); an augment counts only with 5+ of the start's buyers behind it (Upgrade Stormsurge: Hextech Alternator; Wooglet's Witchcap: Needlessly Large Rod; Armored Impact: Chain Vest; Ultra Hydra: Tiamat); a marked start never becomes the card's default. It also writes each champion's `augment_starts` (augment -> start) where the augment's first-pickers most often start something and it at least doubles that start for the champion; the apps switch the starter to it when that augment is taken first (build engine `startFor`). | Counting; the shift is measured over all champions and applied to each champion's own augment games. The 50% line is a chosen threshold. |
| `augment_drivers.json` (`augment_drivers.py`, run by hand on the archive) and `augment_free.json` (`augment_free.py`, daily) | Which augments make their holders start or build each item more than the same champions' other players (all ten players, taken before the decision, z >= 3), then each champion's share of every start item and built item those augments account for at the live patch's augment picks, and the win-rate points those players carry (champion x augment win rate). The card's DeepScore for single items, starts and six-item builds ranks without them; the shown numbers stay the real ones (Nico chose 2026-11-29). | Estimated: pooled pulls applied as each champion's own rate times the rise. Card held-out fair test 0.0 +- 0.4 pts (augment-aware +0.7 +- 0.3); research/rule-audit. |
| `augment_projected.json` (`simulator/tools/project_new_augments.py`, every patch day in simulator-patch.yml) | Projected lead (win rate minus the champion's augment average, fraction) for each modeled augment AramHex's latest patch has no games with, per champion: its real build with and without the augment in the simulator, placed among the champion's own augments by the shared calibration (real games set the level), clipped to their real range. The site's Projected DeepScore for game-less augment rows (card-score.ts projectedLead); King Me and other random or gold augments aren't modeled, so they keep the grade prior. | Projected: simulator through the calibration (held-out direction on clear augment pairs about 64%). |
| `first_item_starts.json` (`first_item_starts.py`, run by hand on the owner's computer, after `augment_starts.py`) | The most common starts of players whose first finished Legendary is each item, from the other players in the owner's archive (starts their first augment drives left out). A card or build style that no listed start fits (AP Amumu, crit Shaco, Gnar) shows the most common one whose every item goes into the build, marked Estimated; needs 20+ players on the item and 5+ on the start. | Counting over all champions; the 20 and 5 lines are chosen thresholds. |
| `start_leads.json` (`start_leads.py`, run by hand on the owner's computer) | The first Legendary a start's buyers nearly all finish, from the other players in the owner's archive (Dagger + Vampiric Scepter: Blade of the Ruined King). The app's Other starts list points its arrow at that item, and calls the start another build's when the build shown doesn't have it. | Counting over all champions; needs 10+ buyers and 90%+ on one item, both chosen thresholds. |
| `guardian_starts.json` (`guardian_starts.py`, daily) | Champions whose Guardian's Hammer holders win about as much as or more than their Guardian's Blade holders, over the last two patches: the app lists Long Sword + Guardian's Hammer as a rare start there, without a score. | Compares the two items with each other only (both sit unused in recipes until sold); within 1 point and the 95% margin, 1,000+ games of each. |
| `augment_items` | P(item given augment) = sum over champions of P(champion given augment) × P(item given champion). | Popularity only, assuming independence. |
| `duos` | Lift = pair WR − sigmoid(logit A + logit B). | Exact on the feed's top 2,000 pairs. |
| `game_length`, `side` | Counted in the archive. | Blue 53.3% over 994 games (±1.6 pp). |
| `fun` | Top 10s from the feed and `profiles`. | |

## Early-window builds (`early_builds.json`)

`early_builds.py` covers the first days after the builds feed restarts (every week or two, not on patch days),
when a rare champion's six-item builds stand on a few hundred games. Each build's win rate is blended with the
same build at the end of the previous window (up to 800 games of weight), moved by the champion's win-rate change
between patches and by the pooled change of items the patch changed; builds with removed items are dropped.
Champions whose builds are mostly under 400 games this window get the blended core, full builds and single
items on their page, with a note. Backtest on the one finished window in the history so far (79 builds, the first
three days after the 2026-10-28 restart, scored against the window's latest day): raw RMSE 6.6 pts, blended 5.2.
The patch adjustments could not be checked yet (no patch fell between a window and the one before it); rerun
`python3 data/estimates/early_builds.py --backtest` as more windows pass.

## Early vs late game (`power_curve.json`, simulated)

`power_curve.py` runs the Simulator on each champion's best build at level 8 with 2 items, level 13 with
4 items and level 18 with a full build, each against a level-matched dummy, and ranks the damage per
second at each point. `scaling` is log(late / early DPS) as a z-score. Real games can't confirm any
early/late ranking yet: in the archive, no score (this one, base stat growth, class) changes win rate
by game length beyond noise (effect under ~1 point per 4.6 minutes). This curve agrees weakly with how
champions' damage share grows in longer games (r 0.17). Show it as simulated. Full notes:
research note `early-vs-late-game.md` in the project files.

## Weapon of Destiny items (`weapon_of_destiny.json`)

`weapon_of_destiny.py` ranks Legendary items for the Weapon of Destiny augment (Tier List tab). Each
takedown adds 200 gold worth of the item's own upgradeable stats, shared equally among them; the
amounts per 1,000 gold come from the augment's spell data in `kiwi.bin`, the item's stats from the item
bin. Each one's Weapon is the first Legendary item in its core builds (in buy order). Legendary means the
simulator's Legendary items plus every other Legendary item Mayhem's shop sells (`item-groups.json`, e.g.
Mayhem's Hubris 126697), so a build that starts with one isn't credited to its second item. Per item:
`value`, what the site ranks by (each stat's rarity among Legendary items times its worth in `VALUE`: 3 for
Critical Strike Damage and % penetration, 2 for flat penetration, crit and attack speed, 1.5 for healing and
Move Speed %, else 1; averaged over the item's stats), and `share` (how often it's the Weapon, for "Best
with": champions weighted by pick rate x how often they take the augment).

The site labels the tab Predicted and ranks by `value` only (Nico 2026-10-27): the feed shows who takes the
augment but not which games had it, so the win rates of builds starting with an item aren't the augment's.
Refreshed daily by `fill.yml` after the Mayhem stats update.

## Best upgrades per champion (`champion_upgrades.json`, simulated + estimated)

`champion_upgrades.py` writes, per champion, the Pentakill Empowers (start pick Q/W/E, level 18 pick incl. R), the
Weapon of Destiny item and a theoretical best set of 4 augments. Method in the script's docstring; in short:

- Every sim run uses the champion's most popular real build and shared fights (same seed), so two runs differ only
  by the change tested. A run's value is damage per second plus healing, shielding and crowd control per second
  alive, weighted by role (carries count damage almost alone, tanks and supports count protection and CC about as
  much), plus log(time alive) at the role's survival weight (0.25 carries up to 0.6 tanks): fights run until the
  champion goes down, so surviving longer counts, but not in full (a revive or lifesteal loop can double a fight).
- Pentakill: start pick = best average gain at level 8, 13 (training dummies) and 18 (real enemies); level 18 pick
  tried on top of it. Picks are scored for a team fight: crowd control counts by strength (the simulator's
  `cc_hard_seconds`: stun 1, root 0.75, silence 0.5, a slow its amount) at an average champion's damage per second,
  and `pentakill_team.json` (hand-checked from the game's ability values) adds what the one-champion fight can't
  see: heals and shields on allies (Soraka W, Yuumi R, Lulu E...) and team utility (revives, team invulnerability,
  spell shields, team speed) counted as crowd control seconds. Healing and shielding added this way count 1.8x,
  the 0.8 being the survival credit the simulator gives a champion's own healing (median over tanks and supports).
  Win rate boost = BETA x (start gain + 0.35 x level 18 gain), 0.35 being the share of a game's fights at level 18.
  Shown on the Tier List's Pentakill tab (`web/src/lib/pentakill.ts`) and champion pages.
- Weapon of Destiny: candidates are items bought first in 5%+ of the champion's core builds (every Legendary item
  Mayhem sells counts as a first item, Hubris and Rite of Ruin included) or in its popular build; each is upgraded with half its estimated takedowns per game. Score = sim gain x BETA + the item's real
  first-item win rate vs the champion's average (shrunk when rarely bought first).
- Augments: sum of each augment's estimated lift on this champion (`augments` above, shrunk by pick / (pick + 1%),
  and by global pick / (global pick + 0.5%) because brand-new augments with almost no games have a meaningless fair
  win rate) + BETA x sim synergy (gain of the set minus its augments' single gains), softly capped at +-3 points
  so one sim outlier can't decide a set. BETA (win-rate points per unit of log sim gain) is the within-champion
  slope of real lift on sim gain over stat-only augments, where the sim is exact (0.066, r 0.24 over ~1,070 champion-augment pairs; on all modeled
  augments the slope is ~5x flatter from x noise). Searched: 14 best by real lift + 6 best by sim gain, every pair
  simulated, the 25 best sets of 4 re-simulated whole.

About 37,000 sim runs, 2.5 hours on 4 cores; results are cached in `~/.cache/deeparam-sim/upgrades/`. Needs
`make -C simulator mayhem_sim`. Not scheduled: rerun after patches.

## Augment synergy after a pick (`augment_synergy.json`, simulated + estimated)

`augment_synergy.py` scores, per champion, how much one augment is worth on top of another one already taken. The
champion page's augment table uses it once a visitor puts augments in "Your augments" (the round + or drag): the rest re-rank by their
estimated boost plus their synergy with the taken ones (`web/src/lib/synergy-picks.ts`).

- **Rules only (default since 2026-11-20).** The Simulator doesn't play like a real game yet, so it is kept out of
  rankings (it stays a fun tool on the site). `augment_synergy.json` lists the rule pairs below for every champion
  whose pool holds both augments. `--sim` (the 30 most picked augments) and `--full` (the whole pool) still run the
  Simulator for exploration; `--full` writes `augment_synergy_full.json` only, which no page reads.
- **Rule pairs:** `augment_synergy_rules.json`, interactions confirmed in `data/cook-builds/MECHANICS.md` or the
  augments' own text (Ethereal Weapon + Mystic Punch, Vulnerability + Jeweled Gauntlet, snowball augments...), at the
  rule's points (2 strong, 1 some, negative when they clash; pick-order pairs give both orders).
- **Full pool, exploration only** (`--full`, the GitHub workflow `augment-synergy-full.yml`, started by hand, 24 runners, about 15 minutes): every pair
  of every modeled augment in the champion's pool (~800,000 pairs). A 400-fight screen, then the largest 3% per
  champion rerun on 3 seeds of 1,500 fights; `points` is the mean, `lo`/`hi` one standard deviation either side, and
  a pair is kept only when `lo` (or `hi` for clashes) clears 0.15 points. `hidden` marks pairs whose two augments are
  both in the lower half of the champion's pool (real grade, else sim value alone) but strong together: the
  off-meta picks. `augment_synergy_full.json` also keeps the screen value, each augment's value alone and grades.
- There is still no real pair data, so this answers "what does the model expect", not "what do players win".

Not scheduled (needs `make -C simulator mayhem_sim`): rerun after patches and after Simulator changes, about 90
minutes on 4 cores. Shares `champion_upgrades.py`'s cache.

## Synergies (`synergies.json`, estimated)

`synergies.py` (daily in `fill.yml`) scores how well every choice fits each champion: starting items, boots,
full builds and augments, plus each champion's likely augment pairs. Shown in Synergies on champion and
augment pages (`web/src/lib/synergies.ts`), and as the champion page's Expected switch on the build panels.
It replaced the Tier List's Hidden gems tab (Nico 2026-11-07), which listed only rare choices whose whole
next-patch range was above zero.

- **Expected value** (shown on the site): lift x w + alpha x (1 - w), with w = games / (games + K). K is set so
  w equals the fitted carry-over beta at the median rare option's games (about 1,800 to 2,700 games on 16.22),
  so a choice with many games keeps its own lift and one with few leans on alpha. Rows with w < 0.8 are
  labelled "expected", the rest "real". Back-test (5-fold by champion, next patch's lift of rare options,
  RMSE): starting 3.02 raw -> 2.70 expected, boots 1.84 -> 1.71, full builds 2.88 -> 2.49 points.
- **Augments**: the estimated lift per champion (`augments` above), shrunk by empirical Bayes:
  w = tau^2 / (tau^2 + 0.25 / games), tau^2 the spread of lifts across champion and augment less sample noise
  (tau about 2.5 points on 16.22). Written as a score in points; no augment win rates (Riot's policy).
- **Augment combos**: each champion's likely pairs (`augment_pairs` above), scored by the two shrunk lifts
  added up. There is no pair data, so the score is a model estimate and the site says so.
- **Checks** drop a choice from Synergies (it keeps a `flag`; the build panels still show it): not sold, an
  augment-only item, not in the live augment pool, blocked by the bug finder (both augments of a combo are
  checked together, so Traps pairs never show). The best 60 rare choices per family and the top 120 augments
  are run in the Simulator (below).

What follows is the carry-over fit the expected value uses.

- **Lift** = the choice's win rate minus the pick-weighted win rate of the champion's listed options for the
  same slot. **Games** = pick rate x champion pick rate x the patch's estimated total (`data/fill`).
- **Sample-only intervals don't work here.** With tens of thousands of games per choice, a 95% Wilson interval
  is about +-0.5 points, but on 16.20 -> 16.21 rare choices' lifts moved by 1.5-2.6 points between patches.
  Those intervals held next patch's lift only 28% (full builds), 31% (starting) and 47% (boots) of the time.
- **Carry-over forecast** (out-of-time empirical Bayes): over rare options seen on both of the last two
  complete patches, next lift = alpha + beta x lift. Fitted: beta 0.55 full builds, 0.56 boots, 0.60 starting
  items (just over half a rare lead carries over), drift 1.4-2.6 points. Forecast range (90%) = +-1.645 x
  sqrt(drift^2 + (1 + beta^2) x sample variance). 
- **Check** (5-fold by champion, fit without the held-out champions): next patch's lift landed inside the
  90% range 92% (starting), 91% (boots), 92% (full builds) of the time. Flagged gems still beat the usual
  pick next patch 100% (2 starting), 100% (32 boots), 89% (9 full builds), against 66%, 86% and 48% of all
  rare choices.
- **Augments**: no augment win rates are shown (Riot's policy). Listed: augments graded S or A for the
  champion by the feed, taken by under 2%, with a positive estimated lift (`augments` above), in that order.
  No interval: there's no game-level augment data.
- **Stale blocks**: a block identical for 90%+ of champions to the update 7 days earlier is skipped. The
  feed's single items, three-item cores and skill orders have not changed since 2026-10-16 (every patch since
  then shows the same numbers), so those are out until they move again.
- **Viability checks** (`synergy_checks.py`, Nico 2026-11-06: a gem must work in the game, not just in the
  numbers): every item still sold in Mayhem's shop and not one only an augment gives, every augment still in
  the live pool (real picks on the champion show it's in that champion's pool). Simulator, level 18 vs real
  enemies: boots and full builds against the champion's most popular full build ("agrees", or "disagrees" when
  15%+ lower, still listed because the wins are real: on 16.22 that's the full tank Nasus and Trundle builds,
  a known blind spot of the fight model); augments on that build with and without ("agrees", "no gain"; dropped
  when 2%+ worse, since augment gems have no real win rate behind them). Starting items and unmodelled items
  or augments are "not simulated". The Simulator's own pool list (`simulator/data/augment_pools.json`) misses
  43 newer augments, so it isn't used to drop anything.
  Bug finder (`data/checks/check_build.py`, run right before in fill.yml): gems it blocks (Traps list, an
  augment the champion can't be offered) are dropped; warnings (untested stat loops, Simulator vs real games
  gaps) keep a `caution` list and show "check in game" in the Simulator column.
- Association, not cause: the players who choose a rare option may differ from the rest.

## Tried and dropped

- **Counters and worst duos from class matchups**: a class synergy/counter model on the archive did
  worse on held-out games than champion win rates alone (log loss 0.677 vs 0.675). There's no signal
  at this size, so nothing is published.
- **Short/long-game specialists from real games**: per-champion win rate vs game length doesn't repeat
  between halves of the archive (correlation −0.02). Average game length per champion barely varies
  (split-half r 0.14). Only typical game length is published, plus the simulated curve above.
- **Map win rates**: every Mayhem game in the archive is on Howling Abyss (map 12), so there's nothing
  to split.

## Build archetypes (`build_archetypes.json`)

`build_archetypes.py` splits each champion's builds by style (the site's STYLES: crit, on-hit, AP, lethality, AD,
tank, enchanter), so Ashe gets an AP build and a crit build. Items take their style from the Simulator's item roles,
else their item class; each 3-item core takes the style most of its items share. An archetype is kept above 3% of the
champion's games with a Wilson interval within +-3 points (else the most played one stands alone, `few_games`). Per
archetype: `share`, `games`, `win_rate`, `lift`, `starters`, `core`, `boots`, `later`, and `augments` by rarity.
Augments are champion-wide in the feed, so an archetype's are the most picked whose official build tags fit its style
(or have none), marked `augments_estimated`. The champion page's archetype switch and the overlay both read this file.
Refreshed by fill.yml.

## Tier List build rows (`tier_splits.json`)

`tier_splits.py` lists champions whose builds (the champion page's build tabs, not niche) win so differently that one
Tier List row would let the weaker build drag the stronger one down (Nico 2026-11-28: "own row per build"). Each build's
`share` and `lead` come from the champion's legendary items held at game end (AramHex champion x item table), a lead
being its items' win rate minus all of the champion's legendary items'. Listed: two or more builds at 15%+ of its buys,
the best one's lead over the worst holds in the previous patch's top bracket and the rest of its players (or the
previous patch as a whole) and the champion page's core win rates agree. The Tier List (web/src/lib/tiers.ts) then
gives one row per build when their DeepScores differ by `SPLIT_GAP` (8) or more, scored on the champions' own scale.
Estimated. Refreshed by fill.yml after the build archetypes.

## mechanism_profiles.json

What each augment and item directly changes for the player holding it: the gap to the same champion in games of a
similar length (5-minute bins) in damage to champions, healing done, damage self-mitigated and crowd control on
others (% change per minute) and deaths (change per 10 minutes), each with a z score. Made by
`profiles.py` (research/mechanism-profiles, run on a DeepARAM-PC checkout) from the owner's archived lobbies, all ten
players, items folded to base ids; only picks with 60+ holders, and only change and z are kept (no sample sizes).
Correlational like win rates, but one step from the mechanism, so it explains a pick and never ranks or filters one.
Shields on allies aren't measured. Read by `web/src/lib/mechanisms.ts`: augment DeepScore hover and item pages show
up to two effects with |z| >= 3 and at least 8% (0.3 deaths per 10 minutes), labelled estimated; served to both apps at `/data/mechanism-profiles.json`.

## boots_slot.json

How many legendary items players buy before their finished boots (0-3), per champion, with the number of boots
buyers: the most common count in the owner's archived lobbies (all ten players). Habit only: with about 50 buyers per
champion, "another slot wins more" moves were mostly chance, so none are made (2026-11-23). Under 20 buyers: null, and
the card uses the overall most common slot. Made by `boots_slot.py <games dir> <timelines dir>` on a DeepARAM-PC
checkout (archive/games, archive/timelines). Read by `web/src/lib/champion-page.ts`.
