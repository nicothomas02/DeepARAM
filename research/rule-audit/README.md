# Build rule consistency audit (2026-11-29)

Nico asked: "are site rules consistent? For example, starting items aren't overweighing particular items due to
augments pushing it?" This checks every card piece (start, first item, core, must-haves, situational, boots, skill
order, spells) for augment-driven skew, and the standing build rules, on the live card as the site and both apps see it.

## Scripts

| Script | What it does |
| --- | --- |
| `dump-cards.ts` | Dumps every champion's card as the site page and the apps' overlay (quick-build) build it: start, path, boots slot, situational, skills, spells. `cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/dump-cards.ts out.json` |
| `rule-checks.ts` | Standing-rule checks over the live cards: situational floor, unique groups, crit cut, data taken from other champions. Same command. |
| `augment_skew.py` | Archive (all ten players, 1,257 games): which augments make holders buy each start item, first item, core item, held item or boots timing more than the same champions' other players (only augments taken before the decision; z >= 3). Then, on AramHex 16.23, the share of each card choice those augments account for (champion's augment pick rate x relative rise, so a champion that rarely buys an item isn't credited with the pooled absolute rise) and the win-rate points those players carry (champion x augment win rate). |
| `threshold_sweep.py` | Arbitrary-rules review: 14 card thresholds at half and double, each scored with the fair test (all tie). |
| `converter_paths.ts` | Each champion's planned path with each converter augment held (`OFF=rule1,rule2` turns engine rules off); run before and after a converter-timing.json change and diff. |
| `role_weights_sims.py`, `role_weights_fit.py` | The simulator's role weights (champion_upgrades.py ROLE_WEIGHTS) refit to real Pentakill Empower results: held-out 16.23 regret 1.21 -> 0.99 pts, but 2-fold across champions +0.00 +- 0.08, so no change. |
| `apply_augment_free.py` | Counterfactual: takes those players out of a tree's inputs (must-have holds, item, start and six-item build win rates) so its cards can be dumped and scored with `research/build-path/card_fair.py`. |

## Results

**Site vs apps parity.** Site page and the apps' overlay give the same start, path, situational items, skills and
build tab on 173 of 173 champions (the four skill "differences" are Nico's pinned orders, which both show).

**Augment-driven share of the card's choices** (AramHex 16.23 x archive pulls, estimated):

| Card piece | Median share | Max | Cards at 20%+ | Win-rate points carried (median / max) |
| --- | --- | --- | --- | --- |
| Start | 8.5% | 36% (Yasuo's Cloak, Upgrade Infinity Edge; those holders win less) | 9 | +0.14 / +1.6 |
| First item | 4.4% | 29% (Fiora's Ravenous Hydra, Upgrade Ravenous Hydra) | 10 | +0.07 / +1.6 |
| Core items (first three) | | 63% (Camille's Ravenous Hydra, Ultra Hydra) | 61 of 519 at 30%+ | max +3.2 |
| Must-haves (held by 50%+) | | 72 of 383 fall under 50% without driven holders, on 61 champions (22 under 45%) | | |
| Situational picks | 4.9% | 49% (Sion's Sunfire, Icathia's Fall) | 36 of 769 at 30%+ (23 Armored Impact: Thornmail, Randuin's, Jak'Sho on tanks) | max +4.8 (Samira's Maw, Draw Your Sword) |
| Boots timing | 0.3% | 7% | 0 | |

Starts already have a guard (data/aramhex/merge.py mark_augment_starts: a start 50%+ explained never leads); the
other pieces have none, though the engine adds the item when the augment is taken (augmentRush, questItems).

**Counterfactual: take the driven players out** (cards dumped, held-out fair test on the archive):

| Taken out of | Cards changed | Fair test (pp) | Augment-aware (pp) |
| --- | --- | --- | --- |
| Must-have holds | 61 must lists, 9 paths | 0.0 +- 0.2 | +0.1 +- 0.2 |
| Single item win rates | 8 paths, situational on 49 champions | -0.0 +- 0.1 | -0.0 +- 0.1 |
| Start win rates | 13 starts | (not scored) | |
| Six-item build win rates | 9 paths | -0.1 +- 0.3 | +0.4 +- 0.3 |
| All four | 23 paths, 12 starts, situational on 51 | -0.0 +- 0.4 | +0.7 +- 0.3 |

No outcome cost and no clear gain: a judgment call (correlation, not causation, says an augment's win effect isn't
the item's), so it waits for Nico.

**Standing rules** (rule-checks.ts):

- Situational floor: 0 picks under 1,000 games. Unique groups: 0 clashes in any path; situational items that clash
  name the build item they replace on the site and in the apps.
- Crit cut: 0 paths with a crit item where crit is under 3% of the champion's styled buys.
- Other champions' data: later-slot placement leaned on the all-champion split (10 buys of weight) for path items on
  98 champions. Fixed here: own buys only, the split only where the champion has none (33 card orders, 14 item sets;
  fair test +0.1 +- 0.2, a tie; odd picks 13 -> 10). Still all-champion: boots slot for 6 champions under 20 buyers
  (own mode would differ only for Ambessa, 9 vs 8 buyers: noise), the estimated start for 3 champions with no
  listed start (Jarvan IV, Trundle, Yorick), and the engine's swap placement (item-buy-slot.json, engine queue).
- Spells: chosen in champ select before any augment, so augments can't push them. Skill orders: the first augment
  comes before the first level-up; the archive's skill level-ups live on the XPS, not measured here. Pentakill picks
  (HEAVY Q etc., which empower one ability) are 2.3% of archive players.

**Building an augment item without the augment** (`blind_followers.py`, Nico 2026-11-29: some public builds copy a
build that needs an augment they don't have). Archive players of a champion whose item is 30%+ augment-driven, first
three legendaries holding it vs not, within champion x legendary count:

| Players | Gap (pp) |
| --- | --- |
| Without any driver augment | -1.4 +- 1.2 (shipped table data/estimates/augment_free.json: -0.8 +- 1.1) |
| With a driver augment | +0.1 +- 1.0 (+1.0 +- 0.9) |
| Control: items under 5% driven, no driver | +0.5 +- 0.9 (+1.8 +- 1.0) |

Copiers do about 2 to 2.6 pp worse than the usual item-buyer gap: suggestive, within noise. Rows are player x item,
so the errors are, if anything, too small.

**Shipped (Nico chose "Yes, everywhere (estimated)", 2026-11-29).** data/estimates/augment_drivers.py (archive, by hand)
and augment_free.py (daily, fill.yml) feed the card's DeepScore (champion-page.ts augmentFree, card-score.ts scoreRows):
single items, starts and six-item builds rank without augment-driven players, shown numbers unchanged. Live: 12 starts,
19 paths and situational picks on 51 champions change; fair test -0.1 +- 0.3, augment-aware +0.6 +- 0.3. Must-haves
follow in an engine-queue PR (core-strictness.json is bundled into the engine): 404 -> 324 must-haves on 78 champions, 11 card
paths, fair test +0.2 +- 0.2. The committed core-strictness.json was already 19 lists behind a fresh regen (daily data).
