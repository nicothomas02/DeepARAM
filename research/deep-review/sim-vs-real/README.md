# Where the simulator and real games disagree (2026-11-29)

Nico (2026-11-29): "If real games differ from simulator, look more into it. See if there's other places where they disagree."

Three checks, all on aggregates only:

| Check | Real side | Simulator side | Tool |
|---|---|---|---|
| Items | AramHex 16.23 win-rate lift of each champion's 10 most held Legendaries (300+ games), shrunk by 400 games | The item page's role score (damage, time alive, damage taken... weighted per role) for the real build with and without the item | `gaps.py items` → `gaps-items.json` |
| Augments | AramHex 16.23 lift of each champion's 10 most picked augments the simulator models (300+ games) | The same role score with and without the augment | `gaps.py augments` → `gaps-augments.json` |
| Champions | 1,244 archived Mayhem games (12,413 players): share of team damage, and the physical / magic / true split | 5v5 replays of the same games | `simulator/tools/archive_check.py` |

`gap` is the mean, over the champions that hold the item or augment, of (real rank - simulated rank) as a share of the champion's list. A positive gap means the simulator rates it higher than real games do. Real lifts are correlated, not causal: an item held at game end also reflects who buys it and when.

## Items (1,702 pairs, 79 items held by 4+ champions)

| Item | Champions | Gap | Real lift | Archive team share, sim − real | Likely cause | Kind |
|---|---|---|---|---|---|---|
| Blade of the Ruined King | 38 | +0.57 (sim higher on 95%) | −0.5 | +5.1 (1,430 players) | Unclear. Values match the item bin. Candidates: in each simulated fight only the simulated champion hurts the enemies, so current-Health damage may hit fuller targets than in a real teamfight. Or BotRK is an early buy that late items outscale. Needs a test before any change. | Modeling or who buys it |
| Zhonya's Hourglass | 35 | +0.51 | −1.8 | −3.1 | A perfect Stasis on the killing hit every fight. Nico chose "Keep, mark as best case" (#867, #868). | Decided |
| Endless Hunger | 36 | −0.48 (sim lower on 94%) | **+4.1** | — | Feast's takedown omnivamp isn't simulated (items.json note). The simulator has no takedowns in a fight. | Unmodeled mechanic |
| Runaan's Hurricane | 14 | −0.40 | +0.9 | **+10.9** (636) | The two checks point opposite ways. In 5v5 the bolts give too much team share; in the single-champion fight they add little. Same lead as the earlier cone geometry check. | Modeling (bolt targets) |
| Voltaic Cyclosword | 13 | −0.40 | +1.0 | — | Its slow and energized burst are utility the fight model scores little | Unmodeled utility |
| Bloodthirster | 23 | −0.32 | +1.8 | — | Shield and lifesteal value outside the fight (sustain between fights) | Between-fight value |
| Warmog's / Spirit Visage | 47 / 43 | −0.24 | +1.4 / +0.1 | −3.4 (Warmog's) | Regeneration between fights; tank damage under in 5v5 (see tanks below) | Between-fight value |
| Rylai's / Banshee's | 22 / 5 | −0.30 / −0.56 | −1.2 / +2.0 | −3.0 (Banshee's) | Slows (kiting) and a spell shield aren't valued by a stand-and-fight model | Unmodeled utility |
| The Collector | 52 | +0.27 | −0.8 | — | Execute counted at its full threshold. In real games the lowest enemy isn't always yours to hit. | Modeling |
| Yun Tal Wildarrows | 18 | +0.23 | +0.9 | **+7.8** (493) | Crit assumed at its full 25% from purchase (items.json note) | Assumption |
| Heartsteel | 68 | +0.21 | −0.5 | — | Stack count assumed | Assumption |
| Dawncore / Flowing Water | 9 / 8 | −0.22 / −0.19 | **+2.9 / +3.9** | — | Their value is ally heals and shields, which the role score counts only for supports | Role weights |

## Augments (1,730 pairs, 86 augments held by 4+ champions)

The simulator has no weight in augment advice (house rule). These are for the augment model only.

| Augment | Champions | Gap | Real lift | Likely cause |
|---|---|---|---|---|
| Weapon of Destiny | 41 | −0.65 | +3.7 | Not simulated: it depends on takedowns |
| Armored Impact | 30 | −0.44 | +5.1 | The empowered attack comes on a 10 s cooldown; its armor scaling may be undercounted (confidence "approx") |
| The Boom and the Bass | 48 | −0.39 | +5.0 | Same: the empowered attack after each ability is "approx" |
| Circle of Death | 4 | −0.75 | +7.3 | Only your own healing is converted, and overhealing counts in full. Ally heals aren't converted. The wiki wording needs checking. |
| Clown College | 12 | −0.40 | +3.8 | Only Backstab is modeled, on about 30% of attacks |
| Steel Your Heart | 34 | −0.28 | +4.0 | Heartsteel stand-in of 400 stacks, tripled |
| Jeweled Gauntlet | 57 | +0.45 | +0.1 | Ability crits at full 25% crit plus AP crit; real ability crit rates may be lower |
| Critical Rhythm | 16 | +0.47 | +0.4 | Attack-speed stacks held at max |
| Celestial Body | 24 | +0.35 | +1.8 | Time alive gain from 1,500 Health outweighs its 10% damage cut |

## Champions (archive, 1,244 games)

**Team damage share** (sim minus real, points). The simulator gives too much to Kalista +13, Kayle +13, Ashe +12, Anivia +12, Aphelios +10, Tryndamere +9, Yasuo +9 and Jinx +8 (Yunara was +8, now −0.5). It gives too little to Mel −10, Twisted Fate −10, Elise −9, Vel'Koz −9, K'Sante −8, Teemo −8, Gwen −7, Rumble −7, Sett −6 and Thresh −6.

- Marksmen run high as a group. `ranged_attack_rate` stays at 1 by the 2026-11-28 decision (a lower rate fixed marksmen but hurt the rank checks). A per-champion fit, like Kog'Maw's, would fix them one at a time.
- Mel: Rebuttal's reflected missiles likely aren't counted. Twisted Fate and Teemo: the gap is in the kit, not the attack rate (2026-11-28 check).

**Damage type** (points of damage on the wrong type):

- **Rek'Sai 24.1 → 8.7, FIXED in this PR.** Furious Bite at full Fury deals 120% damage as true damage (wiki). Fury fills at 25 per attack or ability hit, so in a fight E is cast at full Fury. The simulator had it physical, giving a true share of 1% against 18% real.
- **Yunara 23.6 → 9.7, FIXED in this PR (146 players).** Real magic is 38%; the simulator had 16%. Two kit pieces were missing (game data):
  - Vow of the First Lands: crits deal 10% (+0.1% per AP) of the crit's damage as bonus magic damage (`YunaraPassive` Calc_Damage_Amp).
  - Transcend One's Self (R, 15 s): W becomes Arc of Ruin, 480 (+120% bonus AD, +75% AP) magic at R rank 3 (`Calc_RW_Damage`, 160/320/480). W's cooldown is cut 80% (`RW_CDR`) as R starts and as it ends. This is a new kit mechanism: `r_form` / `r_form_cdr` in kit_passives.json, with the form's version of a slot as that slot's first variant. Reading "cut 80%" as 80% off the cooldown left is my reading of the wiki.
  - With both, her team share gap went from +8.4 to +10.6. Her attack rate then comes from her own games, as Kog'Maw's does: share gap +10.6 at 1.0, +6.7 at 0.8, +3.4 at 0.65, −0.5 at 0.5. Physical share is 75%, 74%, 72% and 70% at those rates (real 60%). Both point the same way, so it's set to 0.5.
  - Overall archive scores: share MAE 6.35 → 6.29 and champion MAE 3.21 → 3.15. Champion Spearman went 0.699 → 0.695.
  - Her damage in a single-champion fight drops about 38% (15,852 → 9,843 per fight in the pinned crit test).
- **Tanks.** Physical runs 10 to 16 points under: Nautilus 0.37 real vs 0.21 sim, Rammus, Sejuani, Shen, Alistar and Leona. Their item holders' team share is also low: Sunfire −3.4, Hollow Radiance −3.4, Jak'Sho −3.1. Tanks attack more in real games than the fight model lets them.
- **True damage overall** is 7.8% real vs 3.1% sim. Summoner spells (Ignite) aren't simulated. Partly kit too: Ahri's Q return pass, Master Yi's Wuju Style, Sett's Haymaker, Pyke's R and Vel'Koz's passive.

## Every champion's attack rate from its own games (2026-11-29)

Nico (2026-11-29): "can we do this to all other champs as well to ensure fairness and accuracy/precision?" and "see if state of matches affect it (would expect higher attack rate on immobile tanks and lower on dashing assassins for example)".

- **Tool:** `fit_rates.py` replays the 1,244 archived games at attack rates 0.25 to 1.0. Champions are split into 3 groups; each run moves one group, so teammates mostly keep their own rate. Result: `fit-rates.json` (per champion, aggregates only).
- **A rate is applied only when all of these hold:**
  - the champion has 30+ players;
  - the gap at the current rate is more than twice its noise (8 points per player over √players);
  - the rate closes the gap;
  - physical share is no further from real at the new rate (0.3-point tolerance);
  - the rate is 0.35 or more (below that the attacks all but vanish, so the gap is in the kit).
- **Applied (14):** Akshan 0.6, Ashe 0.35 (was 0.4), Caitlyn 0.82, Draven 0.8, Kindred 0.63, Pyke 0.46, Quinn 0.78, Samira 0.49, Smolder 0.53, Tryndamere 0.46, Varus 0.77, Viego 0.58, Xayah 0.65, Zeri 0.75. Each one's gap is now within ±0.5 points.
- **Archive check:** share error 6.03 → 5.93 points, champion error 2.83 → 2.54, champion rank 0.694 → 0.697, player rank 0.504 → 0.502.
- **Independent check** (101 data, `simulator/tools/validation.py`, not used in the fit): rank 0.652 → 0.649, role-adjusted 0.662 → 0.664, damage taken 0.843 → 0.845. Flat within its 95% range (0.53–0.74), so the gain is real on the archive and costs nothing elsewhere.
- **Not applied, fitted rate under 0.35:** Garen 0.27 and Rengar 0.25. Their gap (+3.5) is likely in the kit (Garen's E, Rengar's empowered abilities).
- **Not applied, physical share moves away:** Kayle +12.6, Tristana +6.6, Vayne, Master Yi, Jayce, Corki, Kog'Maw (stays 0.6). Their gap is in the kit.

**Match state.** Each champion's games were split in half three ways:
- **Mobility:** the enemy team's dashes and blinks, more than 3 vs 3 or fewer.
- **Frontline:** enemy tanks and fighters, more than 2 vs 2 or fewer.
- **Stage:** finished items held, more than 4 vs 4 or fewer.

None of the splits is supported for any champion: the bootstrap 90% range of the rate difference always includes 0. The directions don't agree either. Against mobile teams, 14 champions fit a lower rate and 14 a higher one. With 25 to 75 players per half, a real effect would have to be large to show. So every champion keeps one rate. This is worth re-testing as the archive grows.

**Gaps attack rate can't explain (kit work, 30+ players):**
- Simulator too high: Anivia +13.3, Kayle +12.6, Yasuo +9.1, Karthus +9.0, Nocturne +8.7, Aatrox +7.9, Shyvana +7.0, Cassiopeia +6.7, LeBlanc +6.7, Tristana +6.6, Yone +6.0, Brand +4.9, Zed +4.4.
- Simulator too low: Mel −9.2, Twisted Fate −9.1, Vel'Koz −7.2, Gwen −7.0, Elise −6.9, Rumble −6.5, Teemo −6.4, Sett −6.0, Maokai −5.9, Thresh −5.6, Rell −5.3, Jhin −5.0, Leona −5.0, Graves −4.8.
- 70 of the 124 kit cases are outside noise.

## Realistic vs Simple (`realistic`)

- `--set realistic=0` is the plain calculation: every attack window used (no attack rates), no skillshot dodged, every enemy ability lands. The default is 1 (realistic).
- Split (2026-11-29, Nico approved):
  - Simple: item stat and DPS numbers, breakpoints, Calculators, augment math.
  - Realistic: the Simulator page, build swaps, item rankings, survival and counter items, role scores.
- Realism factors still to add, each kept only if it improves the match with real games: Zhonya's and Banshee's timing without foresight, takedowns and resets, summoner spells, sustain between fights, fitted hit and dodge rates, target choice, peel and blocking, poke before engage, numbers advantage, level gaps, ally buffs, buy timing, Mayhem effects, mana and channels, wasted heals and shields, tenacity and cleanse, the map.

## Zhonya's without foresight (`stasis_hp`, `stasis_react`, 2026-11-29)

Nico: "Try to mimic player behavior (no complete foresight)". Before, Zhonya's Stasis went off on the exact hit that
would kill, which no player can know. In Realistic mode the player now presses it once their Health is seen under
`stasis_hp` (0.3) of its maximum, `stasis_react` (0.35 s) later on average (each press 0.5-1.5x that, its own random
stream so other draws don't move). A hit that kills before the press lands kills, and a press can be spent on a fight
that wasn't going to kill. Simple mode (`realistic=0`) keeps the perfect Stasis.

Both values are ESTIMATES, not fits: no data has activation timing. Tested against the archive with `item_gap.py`
(within each champion, Zhonya's holders' simulated-minus-real share of team damage against the champion's other
players; 63 champions, 916 holders; 90% bootstrap ranges):

| Zhonya's | holders' gap vs others, points | archive error | champion error |
| --- | --- | --- | --- |
| perfect (before) | -2.19 (-2.55 to -1.80) | 5.928 | 2.541 |
| **0.3 / 0.35 s (shipped)** | **-0.81 (-1.19 to -0.42)** | **5.897** | **2.531** |
| 0.15 / 0.35 s | -0.55 | 5.893 | 2.529 |
| 0.5 / 0.35 s | -1.15 | 5.903 | 2.534 |
| 0.3 / 0.1 s | -1.40 | 5.907 | 2.535 |
| never pressed | -0.15 (-0.53 to 0.25) | 5.891 | 2.530 |

Why the values aren't fitted to this table: the archive check's share is damage per second alive, so every second
in Stasis (alive, dealing nothing) counts against the item, and none of what surviving buys in a real game (the next
fight, no death timer) counts for it. "Never pressed" scores best for that reason, not because players never press
it. Fitting the threshold here would push it to 0, so the shipped values stay the estimates, and the table is
evidence that realistic timing is closer to real holders than the perfect Stasis. Crediting survival is the job of
the takedowns/death-timer factor. Team fights: holders' simulated deaths vs other players went +11.1% (perfect) ->
+6.3% (real games, earlier `zhonya/archive_zhonya.py`: +5.5%, not significant). Independent 101 check: rank 0.649,
role-adjusted 0.664, taken 0.845 -> 0.842 (flat). Lux's pinned fight (Zhonya's at level 13): damage per fight 7,815
-> 5,859, since a burst that kills her from above 30% Health now kills her.

Banshee's Veil needs no change: it blocks the next ability on its own, with no player timing.

## Kit gaps, biggest first

Summoner spells and crediting survival were measured first and each moves the archive match by under 0.1 point
(Mark is 15-100 true damage on an 80 s cooldown; Ignite is under 1% of picks, AramHex 16.23; weighting the share by
time alive: 5.85 -> 5.78 per player, champion error flat). Single champions' kits are off by up to 13 points, so
those come next, one at a time, each from the wiki and checked against the archive.

- **Anivia** (37 players): Glacial Storm followed its target at x2.5. Now it stays where it was placed, deals half
  its rate while forming (1.5 s) and 300% after, drains 55 mana a second, and ends on hard crowd control, past its
  1,000 tether or once no enemy has been in it for a second (an assumed player choice), with its cooldown after.
  Gap +12.5 -> +3.3 points (noise about 2.6). Archive error 5.897 -> 5.874, champion error 2.531 -> 2.477; the
  independent 101 check 0.649 -> 0.653 (role-adjusted 0.664 -> 0.666). Frostbite still doubles every cast (assumed
  chilled), which is most of what's left.
- **Kayle** (79 players): Aflame's fire wave hit every enemy within 350 of her target. Per the wiki it is launched
  from Kayle through the target, 755 long, 200 wide, spreading 18 degrees; now modeled as that line (`line` on a
  passive). Gap +13.5 -> +12.6; archive error 5.874 -> 5.868. Most of her gap is game stage: the archive replays
  every player at level 18 with all their items, while Kayle only gets 525 range at 6, waves at 11 and 625 range plus
  permanent Exalted at 16, so a whole game's share is far below her level-18 share. That is the next factor
  (buy timing and level over a game), not more Kayle tuning. Not modeled: the wave rolls crit per target.

### Game stage (tested, not kept)

`game_stage.py` replays each archived game at six stages (each player's first 1-6 finished items in the order
bought, at levels 7/10/12/14/16/18 with the augments Mayhem offers by then: levels 3, 7, 11, 15) and sums each
player's damage per second over the stages against their team's. The stage levels are estimates (no levels or
timestamps in the archive). Per player the error goes 5.866 -> 5.729, but per champion it gets worse, 2.479 ->
2.840, and Kayle only moves +12.9 -> +11.5. So it doesn't explain the kit gaps and stays out of the model;
`archive_check.replay(upto=, augs_upto=)` keeps the option for later checks.

### Casters' attacks and their reach (kept)

Nico (2026-11-29) asked whether the simulator misses casters who poke from beyond their attack range, while
shorter-range ones like Ahri weave attacks between abilities. `caster_range.py` replays the archive once and, for
each of the 54 ranged casters (no physical ability hits) with 12+ players, compares their basic-attack damage
(physical, for these kits) with the simulator's at the caster rate 0.4, both as a share of their own damage and as
a share of their team's (which doesn't move when their abilities are off in the simulator).

- Range doesn't predict it: the implied rate correlates 0.0 with attack range and 0.1 with ability reach. Short
  reach Lillia, Viktor and Malzahar attack less than 0.4; long reach Xerath and Seraphine attack more.
- On average 0.4 is right (players-weighted 0.38). Ahri measures 0.41, so her Lich Bane value is already right.
- 15 champions are clearly off (team-share gap over 3.1 standard errors, which allows for testing 54 champions,
  and their own physical share off the same way) and now carry their own `attack_rate` in `kit_passives.json`:
  Aurelion Sol 0.14, Karthus 0.15, Veigar 0.22, Soraka 0.23, Lillia and Taliyah 0.24, Vel'Koz 0.25, Syndra and
  Viktor 0.27, Vladimir 0.56, Seraphine 0.64, Rakan 0.66, Xerath 0.69, Sona 0.73, Swain 0.79.
- Their attack-damage error falls from 0.40 to 0.12 points of team damage (own physical share error 2.7 -> 1.1
  points). Team share error, champion error (2.47 -> 2.48) and the 101 check (0.653) stay where they were, so the
  change is about which items pay off (on-hit and attack items), not about overall damage.

## Rates rechecked on the 30 Hz tick (2026-11-30)

The simulator moved to League's 30 Hz server tick (#930), so both fits were rerun on it.

- **Casters (`caster_range.py`):** every caster's gap moved by 0.4 standard errors or less. The same 15 stand out,
  the correlations stay at 0.0 (attack range) and 0.1 (ability reach), and the players-weighted rate is 0.39. No
  caster rate changes.
- **Every champion (`fit_rates.py`, `fit-rates.json`):** the 14 rates applied on 2026-11-29 are all within noise on
  the tick. Ashe fits 0.34 against her 0.35. Two champions whose gap was just inside the noise now clear it, with
  physical share moving toward real, and get their own rate: **Gangplank 0.62** (gap +1.8 at 1.0, physical 78% → 75%,
  real 70%) and **Riven 0.53** (gap +2.3, physical 97.9% → 97.5%, real 90%).
- With those two: share error 5.85 → 5.84, champion error 2.45 → 2.42, champion rank 0.711 → 0.714, damage-type
  error 11.1 unchanged. 101 check (not used in the fit): rank 0.660 → 0.663, role-adjusted 0.676 → 0.679.
- Still not applied: Garen (0.31) and the casters' kit cases, for the same reasons as above.
- After Riven's Broken Wings became three casts with attacks between (#942), her gap at 0.53 is +0.9 points (58 players, inside the noise), so 0.53 stays.

## Attack rates for the true 5v5 (2026-12-05)

`fit_rates.py --sim-args=--team5 --split-half --trials 20` refits every champion's attack rate inside the true 5v5 (`mayhem_sim --team5`). The per-champion rates were fitted for the older team mode. In the 5v5, several of them were far off: Kha'Zix, Jayce and Yunara matched almost exactly in the older mode and missed by 6 to 7 points in the 5v5.

`--split-half` is the calibration thread's rule. A champion keeps its own rate only if the rate fitted on one half of its games (crc32(game) % 2) brings the other half's gap closer to 0 than its class rate does, in both directions. Every other champion gets its class rate.

Result:
- 17 champions keep a fitted rate.
- 28 champions that had a kit rate fall back to their class rate.
- Output: `fit-rates-team5.json`, aggregates only.

The rates live in `simulator/data/mayhem_rules.json` under `team5_attack_rates`. Only the 5v5 reads them.

Archive scores, 5v5, 20 trials (skill, all games):

| Score | Before | After |
|---|---|---|
| Share | -3.18 | -1.14 |
| Champion | 4.14 | 16.63 |
| Damage type | 70.75 | 70.48 |

Both halves improve on share and champion. Adding the physical-share guard (champions whose fitted rate moves physical share away from real fall back to their class rate) scored worse: share -2.57, champion 9.49. So it was not used. Using the class rate for everyone scored -3.81 and 4.75.
