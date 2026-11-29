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
