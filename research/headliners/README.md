# Headliner build sims (2026-11-28)

Research only, all **estimated**. Nothing here changes the site, the apps or the build engine. Nico's questions from "Test every headliner's effect on picks": #1 Debonair, #7 True Damage, #8 Space Groove, #9 Bee Band, #12 Arcade, #13 La Ilusión.

Inputs: the all-champion simulator (`simulator/mayhem_sim`), the site's card builds (`/data/overlay.json`, `/data/sim-builds.json`), the owner's lobby archive (DeepARAM-PC `archive/`, 1,268 games, all ten players) and the League wiki (headliner text on "ARAM: Mayhem", champion and item pages, read 2026-11-28).

## Simulator limits found on the way

- **Ability ranks.** `champions.json` holds every ability at its level-18 rank (5/5/5/3), so a level-3 to 6 fight with it overstates flat ability damage and lets the ult fire at level 4. `early_kits.py` rebuilds the kits at low ranks (Q2 W1 E1 at level 4, Q3 W2 E1 R1 at level 6) into a separate game-data folder, and the early sims set `r_ready_chance=0` below level 6. Champion overrides still carry their level-18 numbers.
- **Nilah's passive isn't modeled** (crit -> armor pen, Q damage, healing). `nilah_anvil.py` adds it per build as a hidden stand-in.
- **Kai'Sa's evolutions aren't modeled.** `kaisa_evolve.py` does the threshold math instead.
- **No shields, revives or map objects** (candles, tokens, bees, honey). Those parts are archive data + wiki math.
- **Mana and Tear stacking** are barely valued in a short fight, so Tear and Lost Chapter starts look weak in the sim.

## #1 Debonair: starts with 1,400 + 200/350/500/700 gold

`debonair_starts.py`, pilot on 16 champions (`debonair_pilot.md`, raw per champion in `debonair_pilot/`). Every start of up to 4 starter/part items (one Guardian at most) from the card start, rich starts, the parts of the first two path items and plain stat parts. It fights level-4 teams of five who each hold their own card start. The score is damage per life, which counts toughness too.

| Gold | Best start (sim): median gain over card start | Best start whose gold stays in the path | Current rule (card start + first item's parts) | Best start holds a Guardian |
|---|---|---|---|---|
| 1,400 | +15% | +4% | - | 14 of 16 |
| 1,600 | +18% | +8% | +2% | 11 of 16 |
| 1,750 | +23% | +10% | +8% | 14 of 16 |
| 1,900 | +25% | +14% | +7% | 13 of 16 |
| 2,100 | +31% | +19% | +10% | 15 of 16 |

What it says:
- **At 1,400 the sim already disagrees with real starts for 13 of 16 champions.** It wants a Guardian item plus raw stats (Guardian's Blade even on Darius, Leona and Sona). Real players' starts are data, so the sim's absolute start pick isn't trustworthy and is **not** a candidate to ship.
- **The relative finding is steadier.** With extra gold, putting it into the first item's stat-dense parts (Hextech Alternator, Long Swords, Amplifying Tomes, B. F. Sword) beats the current rule's "biggest part first" fill by about 5 to 9 points at 1,750 to 2,100. The rule often adds Glowing Mote, Sapphire or Rejuvenation Bead, which carry few stats. This is only a lead, because Tear and mana are undervalued in the sim.
- **Tiebreaker (Nico said yes, 2026-11-29).** The engine already does this since 1.4.39 (`RULES.debonairNearTie`): card gold breaks ties when two augments sit inside the best card's noise band. The "same tier and within 2 DeepScore" cut below was my proposal; the noise band stays unless Nico prefers the fixed cut.
- **Tiebreaker numbers.** 500 gold is about 37 seconds of income (archive: about 800 gold a minute from minute 2, 1,000 from minute 14). On the first screen it buys roughly +8% to +20% early-fight damage on a path-only start. On later screens it only moves the next item about half a minute earlier. So gold as a **tiebreaker between close augments** fits the numbers, mostly on the first screen. "Close" still needs a cut (proposal: same tier and within 2 DeepScore points). That's an assumption, so it needs Nico's OK.
- A full 173-champion run takes about 30 minutes, so it belongs on GitHub Actions under the long-run rule. It's worth doing only if Nico wants per-champion start lists despite the 1,400 disagreement.

## #7 True Damage anvils

**Nilah with a crit anvil** (`nilah_anvil.md`, level 18, 3,000 fights per cell, passive stand-in added):

| Build | crit | no anvil | Gold crit (25%) | Prismatic crit damage | Gold AD |
|---|---|---|---|---|---|
| Card crit path (Collector, IE, LDR, BT, Navori) | 100% | 480 | 491 | 508 | 512 |
| Hubris + Collector + IE + DD + Ravenous | 50% | 280 | 331 | 291 | 299 |
| Hubris, no crit (DD, Ravenous, Serylda's, BT) | 0% | 258 | 306 | 258 | 275 |

A crit anvil is worth more on a non-crit Nilah (+19% vs +2%, since the crit path already sits at the 100% cap), but the crit path stays about 60% ahead. **No build shift.** The archive agrees: 27 of 33 Nilah players open with a crit item, and the other 6 still have Infinity Edge in their first three.

**Kai'Sa evolutions** (`kaisa_evolve.md`; wiki: Q 100 bonus AD from items + growth, W 100 AP from items, E 100% bonus attack speed from items + growth; level at each item = archive median 6/10/14/16/18/18):
- On the site's AP path, E never evolves (53% attack speed at full build), even with a Gold attack speed anvil (88%).
- A Gold attack speed anvil + **Berserker's instead of Sorcerer's** reaches E evolve at item 5 (118%).
- On the AP on-hit path (D&D, Nashor's), a Gold attack speed or Swiftness anvil moves E from item 6 to item 2.
- On the on-hit path (Kraken, Guinsoo's, BotRK), a Gold AD or Might anvil (or even Silver AD) moves Q from item 4 to 3.
- **Checked in the archive (2026-11-29, `kaisa_evolve_check.py`):** Q and E count all bonus stats, anvils included; W counts AP from items only. Q: 27 of 106 real Q evolves came before items + growth reached 100 bonus AD (real stats were always 100+). W: 15 games held 115+ AP from non-items without a W evolve. One Bread and Jam Kai'Sa with 10 anvils evolved Q at 44 bonus AD from items + growth and E at 31% attack speed, so anvils do count for Q and E. The table above now adds anvils only to Q and E (the old Gold AP anvil row is gone).

## #8 Space Groove: Guardian start with 1,000 gold

Archive (`first_shop.json`): the first death, which is when the shop opens, comes at a median of 2:16, holding 2,372 total gold. With the disco ball's +1,000:

| First item cost | Path start finishes it at first shop | Guardian start, kept | Guardian start, sold (70%) |
|---|---|---|---|
| 2,900 | 76% | 32% | 60% |
| 3,000 | 70% | 29% | 54% |
| 3,300 | 53% | 22% | 40% |

Without the headliner it's 30% / 11% for a 2,900 item. But the sim at level 6 (`space_groove.md`, enemies holding their first item too) says **Guardian + the first item's parts beats the finished first item for 12 of 16 champions** (median about -6% for the finished item). The Guardian's 950 gold of stats is that efficient. The exceptions are items whose passive is the point: Heartsteel (Darius +24%, Leona +32%), Lich Bane (Sylas +4%) and Luden's for Lux (+5%). So Space Groove doesn't by itself make Guardian starts wrong. The one estimated cue it supports: Heartsteel starters should skip the Guardian. Not shipped.

## #9 The Bee Band

Wiki: a bee or honey crosses the map every 3 to 10 s. Honey heals 15% max Health (Giga 30%) plus 25 / 100 gold. Bees deal 10% / 20% max Health true damage. How often one champion gets hit isn't published, so the sim (`bee_band.md`) assumes one honey every 20 s of fight (and 40 s):
- Honey alone: +1% to +5% damage per life. Nico's rough estimate (2026-11-29) is about one honey every 20 s, so the 20 s runs are the main case.
- **Circle of Death gains a lot from honey:** +2 to +35 points more than without it. The biggest gains come from high-Health and self-heal kits (Swain +30, Sona +35, Soraka +32, Cho'Gath +23, Darius +21, Sejuani +17, Mundo +17) and the smallest from marksmen and assassins (+2 to +6). It scales with the hit rate, so at 40 s it's about half.
- Bees hit everyone for the same share of max Health. That's fairer to Health stackers than to armor/MR stackers, because true damage ignores resists.
- **CC and dashes** can't be tested here: the sim has no map objects, and the archive has no Bee Band trace (the true-damage gap I checked doesn't separate those games). Dashes help reach honey and dodge bees, and displacements can push enemies into a bee. Testing it needs tagged Bee Band games (app first-minute capture).

## #13 La Ilusión

Wiki: a dead ally's candle shields the picker for 250 + 35% max Health and allies within 1,500 for 150 + 15%, decaying over 4 s. Serpent's Fang cuts shields 50% (melee) or 35% (ranged). Archive (`la_ilusion.md`): median max Health is 2,792 at 14:00, and a team loses about 2.9 champions a minute.

- Nico (2026-11-29): candles get picked up, usually by whoever is closest, which is mostly a melee champion, and nearby allies share a weaker shield. So the picker now uses the melee median max Health (3,379 at 14:00).
- One candle at 14:00 is about **2,570 shield** (picker 1,433 + 2 allies 569 each), so about 7,500 shield a minute per team. That's on the scale of the whole team's damage (about 10,000 a minute), though much of it decays unused.
- Serpent's Fang (melee), hitting the picker plus one ally, with half of the shield absorbing, cuts about **1,470 a minute at 14:00**, against a median 1,840 damage a minute per player. Even at a third of that, it's a big jump for one item. It's the first La Ilusión test to run once games can be tagged.
- **Karthus dies the most of any champion** (0.83 a minute vs 0.59 average, +41%). That's about 4.3 more candles for his team in a median game, roughly 11,000 extra shield. His passive keeps him casting after death, so his deaths cost his team less and now pay them back.
- The picker gets the 35% max Health part, so a tank should take the candle. That's an icon-only cue idea, not shipped.

## #12 Arcade (Bit Rush)

Wiki: takedowns have "a small chance" to give a Token (max 4); 4 tokens while dead = Revive at spawn + 125% decaying move speed. The chance isn't published. Archive (`takedown_rates.json`, 12,110 players):

| Role | Takedowns a minute | Deaths a minute |
|---|---|---|
| Support | 2.26 | 0.43 |
| Tank | 1.97 | 0.61 |
| Mage | 1.97 | 0.53 |
| Marksman | 1.93 | 0.57 |
| Fighter | 1.87 | 0.64 |
| Assassin | 1.85 | 0.62 |

- Enchanters get about 15% to 20% more takedowns, so about that many more tokens.
- **Token chance from Nico's "1 to 2 revives a game"** (2026-11-29): 4 tokens per revive over a median 17.8-minute game puts the chance at roughly 11% to 23% per takedown. At 11.5% the expected revives a game are support 1.16, tank 1.01, mage 1.01, marksman 0.99, fighter 0.96, assassin 0.95 (double that at 23%). So supports get about one sixth of a revive more a game. Real, but small. Sona, Seraphine, Nami, Yuumi, Soraka and Milio lead every champion at 2.4 to 2.5 a minute.
- **Sonata is the top augment for takedowns:** holders get +0.20 a minute over the same champion's average (z 5.2, 218 players, about +10%) and die slightly less. Next come Clown College (+0.13), Icathia's Fall (+0.20), Infinite Recursion (+0.09) and BEES!!! (+0.12). This is correlated, not causal, though the mechanism fits (Sonata tags allies, which gives assists).
- A revive still counts as a death, so Tank Engine still loses 65% of its stacks and Hubris still loses Eminence. Revives only add time alive.
- The app idea from Nico's note (pick the augment and buy fast while dead with 4 tokens) fits the existing no-clicks design: show the next buy and augment before death. Not built.

## Nico's answers (2026-11-29)

1. Kai'Sa anvils toward evolutions: "I'd assume so, check to confirm". Archive check: yes for Q and E, no for W (see #7).
2. Bee Band honey: about every 20 s, very rough and varies.
3. Arcade revives: 1 to 2 a game, so about 11% to 23% token chance per takedown.
4. La Ilusión candles: picked up by whoever is closest (usually melee); allies share it at reduced strength.
5. Space Groove disco ball: not at a fixed time; it can come faster when more people dance. So the "first shop" table is a range, not a fixed point.
6. Debonair gold as a tiebreaker: yes. Already live as the engine's noise-band tiebreaker.

## Files

`early_kits.py`, `sim_common.py`, `debonair_starts.py` + `debonair_summary.py`, `nilah_anvil.py`, `kaisa_evolve.py` + `kaisa_evolve_check.py`, `space_groove.py`, `first_shop.py`, `bee_band.py`, `la_ilusion.py`, `takedown_rates.py`, `archive_rates.py`; outputs are the `.md` and `.json` files next to them.
