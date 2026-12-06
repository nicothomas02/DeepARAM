# PBE build preview: 16.23 -> 16.24

Built 2026-12-06T18:36:09Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Only the PBE tab reads this (its "Next patch's builds" card); live tabs and apps don't.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[2].hits[0].scaling.const: 65.75 -> 73.75`
- Champion Briar (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 0.8 -> 0.6`
  - `abilities[2].hits[1].scaling.bonus_ad: 2.4 -> 2.0`
  - `abilities[2].hits[1].scaling.const: 440.0 -> 380.0`
- Champion Darius (changed)
  - `passives[0].hits[0].scaling.bonus_ad: 0.3 -> 0.25`
- Champion Ekko (changed)
  - `resource.pool_per_level: 70.0 -> 60.0`
  - `stats.hp_regen: 1.8 -> 1.6`
- Champion Ivern (changed)
  - `abilities[0].hits[0].scaling.ap: 0.7 -> 0.8`
  - `abilities[1].shield.scaling.ap: 0.5 -> 0.6`
  - `abilities[1].shield.scaling.const: 235.0 -> 215.0`
- Champion Kai'Sa (changed)
  - `abilities[0].hits[0].scaling.ap: 0.45 -> 0.3375`
  - `abilities[0].hits[0].scaling.const: 225.0 -> 213.75`
- Champion Leona (changed)
  - `stats.armor: 43.0 -> 38.0`
- Champion Neeko (changed)
  - `abilities[1].hits[0].scaling.bonus_ad: null -> 0.3`
  - `abilities[2].cc.duration: 2.25 -> 2.35`
  - `stats.attack_speed_ratio: 0.67 -> 0.7`
- Champion Nocturne (changed)
  - `passives[0].hits[0].scaling.const: 127.44 -> 135.6`
  - `stats.ad_per_level: 2.6 -> 3.0`
  - `stats.armor_per_level: 4.2 -> 4.6`
  - `stats.mr_per_level: 1.55 -> 2.05`
- Champion Rumble (changed)
  - `abilities[3].hits[0].scaling.ap: 0.4 -> 0.48`
- Champion Ryze (changed)
  - `abilities[0].hits[0].scaling.ap: 1.1 -> 1.2`
  - `abilities[2].hits[0].scaling.ap: 0.5 -> 0.6`
- Champion Shaco (changed)
  - `abilities[1].duration: 2.0 -> 1.5`
  - `abilities[1].hits[0].scaling.ap: 0.12 -> 0.1`
  - `abilities[1].hits[1].scaling.ap: 0.54 -> 0.45`
- Champion Vayne (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.15 -> 1.25`
  - `abilities[0].hits[0].scaling.const: 114.9425 -> 124.9375`
- Champion Xayah (changed)
  - `stats.ad_per_level: 3.5 -> 3.0`
- Champion Ziggs (changed)
  - `abilities[1].hits[0].scaling.const: 210.0 -> 250.0`
  - `resource.pool: 480.0 -> 420.0`
  - `resource.pool_per_level: 23.5 -> 40.0`
- Item Iceborn Gauntlet (changed)
  - `stats.ah: 15 -> 20`
- Item Ultra Hydra (changed)
  - `effects.trig_own_hp: 0.06 -> 0.04`
  - `effects.trig_splash_own_hp: 0.1 -> 0.07`
- Augment Big Shot (changed)
  - `effects.bonus_ad_pct: 0.25 -> 0.1`
- Augment Hands off the Talent (changed)
  - `effects.trig_bonus_ad: 0.15 -> 0.22`
- Augment Surge Field (new, no simulator effect)
- Augment Titan's Resolve (changed)
  - `effects.stack_af_l1: 3.57143 -> 3.125`
  - `effects.stack_af_l18: 10.7143 -> 9.375`
  - `effects.stack_max: 14 -> 16`
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Akshan | +0.14% DPS | no | berserkers, botrk, collector, essence_reaver, infinity_edge, lord_dominiks | berserkers, botrk, collector, essence_reaver, infinity_edge, lord_dominiks |
| Ashe | -5.12% DPS | yes | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Briar | -1.00% DPS | no | gluttonous, axiom_arc, botrk, endless_hunger, hubris, seryldas | ionian, axiom_arc, botrk, endless_hunger, seryldas, umbral_glaive |
| Darius | -0.32% DPS | no | berserkers, botrk, collector, eclipse, profane_hydra, seryldas | berserkers, botrk, collector, eclipse, profane_hydra, seryldas |
| Ekko | -0.90% DPS | no | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff |
| Gangplank | -0.03% DPS | no | ionian, botrk, essence_reaver, hubris, manamune, seryldas | ionian, botrk, essence_reaver, hubris, manamune, seryldas |
| Graves | -5.24% DPS | yes | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Ivern | +0.69% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Jhin | -5.05% DPS | no | berserkers, hexoptics, infinity_edge, lord_dominiks, umbral_glaive, yuntal | berserkers, collector, infinity_edge, lord_dominiks, umbral_glaive, yuntal |
| Kai'Sa | -0.61% DPS | no | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal |
| Kindred | -5.69% DPS | yes | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Leona | +0.05% DPS | no | sorcerers, blackfire, liandrys, shadowflame, stormsurge, void_staff | sorcerers, blackfire, liandrys, shadowflame, stormsurge, void_staff |
| Lucian | -0.01% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Neeko | -0.04% DPS | no | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff |
| Nocturne | +0.33% DPS | no | berserkers, axiom_arc, botrk, kraken, manamune, seryldas | ionian, axiom_arc, botrk, collector, manamune, seryldas |
| Rumble | -0.01% DPS | yes | sorcerers, blackfire, cryptbloom, horizon_focus, liandrys, shadowflame | sorcerers, blackfire, cryptbloom, liandrys, shadowflame, stormsurge |
| Ryze | +2.20% DPS | yes | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Shaco | -0.33% DPS | no | sorcerers, blackfire, liandrys, lord_dominiks, manamune, void_staff | sorcerers, blackfire, liandrys, lord_dominiks, manamune, void_staff |
| Vayne | -0.02% DPS | no | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal |
| Xayah | -1.09% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, essence_reaver, infinity_edge, lord_dominiks, yuntal |
| Ziggs | +2.35% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | ionian, archangels, blackfire, liandrys, shadowflame, void_staff |

## The site's builds on PBE numbers (the PBE tab's "Next patch's builds")

Each champion page build tab (boots, core, the two after it), six items, 5-enemy fights at level 17, role score over seeds 7, 8, 9, 10; a change counts past 1% and twice its seed noise.

| Champion | Augment | Build | Change on PBE | Vs default live | Vs default PBE | Shift | Counts |
|---|---|---|---|---|---|---|---|
| Aatrox | Titan's Resolve | lethality (default) | -1.47% |  |  |  | no |
| Aatrox | Titan's Resolve | fighter | +1.31% | -3.3 | -0.5 | +2.80 | no |
| Aatrox | Titan's Resolve | tank | -0.59% | 25.7 | 26.0 | +0.29 | no |
| Aatrox | Titan's Resolve | crit | -1.42% | 11.7 | 11.8 | +0.08 | yes |
| Akshan | Big Shot | crit (default) | -6.24% |  |  |  | yes |
| Akshan | Big Shot | ap | -5.51% | -38.7 | -38.2 | +0.47 | yes |
| Aphelios | Big Shot | main (default) | -9.23% |  |  |  | yes |
| Ashe | Big Shot | ap (default) | -2.57% |  |  |  | yes |
| Ashe | Big Shot | crit | -6.78% | 362.4 | 342.6 | -19.79 | yes |
| Ashe | Big Shot | fighter | -9.31% | 56.6 | 45.7 | -10.83 | yes |
| Ashe | Hands off the Talent | ap (default) | +0.90% |  |  |  | no |
| Ashe | Hands off the Talent | crit | +0.45% | 281.7 | 279.9 | -1.77 | no |
| Ashe | Hands off the Talent | fighter | +2.34% | 43.3 | 45.4 | +2.06 | yes |
| Bard | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Bard | Hands off the Talent | enchanter | +0.01% | 18.0 | 18.0 | +0.00 | no |
| Bard | Hands off the Talent | onhit | +1.64% | -21.0 | -21.4 | -0.40 | yes |
| Briar |  | lethality (default) | -2.29% |  |  |  | yes |
| Briar |  | crit | -1.32% | 6.4 | 7.5 | +1.05 | yes |
| Briar |  | fighter | -3.09% | -20.0 | -20.7 | -0.71 | yes |
| Briar |  | tank | -0.80% | 11.2 | 9.6 | -1.62 | no |
| Briar | Big Shot | lethality (default) | -9.64% |  |  |  | yes |
| Briar | Big Shot | crit | -9.10% | 5.6 | 6.2 | +0.57 | yes |
| Briar | Big Shot | fighter | -9.96% | -19.2 | -19.6 | -0.36 | yes |
| Briar | Big Shot | tank | +0.29% | 9.9 | 9.5 | -0.39 | no |
| Briar | Titan's Resolve | lethality (default) | -3.58% |  |  |  | yes |
| Briar | Titan's Resolve | crit | -2.77% | 8.1 | 9.0 | +0.91 | yes |
| Briar | Titan's Resolve | fighter | -5.44% | -21.4 | -22.9 | -1.51 | yes |
| Briar | Titan's Resolve | tank | +0.05% | 11.7 | 11.8 | +0.07 | no |
| Caitlyn | Big Shot | main (default) | -6.52% |  |  |  | yes |
| Caitlyn | Hands off the Talent | main (default) | +2.80% |  |  |  | yes |
| Corki | Big Shot | crit (default) | -8.51% |  |  |  | yes |
| Corki | Big Shot | lethality | -6.79% | -35.8 | -34.5 | +1.24 | yes |
| Corki | Big Shot | fighter | -9.12% | -23.3 | -23.7 | -0.44 | yes |
| Corki | Hands off the Talent | crit (default) | +1.00% |  |  |  | no |
| Corki | Hands off the Talent | lethality | +1.35% | -32.6 | -32.4 | +0.23 | yes |
| Corki | Hands off the Talent | fighter | +1.59% | -21.9 | -21.4 | +0.46 | yes |
| Darius |  | tank (default) | -0.54% |  |  |  | no |
| Darius |  | lethality | -0.34% | -7.2 | -6.7 | +0.48 | no |
| Darius |  | fighter | +0.11% | -10.7 | -9.2 | +1.52 | yes |
| Darius |  | crit | -0.20% | -24.4 | -24.0 | +0.42 | no |
| Darius | Titan's Resolve | tank (default) | +0.01% |  |  |  | no |
| Darius | Titan's Resolve | lethality | -0.66% | -7.4 | -7.2 | +0.24 | no |
| Darius | Titan's Resolve | fighter | -1.66% | -8.7 | -9.3 | -0.59 | yes |
| Darius | Titan's Resolve | crit | +0.55% | -24.8 | -24.5 | +0.35 | no |
| Draven | Big Shot | main (default) | -9.17% |  |  |  | yes |
| Draven | Hands off the Talent | main (default) | +1.06% |  |  |  | yes |
| Ezreal | Big Shot | ap (default) | -0.00% |  |  |  | no |
| Ezreal | Big Shot | fighter | -4.93% | 43.0 | 35.9 | -7.05 | yes |
| Ezreal | Big Shot | crit | -5.52% | 45.4 | 37.4 | -8.01 | yes |
| Ezreal | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Ezreal | Hands off the Talent | fighter | +1.27% | 39.3 | 41.1 | +1.80 | yes |
| Ezreal | Hands off the Talent | crit | +0.02% | 24.8 | 24.9 | +0.03 | no |
| Fiora | Titan's Resolve | fighter (default) | -1.16% |  |  |  | no |
| Fiora | Titan's Resolve | ap | -1.14% | -15.9 | -15.9 | +0.03 | yes |
| Fiora | Titan's Resolve | tank | -0.01% | -17.8 | -17.7 | +0.11 | no |
| Gangplank | Big Shot | crit (default) | -6.11% |  |  |  | yes |
| Gangplank | Big Shot | ap | -0.07% | -52.6 | -49.5 | +3.11 | yes |
| Garen | Big Shot | crit (default) | -4.56% |  |  |  | yes |
| Garen | Big Shot | lethality | -5.72% | -16.5 | -17.5 | -1.02 | yes |
| Garen | Big Shot | onhit | -4.08% | -29.2 | -28.9 | +0.35 | yes |
| Garen | Big Shot | fighter | -6.38% | -1.5 | -3.4 | -1.91 | yes |
| Garen | Big Shot | tank | +0.04% | -13.5 | -12.9 | +0.59 | no |
| Garen | Titan's Resolve | crit (default) | -0.91% |  |  |  | no |
| Garen | Titan's Resolve | lethality | -0.39% | -18.6 | -18.1 | +0.42 | no |
| Garen | Titan's Resolve | onhit | +0.45% | -25.1 | -24.1 | +1.02 | yes |
| Garen | Titan's Resolve | fighter | -1.08% | -3.5 | -3.6 | -0.16 | no |
| Garen | Titan's Resolve | tank | -0.00% | -10.8 | -10.5 | +0.27 | no |
| Graves | Big Shot | crit (default) | -7.22% |  |  |  | yes |
| Graves | Big Shot | fighter | -8.28% | -42.8 | -43.5 | -0.66 | yes |
| Graves | Hands off the Talent | crit (default) | +0.96% |  |  |  | no |
| Graves | Hands off the Talent | fighter | +2.04% | -40.1 | -39.4 | +0.64 | yes |
| Gwen | Titan's Resolve | main (default) | -1.90% |  |  |  | yes |
| Irelia | Titan's Resolve | onhit (default) | -0.16% |  |  |  | no |
| Irelia | Titan's Resolve | fighter | -1.82% | 10.3 | 8.5 | -1.85 | yes |
| Irelia | Titan's Resolve | tank | +0.09% | 7.1 | 6.4 | -0.66 | no |
| Irelia | Titan's Resolve | ap | -0.28% | -40.7 | -40.9 | -0.16 | no |
| Jhin | Big Shot | crit (default) | -4.98% |  |  |  | yes |
| Jhin | Big Shot | lethality | -4.37% | -33.5 | -33.1 | +0.42 | yes |
| Jhin | Hands off the Talent | crit (default) | +0.58% |  |  |  | no |
| Jhin | Hands off the Talent | lethality | +1.20% | -26.3 | -25.8 | +0.44 | yes |
| Jinx | Big Shot | main (default) | -5.94% |  |  |  | yes |
| Kai'Sa |  | ap (default) | -2.18% |  |  |  | yes |
| Kai'Sa |  | onhit | +0.12% | 85.2 | 89.5 | +4.36 | yes |
| Kalista | Hands off the Talent | onhit (default) | -0.76% |  |  |  | no |
| Kalista | Hands off the Talent | lethality | +1.32% | -51.5 | -50.5 | +1.03 | yes |
| Kha'Zix | Titan's Resolve | lethality (default) | +0.97% |  |  |  | no |
| Kha'Zix | Titan's Resolve | crit | -0.65% | 1.3 | -0.3 | -1.62 | yes |
| Kindred | Big Shot | crit (default) | -6.15% |  |  |  | yes |
| Kindred | Big Shot | lethality | -7.49% | -31.8 | -32.7 | -0.96 | yes |
| Kindred | Hands off the Talent | crit (default) | +0.85% |  |  |  | no |
| Kindred | Hands off the Talent | lethality | +1.52% | -33.7 | -33.3 | +0.48 | yes |
| Lucian | Big Shot | crit (default) | -5.70% |  |  |  | yes |
| Lucian | Big Shot | ap | -0.21% | -56.8 | -54.3 | +2.49 | yes |
| Master Yi | Big Shot | crit (default) | -6.16% |  |  |  | yes |
| Master Yi | Big Shot | lethality | -7.20% | -23.9 | -24.7 | -0.84 | yes |
| Miss Fortune | Big Shot | ap (default) | -0.13% |  |  |  | no |
| Miss Fortune | Big Shot | crit | -9.10% | 40.3 | 27.6 | -12.67 | yes |
| Miss Fortune | Big Shot | lethality | -4.88% | -14.8 | -18.9 | -4.11 | yes |
| Miss Fortune | Hands off the Talent | ap (default) | -0.13% |  |  |  | no |
| Miss Fortune | Hands off the Talent | crit | +1.07% | 20.9 | 22.3 | +1.44 | yes |
| Miss Fortune | Hands off the Talent | lethality | +0.51% | -20.8 | -20.3 | +0.48 | no |
| Naafiri | Titan's Resolve | lethality (default) | -1.74% |  |  |  | yes |
| Naafiri | Titan's Resolve | crit | -0.16% | -0.8 | 0.8 | +1.59 | no |
| Nilah | Big Shot | crit (default) | -8.75% |  |  |  | yes |
| Nilah | Big Shot | lethality | -7.47% | -31.2 | -30.2 | +1.02 | yes |
| Nilah | Titan's Resolve | crit (default) | -2.08% |  |  |  | yes |
| Nilah | Titan's Resolve | lethality | -0.29% | -23.5 | -22.1 | +1.41 | yes |
| Nocturne |  | lethality (default) | +1.27% |  |  |  | yes |
| Nocturne |  | crit | +2.72% | 0.1 | 1.5 | +1.43 | yes |
| Nocturne | Big Shot | lethality (default) | -5.69% |  |  |  | yes |
| Nocturne | Big Shot | crit | -3.52% | 5.9 | 8.3 | +2.43 | yes |
| Nocturne | Titan's Resolve | lethality (default) | +1.00% |  |  |  | no |
| Nocturne | Titan's Resolve | crit | +1.38% | 1.5 | 1.9 | +0.40 | yes |
| Nunu & Willump | Titan's Resolve | ap (default) | +0.32% |  |  |  | no |
| Nunu & Willump | Titan's Resolve | tank | -0.30% | 24.9 | 23.9 | -1.07 | yes |
| Olaf | Titan's Resolve | fighter (default) | +0.17% |  |  |  | no |
| Olaf | Titan's Resolve | lethality | +0.25% | 7.5 | 7.6 | +0.10 | no |
| Olaf | Titan's Resolve | crit | -1.34% | 19.2 | 17.3 | -1.83 | yes |
| Pantheon | Titan's Resolve | lethality (default) | -1.45% |  |  |  | yes |
| Pantheon | Titan's Resolve | crit | -0.67% | -2.5 | -1.8 | +0.75 | no |
| Quinn | Big Shot | main (default) | -7.50% |  |  |  | yes |
| Renekton | Titan's Resolve | lethality (default) | -0.04% |  |  |  | no |
| Renekton | Titan's Resolve | fighter | -0.10% | 19.0 | 18.9 | -0.07 | no |
| Renekton | Titan's Resolve | onhit | -0.99% | 12.4 | 11.3 | -1.08 | yes |
| Renekton | Titan's Resolve | tank | -0.08% | 3.1 | 3.5 | +0.44 | no |
| Rengar | Big Shot | crit (default) | -5.85% |  |  |  | yes |
| Rengar | Big Shot | lethality | -6.85% | 7.3 | 6.2 | -1.14 | yes |
| Rengar | Big Shot | tank | -0.00% | -14.2 | -14.9 | -0.66 | no |
| Rengar | Big Shot | ap | -0.01% | -60.5 | -58.1 | +2.45 | yes |
| Rengar | Titan's Resolve | crit (default) | -1.71% |  |  |  | yes |
| Rengar | Titan's Resolve | lethality | +0.08% | 7.6 | 9.6 | +1.95 | yes |
| Rengar | Titan's Resolve | tank | -0.01% | -2.8 | -1.0 | +1.86 | yes |
| Rengar | Titan's Resolve | ap | -0.50% | -57.4 | -56.9 | +0.52 | no |
| Rumble |  | main (default) | +1.72% |  |  |  | yes |
| Samira | Big Shot | crit (default) | -7.00% |  |  |  | yes |
| Samira | Big Shot | lethality | -6.29% | -18.3 | -17.7 | +0.62 | yes |
| Senna | Big Shot | enchanter (default) | +0.64% |  |  |  | no |
| Senna | Big Shot | crit | -6.54% | -209.0 | -201.3 | +7.65 | yes |
| Senna | Big Shot | ap | -1.39% | -41.4 | -40.7 | +0.76 | yes |
| Senna | Big Shot | lethality | -7.27% | -43.0 | -41.3 | +1.75 | yes |
| Shaco |  | crit (default) | -0.01% |  |  |  | no |
| Shaco |  | ap | -1.86% | -4.5 | -6.3 | -1.75 | yes |
| Shaco |  | lethality | -0.02% | -16.3 | -16.3 | -0.00 | no |
| Shaco | Big Shot | crit (default) | -7.86% |  |  |  | yes |
| Shaco | Big Shot | ap | -1.79% | -11.9 | -6.0 | +5.84 | yes |
| Shaco | Big Shot | lethality | -6.99% | -21.4 | -20.6 | +0.75 | yes |
| Shaco | Titan's Resolve | crit (default) | -1.19% |  |  |  | yes |
| Shaco | Titan's Resolve | ap | -1.83% | -14.4 | -15.0 | -0.53 | yes |
| Shaco | Titan's Resolve | lethality | -0.78% | -18.5 | -18.2 | +0.35 | no |
| Sivir | Big Shot | crit (default) | -6.85% |  |  |  | yes |
| Sivir | Big Shot | fighter | -13.00% | -58.2 | -61.0 | -2.78 | yes |
| Smolder | Big Shot | crit (default) | -9.37% |  |  |  | yes |
| Smolder | Big Shot | lethality | -7.40% | -6.5 | -4.4 | +2.08 | yes |
| Smolder | Big Shot | fighter | -10.34% | 9.3 | 8.2 | -1.13 | yes |
| Smolder | Hands off the Talent | crit (default) | +1.11% |  |  |  | yes |
| Smolder | Hands off the Talent | lethality | +0.68% | -0.2 | -0.6 | -0.42 | no |
| Smolder | Hands off the Talent | fighter | +0.22% | 10.5 | 9.5 | -0.97 | no |
| Tristana | Big Shot | crit (default) | -7.92% |  |  |  | yes |
| Tristana | Big Shot | lethality | -7.15% | -43.7 | -43.2 | +0.48 | yes |
| Tristana | Hands off the Talent | crit (default) | +0.34% |  |  |  | no |
| Tristana | Hands off the Talent | lethality | +1.63% | -46.5 | -45.8 | +0.70 | yes |
| Trundle | Titan's Resolve | ap (default) | +0.04% |  |  |  | no |
| Trundle | Titan's Resolve | fighter | +0.06% | 157.4 | 157.4 | -0.01 | no |
| Trundle | Titan's Resolve | tank | +0.00% | -27.1 | -27.1 | +0.01 | no |
| Trundle | Titan's Resolve | lethality | -0.01% | 20.6 | 20.6 | -0.05 | no |
| Trundle | Titan's Resolve | crit | -1.93% | 144.7 | 139.9 | -4.81 | yes |
| Trundle | Titan's Resolve | enchanter | -0.03% | -9.4 | -9.4 | -0.00 | no |
| Tryndamere | Big Shot | crit (default) | -7.14% |  |  |  | yes |
| Tryndamere | Big Shot | lethality | -7.46% | -23.8 | -24.1 | -0.25 | yes |
| Twitch | Big Shot | crit (default) | -6.75% |  |  |  | yes |
| Twitch | Big Shot | lethality | -6.83% | -72.5 | -72.5 | -0.02 | yes |
| Twitch | Big Shot | ap | +0.00% | -69.1 | -66.8 | +2.24 | yes |
| Twitch | Hands off the Talent | crit (default) | +0.69% |  |  |  | no |
| Twitch | Hands off the Talent | lethality | +2.20% | -67.2 | -66.7 | +0.49 | yes |
| Twitch | Hands off the Talent | ap | +0.08% | -57.2 | -57.4 | -0.27 | no |
| Varus | Big Shot | crit (default) | -4.97% |  |  |  | yes |
| Varus | Big Shot | onhit | -2.06% | -20.3 | -17.9 | +2.41 | yes |
| Varus | Big Shot | ap | -0.66% | -47.7 | -45.3 | +2.40 | yes |
| Varus | Big Shot | lethality | -5.94% | -34.6 | -35.3 | -0.68 | yes |
| Varus | Hands off the Talent | crit (default) | +0.84% |  |  |  | no |
| Varus | Hands off the Talent | onhit | -0.91% | -6.4 | -8.0 | -1.63 | no |
| Varus | Hands off the Talent | ap | -0.01% | -49.9 | -50.3 | -0.38 | no |
| Varus | Hands off the Talent | lethality | +1.13% | -47.9 | -47.7 | +0.19 | yes |
| Vayne |  | onhit (default) | -0.68% |  |  |  | no |
| Vayne |  | crit | +0.32% | 2.6 | 3.7 | +1.05 | no |
| Vayne |  | lethality | +1.18% | -44.1 | -43.1 | +1.06 | yes |
| Vayne |  | ap | -0.62% | 1.7 | 1.7 | +0.06 | no |
| Vayne | Big Shot | onhit (default) | -2.11% |  |  |  | yes |
| Vayne | Big Shot | crit | -6.03% | 57.7 | 51.4 | -6.38 | yes |
| Vayne | Big Shot | lethality | -4.01% | -23.9 | -25.4 | -1.52 | yes |
| Vayne | Big Shot | ap | -1.96% | 15.0 | 15.1 | +0.16 | yes |
| Vayne | Hands off the Talent | onhit (default) | +0.22% |  |  |  | no |
| Vayne | Hands off the Talent | crit | +1.21% | 3.3 | 4.3 | +1.03 | yes |
| Vayne | Hands off the Talent | lethality | +2.15% | -43.3 | -42.2 | +1.10 | yes |
| Vayne | Hands off the Talent | ap | +0.64% | 3.6 | 4.0 | +0.36 | no |
| Vi | Big Shot | crit (default) | -5.91% |  |  |  | yes |
| Vi | Big Shot | lethality | -8.80% | -25.0 | -27.2 | -2.26 | yes |
| Vi | Big Shot | ap | -6.38% | -37.6 | -37.9 | -0.30 | yes |
| Vi | Big Shot | onhit | -5.01% | -36.1 | -35.5 | +0.62 | yes |
| Vi | Big Shot | tank | -0.01% | -41.1 | -41.8 | -0.68 | no |
| Vi | Titan's Resolve | crit (default) | -0.85% |  |  |  | no |
| Vi | Titan's Resolve | lethality | -1.26% | -30.4 | -30.7 | -0.29 | yes |
| Vi | Titan's Resolve | ap | -0.62% | -34.8 | -34.7 | +0.16 | no |
| Vi | Titan's Resolve | onhit | -0.27% | -21.3 | -20.9 | +0.46 | no |
| Vi | Titan's Resolve | tank | +0.11% | -28.3 | -28.0 | +0.29 | no |
| Viego | Big Shot | crit (default) | -7.70% |  |  |  | yes |
| Viego | Big Shot | lethality | -7.39% | -13.6 | -13.3 | +0.32 | yes |
| Viego | Big Shot | fighter | -3.99% | -30.1 | -27.2 | +2.89 | yes |
| Volibear | Titan's Resolve | onhit (default) | +0.16% |  |  |  | no |
| Volibear | Titan's Resolve | tank | -0.50% | -5.2 | -5.8 | -0.62 | no |
| Volibear | Titan's Resolve | fighter | -1.19% | 11.0 | 9.6 | -1.48 | yes |
| Volibear | Titan's Resolve | ap | -0.12% | 7.0 | 6.7 | -0.27 | no |
| Xayah |  | crit (default) | +0.72% |  |  |  | no |
| Xayah |  | lethality | -1.42% | -33.6 | -35.0 | -1.42 | yes |
| Xayah |  | fighter | -0.52% | -55.4 | -56.0 | -0.58 | no |
| Xayah | Big Shot | crit (default) | -8.12% |  |  |  | yes |
| Xayah | Big Shot | lethality | -6.65% | -33.3 | -32.1 | +1.15 | yes |
| Xayah | Big Shot | fighter | -9.79% | -54.9 | -55.7 | -0.80 | yes |
| Xayah | Hands off the Talent | crit (default) | -2.19% |  |  |  | yes |
| Xayah | Hands off the Talent | lethality | -0.18% | -34.3 | -33.0 | +1.34 | no |
| Xayah | Hands off the Talent | fighter | +1.42% | -55.1 | -53.5 | +1.65 | yes |
| Yone | Titan's Resolve | main (default) | -2.40% |  |  |  | yes |
| Yunara | Big Shot | crit (default) | -7.63% |  |  |  | yes |
| Yunara | Big Shot | ap | -0.70% | -61.0 | -58.1 | +2.92 | yes |
| Zaahen | Titan's Resolve | lethality (default) | +1.30% |  |  |  | yes |
| Zaahen | Titan's Resolve | crit | -0.69% | 14.2 | 11.9 | -2.26 | yes |
| Zaahen | Titan's Resolve | fighter | -0.53% | -0.4 | -2.2 | -1.79 | yes |
| Zac | Titan's Resolve | tank (default) | -0.47% |  |  |  | no |
| Zac | Titan's Resolve | enchanter | -0.48% | 9.2 | 7.9 | -1.21 | yes |
| Zeri | Big Shot | crit (default) | -9.26% |  |  |  | yes |
| Zeri | Big Shot | fighter | -7.58% | -66.7 | -66.1 | +0.63 | yes |
| Zeri | Big Shot | ap | -0.01% | -65.7 | -62.2 | +3.51 | yes |
| Zeri | Hands off the Talent | crit (default) | +0.71% |  |  |  | no |
| Zeri | Hands off the Talent | fighter | +1.50% | -58.9 | -58.6 | +0.33 | yes |
| Zeri | Hands off the Talent | ap | -0.01% | -58.2 | -58.5 | -0.29 | no |
| Ahri | Hands off the Talent | main (default) | +0.09% |  |  |  | no |
| Akali | Titan's Resolve | ap (default) | -0.67% |  |  |  | no |
| Akali | Titan's Resolve | tank | -0.23% | 10.9 | 10.6 | -0.29 | no |
| Akshan |  | crit (default) | -0.16% |  |  |  | no |
| Akshan |  | ap | +0.27% | -40.3 | -40.0 | +0.26 | no |
| Akshan | Hands off the Talent | crit (default) | -0.16% |  |  |  | no |
| Akshan | Hands off the Talent | ap | +0.93% | -40.0 | -39.4 | +0.65 | no |
| Alistar | Titan's Resolve | tank (default) | -0.15% |  |  |  | no |
| Alistar | Titan's Resolve | ap | -0.04% | -16.6 | -16.5 | +0.08 | no |
| Alistar | Titan's Resolve | enchanter | +0.26% | 33.5 | 33.3 | -0.17 | no |
| Ambessa | Titan's Resolve | main (default) | +0.59% |  |  |  | no |
| Amumu | Titan's Resolve | tank (default) | -0.19% |  |  |  | no |
| Amumu | Titan's Resolve | ap | -0.17% | -7.9 | -7.8 | +0.09 | no |
| Amumu | Titan's Resolve | enchanter | +0.32% | 23.4 | 23.1 | -0.31 | no |
| Amumu | Titan's Resolve | fighter | -0.18% | 8.8 | 9.1 | +0.27 | no |
| Aphelios | Hands off the Talent | main (default) | +0.77% |  |  |  | no |
| Aurora | Hands off the Talent | main (default) | +0.03% |  |  |  | no |
| Azir | Hands off the Talent | main (default) | +0.01% |  |  |  | no |
| Bard | Titan's Resolve | ap (default) | +0.05% |  |  |  | no |
| Bard | Titan's Resolve | enchanter | +0.02% | 18.5 | 18.6 | +0.05 | no |
| Bard | Titan's Resolve | onhit | +0.12% | -21.7 | -21.7 | -0.02 | no |
| Bel'Veth | Titan's Resolve | onhit (default) | +0.65% |  |  |  | no |
| Bel'Veth | Titan's Resolve | crit | -1.06% | 23.2 | 21.1 | -2.12 | no |
| Bel'Veth | Titan's Resolve | ap | +0.11% | -48.9 | -49.2 | -0.31 | no |
| Blitzcrank | Titan's Resolve | ap (default) | +0.07% |  |  |  | no |
| Blitzcrank | Titan's Resolve | tank | +0.07% | -51.3 | -51.3 | +0.03 | no |
| Blitzcrank | Titan's Resolve | enchanter | +0.49% | 0.9 | 1.2 | +0.31 | no |
| Braum | Titan's Resolve | tank (default) | -0.00% |  |  |  | no |
| Braum | Titan's Resolve | enchanter | +0.00% | 36.8 | 36.8 | +0.02 | no |
| Camille | Titan's Resolve | fighter (default) | +0.13% |  |  |  | no |
| Camille | Titan's Resolve | tank | -0.01% | -15.5 | -15.7 | -0.22 | no |
| Cassiopeia | Titan's Resolve | main (default) | +0.10% |  |  |  | no |
| Cho'Gath | Titan's Resolve | tank (default) | +0.01% |  |  |  | no |
| Cho'Gath | Titan's Resolve | enchanter | +0.20% | 8.3 | 8.1 | -0.26 | no |
| Cho'Gath | Titan's Resolve | ap | -0.12% | -9.3 | -9.3 | -0.00 | no |
| Diana | Titan's Resolve | ap (default) | -0.40% |  |  |  | no |
| Diana | Titan's Resolve | tank | +0.12% | -16.0 | -15.8 | +0.18 | no |
| Diana | Titan's Resolve | fighter | -0.50% | -15.6 | -15.7 | -0.09 | no |
| Dr. Mundo | Titan's Resolve | tank (default) | +0.19% |  |  |  | no |
| Dr. Mundo | Titan's Resolve | enchanter | +0.36% | 4.6 | 4.8 | +0.23 | no |
| Ekko |  | main (default) | -0.58% |  |  |  | no |
| Ekko | Titan's Resolve | main (default) | -0.89% |  |  |  | no |
| Elise | Titan's Resolve | main (default) | +0.08% |  |  |  | no |
| Fiddlesticks | Titan's Resolve | main (default) | +0.09% |  |  |  | no |
| Fizz | Titan's Resolve | ap (default) | -0.50% |  |  |  | no |
| Fizz | Titan's Resolve | tank | -0.39% | 1.2 | 0.5 | -0.72 | no |
| Galio | Titan's Resolve | tank (default) | -0.20% |  |  |  | no |
| Galio | Titan's Resolve | enchanter | +0.59% | 4.8 | 5.0 | +0.17 | no |
| Galio | Titan's Resolve | fighter | -0.05% | 2.7 | 2.9 | +0.26 | no |
| Galio | Titan's Resolve | ap | -0.03% | -11.0 | -10.8 | +0.21 | no |
| Gnar | Titan's Resolve | fighter (default) | -0.71% |  |  |  | no |
| Gnar | Titan's Resolve | tank | +0.04% | 48.9 | 49.1 | +0.28 | no |
| Gnar | Titan's Resolve | ap | -0.38% | -9.0 | -8.7 | +0.32 | no |
| Gragas | Titan's Resolve | ap (default) | -0.75% |  |  |  | no |
| Gragas | Titan's Resolve | enchanter | +0.78% | 19.8 | 19.9 | +0.17 | no |
| Gragas | Titan's Resolve | tank | +0.14% | 27.2 | 27.5 | +0.26 | no |
| Graves | Titan's Resolve | crit (default) | -0.94% |  |  |  | no |
| Graves | Titan's Resolve | fighter | -0.73% | -41.5 | -41.4 | +0.12 | no |
| Hecarim | Titan's Resolve | lethality (default) | -0.97% |  |  |  | no |
| Hecarim | Titan's Resolve | fighter | -0.57% | -13.0 | -12.7 | +0.31 | no |
| Hecarim | Titan's Resolve | ap | simulator run failed | | | | |
| Hecarim | Titan's Resolve | tank | -0.02% | -62.2 | -62.1 | +0.05 | no |
| Illaoi | Titan's Resolve | tank (default) | +0.38% |  |  |  | no |
| Illaoi | Titan's Resolve | lethality | -0.79% | 15.5 | 14.5 | -0.99 | no |
| Illaoi | Titan's Resolve | fighter | +0.47% | 29.7 | 29.5 | -0.19 | no |
| Ivern |  | main (default) | -0.43% |  |  |  | no |
| Ivern | Hands off the Talent | main (default) | -0.34% |  |  |  | no |
| Jarvan IV | Titan's Resolve | crit (default) | +0.57% |  |  |  | no |
| Jarvan IV | Titan's Resolve | lethality | -0.15% | -20.6 | -21.2 | -0.55 | no |
| Jarvan IV | Titan's Resolve | enchanter | +0.17% | 22.3 | 23.2 | +0.88 | no |
| Jarvan IV | Titan's Resolve | tank | -0.04% | -22.9 | -23.5 | -0.64 | no |
| Jarvan IV | Titan's Resolve | ap | +0.13% | -51.7 | -51.9 | -0.21 | no |
| Jax | Titan's Resolve | onhit (default) | +0.02% |  |  |  | no |
| Jax | Titan's Resolve | fighter | -0.15% | 0.8 | 0.6 | -0.17 | no |
| Jax | Titan's Resolve | ap | -0.59% | -19.5 | -20.0 | -0.48 | no |
| Jax | Titan's Resolve | tank | +0.05% | -2.7 | -2.6 | +0.06 | no |
| Jinx | Hands off the Talent | main (default) | +0.49% |  |  |  | no |
| K'Sante |  | tank (default) | +0.78% |  |  |  | no |
| K'Sante |  | enchanter | -0.30% | 18.7 | 18.7 | +0.07 | no |
| K'Sante | Titan's Resolve | tank (default) | +0.46% |  |  |  | no |
| K'Sante | Titan's Resolve | enchanter | +0.03% | 18.9 | 18.4 | -0.43 | no |
| Kai'Sa | Hands off the Talent | ap (default) | -1.09% |  |  |  | no |
| Kai'Sa | Hands off the Talent | onhit | +0.16% | 78.6 | 80.9 | +2.26 | no |
| Karma | Titan's Resolve | ap (default) | -0.18% |  |  |  | no |
| Karma | Titan's Resolve | enchanter | -0.05% | 13.7 | 13.7 | +0.00 | no |
| Kassadin | Titan's Resolve | main (default) | +0.17% |  |  |  | no |
| Katarina | Titan's Resolve | onhit (default) | -1.16% |  |  |  | no |
| Katarina | Titan's Resolve | lethality | -0.90% | -15.4 | -15.1 | +0.30 | no |
| Katarina | Titan's Resolve | ap | -0.45% | -15.2 | -14.6 | +0.61 | no |
| Kayn | Titan's Resolve | main (default) | -0.19% |  |  |  | no |
| Kennen | Hands off the Talent | main (default) | +0.00% |  |  |  | no |
| Kled | Titan's Resolve | fighter (default) | -0.08% |  |  |  | no |
| Kled | Titan's Resolve | tank | +0.11% | 34.1 | 28.0 | -6.15 | no |
| Kog'Maw | Hands off the Talent | onhit (default) | +0.61% |  |  |  | no |
| Kog'Maw | Hands off the Talent | ap | +0.01% | 18.9 | 18.3 | -0.66 | no |
| Lee Sin | Titan's Resolve | lethality (default) | -0.11% |  |  |  | no |
| Lee Sin | Titan's Resolve | enchanter | -0.06% | 24.2 | 24.5 | +0.22 | no |
| Leona |  | tank (default) | +0.12% |  |  |  | no |
| Leona |  | enchanter | +0.21% | 19.3 | 19.3 | +0.01 | no |
| Leona | Titan's Resolve | tank (default) | -0.03% |  |  |  | no |
| Leona | Titan's Resolve | enchanter | +0.59% | 19.5 | 19.5 | -0.04 | no |
| Lillia | Titan's Resolve | main (default) | +0.14% |  |  |  | no |
| Lissandra | Titan's Resolve | main (default) | -0.04% |  |  |  | no |
| Locke | Titan's Resolve | main (default) | -0.37% |  |  |  | no |
| Lucian | Hands off the Talent | crit (default) | +0.08% |  |  |  | no |
| Lucian | Hands off the Talent | ap | +0.07% | -49.6 | -49.6 | +0.01 | no |
| Lulu | Hands off the Talent | main (default) | -0.01% |  |  |  | no |
| Malphite | Titan's Resolve | ap (default) | +0.02% |  |  |  | no |
| Malphite | Titan's Resolve | enchanter | +0.34% | 7.2 | 7.4 | +0.18 | no |
| Malphite | Titan's Resolve | tank | +0.13% | -51.9 | -51.7 | +0.25 | no |
| Maokai | Titan's Resolve | tank (default) | -0.01% |  |  |  | no |
| Maokai | Titan's Resolve | ap | +0.05% | -7.8 | -7.6 | +0.11 | no |
| Master Yi | Titan's Resolve | crit (default) | -0.13% |  |  |  | no |
| Master Yi | Titan's Resolve | lethality | -0.27% | -23.8 | -23.9 | -0.11 | no |
| Mel | Hands off the Talent | main (default) | -0.01% |  |  |  | no |
| Wukong | Titan's Resolve | crit (default) | -0.74% |  |  |  | no |
| Wukong | Titan's Resolve | lethality | -0.42% | -26.1 | -25.9 | +0.25 | no |
| Wukong | Titan's Resolve | fighter | -0.86% | -27.8 | -27.9 | -0.10 | no |
| Wukong | Titan's Resolve | tank | -0.01% | -15.2 | -15.2 | -0.02 | no |
| Mordekaiser | Titan's Resolve | tank (default) | -0.56% |  |  |  | no |
| Mordekaiser | Titan's Resolve | ap | -0.26% | -9.3 | -8.9 | +0.36 | no |
| Nasus | Titan's Resolve | tank (default) | -0.08% |  |  |  | no |
| Nasus | Titan's Resolve | ap | +0.12% | 14.4 | 14.3 | -0.10 | no |
| Nasus | Titan's Resolve | lethality | -0.44% | 9.6 | 9.6 | +0.01 | no |
| Nasus | Titan's Resolve | enchanter | +0.20% | 5.2 | 4.2 | -1.00 | no |
| Nasus | Titan's Resolve | fighter | -0.57% | 116.6 | 116.6 | +0.06 | no |
| Nautilus | Titan's Resolve | tank (default) | +0.09% |  |  |  | no |
| Nautilus | Titan's Resolve | enchanter | +0.31% | 9.9 | 10.0 | +0.07 | no |
| Nautilus | Titan's Resolve | ap | +0.03% | -11.1 | -11.1 | -0.08 | no |
| Neeko |  | main (default) | +0.92% |  |  |  | no |
| Neeko | Hands off the Talent | main (default) | +0.84% |  |  |  | no |
| Nidalee | Titan's Resolve | main (default) | -0.01% |  |  |  | no |
| Orianna | Hands off the Talent | ap (default) | +0.01% |  |  |  | no |
| Orianna | Hands off the Talent | enchanter | +0.01% | 28.1 | 28.1 | +0.01 | no |
| Ornn | Titan's Resolve | fighter (default) | -0.51% |  |  |  | no |
| Ornn | Titan's Resolve | tank | -0.06% | -3.1 | -3.1 | -0.02 | no |
| Poppy | Titan's Resolve | tank (default) | -0.16% |  |  |  | no |
| Poppy | Titan's Resolve | enchanter | +0.05% | 10.0 | 9.8 | -0.20 | no |
| Poppy | Titan's Resolve | fighter | -0.67% | 278.8 | 273.4 | -5.47 | no |
| Poppy | Titan's Resolve | lethality | -0.40% | 2.4 | 2.5 | +0.16 | no |
| Pyke | Titan's Resolve | main (default) | +0.48% |  |  |  | no |
| Qiyana | Titan's Resolve | lethality (default) | +0.15% |  |  |  | no |
| Qiyana | Titan's Resolve | ap | +0.14% | -49.4 | -49.4 | +0.00 | no |
| Qiyana | Titan's Resolve | crit | -0.90% | 10.4 | 9.3 | -1.16 | no |
| Quinn | Hands off the Talent | main (default) | +0.60% |  |  |  | no |
| Rakan | Titan's Resolve | tank (default) | -0.25% |  |  |  | no |
| Rakan | Titan's Resolve | ap | -0.12% | 18.8 | 18.9 | +0.05 | no |
| Rakan | Titan's Resolve | enchanter | +0.07% | 36.2 | 36.7 | +0.49 | no |
| Rammus | Titan's Resolve | tank (default) | +0.13% |  |  |  | no |
| Rammus | Titan's Resolve | enchanter | +0.21% | 18.9 | 19.0 | +0.03 | no |
| Rek'Sai | Titan's Resolve | tank (default) | -0.15% |  |  |  | no |
| Rek'Sai | Titan's Resolve | fighter | -0.14% | 186.0 | 187.1 | +1.09 | no |
| Rell | Titan's Resolve | main (default) | +0.13% |  |  |  | no |
| Renata Glasc | Hands off the Talent | enchanter (default) | +0.00% |  |  |  | no |
| Renata Glasc | Hands off the Talent | tank | +0.00% | -45.4 | -45.4 | -0.01 | no |
| Riven | Titan's Resolve | lethality (default) | -0.15% |  |  |  | no |
| Riven | Titan's Resolve | fighter | +1.55% | -5.2 | -3.6 | +1.60 | no |
| Rumble | Titan's Resolve | main (default) | +0.95% |  |  |  | no |
| Ryze |  |  | simulator run failed | | | | |
| Samira | Hands off the Talent | crit (default) | +0.65% |  |  |  | no |
| Samira | Hands off the Talent | lethality | +0.74% | -13.8 | -13.7 | +0.08 | no |
| Sejuani | Titan's Resolve | tank (default) | -0.03% |  |  |  | no |
| Sejuani | Titan's Resolve | enchanter | -0.02% | 9.4 | 9.3 | -0.12 | no |
| Senna | Hands off the Talent | enchanter (default) | -0.17% |  |  |  | no |
| Senna | Hands off the Talent | crit | +0.61% | -125.2 | -125.4 | -0.18 | no |
| Senna | Hands off the Talent | ap | +0.29% | -40.2 | -40.3 | -0.09 | no |
| Senna | Hands off the Talent | lethality | +0.83% | -38.3 | -38.4 | -0.06 | no |
| Sett | Titan's Resolve | tank (default) | -0.17% |  |  |  | no |
| Sett | Titan's Resolve | lethality | +0.33% | 184.7 | 181.4 | -3.35 | no |
| Shen | Titan's Resolve | tank (default) | +0.24% |  |  |  | no |
| Shen | Titan's Resolve | enchanter | +0.58% | 10.2 | 10.7 | +0.44 | no |
| Shyvana | Titan's Resolve | ap (default) | -0.59% |  |  |  | no |
| Shyvana | Titan's Resolve | tank | +0.09% | 5.1 | 5.5 | +0.40 | no |
| Shyvana | Titan's Resolve | fighter | -1.52% | 36.4 | 35.1 | -1.26 | no |
| Singed | Titan's Resolve | ap (default) | +0.15% |  |  |  | no |
| Singed | Titan's Resolve | tank | -0.04% | 9.4 | 9.0 | -0.38 | no |
| Singed | Titan's Resolve | enchanter | +0.17% | 33.4 | 33.6 | +0.21 | no |
| Sion | Titan's Resolve | tank (default) | -0.10% |  |  |  | no |
| Sion | Titan's Resolve | enchanter | +0.00% | 7.8 | 7.7 | -0.10 | no |
| Sion | Titan's Resolve | lethality | -0.88% | -16.4 | -16.2 | +0.16 | no |
| Sion | Titan's Resolve | crit | -0.51% | -21.7 | -21.7 | +0.03 | no |
| Sivir | Hands off the Talent | crit (default) | +1.15% |  |  |  | no |
| Sivir | Hands off the Talent | fighter | +0.97% | -57.1 | -57.2 | -0.10 | no |
| Skarner | Titan's Resolve | tank (default) | +0.11% |  |  |  | no |
| Skarner | Titan's Resolve | enchanter | +0.03% | 3.4 | 3.6 | +0.14 | no |
| Swain | Titan's Resolve | tank (default) | -0.16% |  |  |  | no |
| Swain | Titan's Resolve | ap | +0.17% | 95.2 | 96.3 | +1.10 | no |
| Sylas | Titan's Resolve | ap (default) | -0.23% |  |  |  | no |
| Sylas | Titan's Resolve | fighter | -0.32% | 755.3 | 817.4 | +62.11 | no |
| Sylas | Titan's Resolve | crit | -0.19% | 966.2 | 1053.5 | +87.28 | no |
| Tahm Kench | Titan's Resolve | tank (default) | -0.24% |  |  |  | no |
| Tahm Kench | Titan's Resolve | ap | +0.12% | -17.1 | -16.8 | +0.28 | no |
| Taric | Titan's Resolve | main (default) | +0.07% |  |  |  | no |
| Teemo | Hands off the Talent | ap (default) | +0.02% |  |  |  | no |
| Teemo | Hands off the Talent | onhit | +0.85% | -17.0 | -16.3 | +0.69 | no |
| Thresh | Hands off the Talent | tank (default) | -0.00% |  |  |  | no |
| Thresh | Hands off the Talent | enchanter | -0.00% | 58.1 | 58.1 | +0.07 | no |
| Thresh | Hands off the Talent | ap | -0.00% | -2.8 | -2.8 | +0.01 | no |
| Thresh | Hands off the Talent | crit | +0.53% | -7.4 | -7.4 | -0.02 | no |
| Thresh | Titan's Resolve | tank (default) | -0.01% |  |  |  | no |
| Thresh | Titan's Resolve | enchanter | +0.20% | 57.9 | 57.8 | -0.14 | no |
| Thresh | Titan's Resolve | ap | -0.11% | -3.2 | -3.2 | +0.05 | no |
| Thresh | Titan's Resolve | crit | -0.54% | -8.0 | -7.9 | +0.05 | no |
| Tryndamere | Titan's Resolve | crit (default) | -0.86% |  |  |  | no |
| Tryndamere | Titan's Resolve | lethality | -0.51% | -27.8 | -27.6 | +0.24 | no |
| Twisted Fate | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Twisted Fate | Hands off the Talent | crit | +0.11% | -11.4 | -11.2 | +0.10 | no |
| Twisted Fate | Hands off the Talent | onhit | +0.24% | -5.3 | -5.0 | +0.22 | no |
| Udyr | Titan's Resolve | ap (default) | -0.12% |  |  |  | no |
| Udyr | Titan's Resolve | fighter | -0.46% | 3.3 | 2.9 | -0.37 | no |
| Udyr | Titan's Resolve | crit | -0.03% | 14.1 | 14.2 | +0.11 | no |
| Udyr | Titan's Resolve | tank | -0.27% | 110.3 | 108.3 | -1.98 | no |
| Urgot | Hands off the Talent | fighter (default) | +0.73% |  |  |  | no |
| Urgot | Hands off the Talent | tank | -0.04% | -3.4 | -3.4 | -0.03 | no |
| Urgot | Titan's Resolve | fighter (default) | +0.13% |  |  |  | no |
| Urgot | Titan's Resolve | tank | +0.08% | -2.9 | -2.9 | +0.00 | no |
| Viego | Titan's Resolve | crit (default) | +1.50% |  |  |  | no |
| Viego | Titan's Resolve | lethality | +0.64% | -9.2 | -9.8 | -0.65 | no |
| Viego | Titan's Resolve | fighter | -0.63% | -27.9 | -29.3 | -1.40 | no |
| Vladimir | Titan's Resolve | ap (default) | -0.22% |  |  |  | no |
| Vladimir | Titan's Resolve | tank | -0.12% | 12.0 | 11.8 | -0.21 | no |
| Warwick | Titan's Resolve | onhit (default) | -0.60% |  |  |  | no |
| Warwick | Titan's Resolve | ap | +0.09% | -21.6 | -21.1 | +0.53 | no |
| Warwick | Titan's Resolve | fighter | -0.52% | 7.1 | 7.2 | +0.09 | no |
| Warwick | Titan's Resolve | tank | -0.04% | -9.9 | -9.6 | +0.35 | no |
| Xin Zhao | Titan's Resolve | onhit (default) | -0.78% |  |  |  | no |
| Xin Zhao | Titan's Resolve | ap | -0.65% | -23.0 | -22.9 | +0.10 | no |
| Xin Zhao | Titan's Resolve | fighter | -0.98% | 0.8 | 0.6 | -0.23 | no |
| Yasuo | Titan's Resolve | main (default) | +0.61% |  |  |  | no |
| Yorick | Titan's Resolve | tank (default) | +0.02% |  |  |  | no |
| Yorick | Titan's Resolve | fighter | +0.22% | 0.5 | 0.7 | +0.21 | no |
| Yunara | Hands off the Talent | crit (default) | +0.95% |  |  |  | no |
| Yunara | Hands off the Talent | ap | +0.52% | -58.3 | -58.4 | -0.17 | no |
| Zed | Titan's Resolve | lethality (default) | -0.83% |  |  |  | no |
| Zed | Titan's Resolve | crit | +0.78% | 9.9 | 11.6 | +1.74 | no |
| Ziggs |  | main (default) | +0.40% |  |  |  | no |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Akshan | Mortal Reminder | 1st past 90, 2nd past 220 | 1st past 90, 2nd past 220 | no |
| Akshan | Terminus | 1st past 30, 2nd past 100 | 1st past 30, 2nd past 100 | no |
| Akshan | Serylda's Grudge | 1st past 110, 2nd past 230 | 1st past 110, 2nd past 230 | no |
| Briar | Mortal Reminder | 1st past 160, 2nd past 90, 5th past 120 | 1st past 150, 2nd past 80, 5th past 120 | yes |
| Briar | Lord Dominik's Regards | 1st past 120, 2nd past 60 | 1st past 120, 2nd past 60 | no |
| Briar | Black Cleaver | 1st past 60, 4th past 110, 5th past 210 | 1st past 50, 4th past 100, 5th past 220 | yes |
| Briar | Serylda's Grudge | 1st past 80, 4th past 100 | 1st past 80, 4th past 100 | no |
| Darius | Mortal Reminder | 1st past 140, 2nd past 110, 3rd past 180 | 1st past 140, 2nd past 110, 3rd past 180 | no |
| Darius | Lord Dominik's Regards | 1st past 120, 2nd past 80, 3rd past 90 | 1st past 120, 2nd past 80, 3rd past 90 | no |
| Darius | Black Cleaver | 2nd past 100, 3rd past 170 | 2nd past 100, 3rd past 170 | no |
| Darius | Serylda's Grudge | 1st past 130, 2nd past 70, 3rd past 120 | 1st past 130, 2nd past 70, 3rd past 120 | no |
| Ekko | Void Staff | 2nd past 70, 3rd past 70 | 2nd past 70, 3rd past 70 | no |
| Ekko | Cryptbloom | 1st past 80, 2nd past 120, 3rd past 90 | 1st past 80, 2nd past 120, 3rd past 90 | no |
| Ekko | Bloodletter's Curse | 3rd past 160, 4th past 70 | 3rd past 160, 4th past 70 | no |
| Ivern | Void Staff | none | none | no |
| Ivern | Cryptbloom | 6th past 150 | 6th past 150 | no |
| KSante | Lord Dominik's Regards | none | none | no |
| Neeko | Void Staff | 1st past 110, 2nd past 70 | 1st past 110, 2nd past 70 | no |
| Neeko | Cryptbloom | 2nd past 70 | 2nd past 70 | no |
| Neeko | Terminus | none | none | no |
| Neeko | Bloodletter's Curse | 2nd past 150, 3rd past 210 | 2nd past 150, 3rd past 210 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Black Cleaver | 1st past 150, 2nd past 110, 3rd past 120, 5th past 180 | 1st past 150, 2nd past 110, 3rd past 120, 5th past 180 | no |
| Nocturne | Terminus | none | none | no |
| Nocturne | Serylda's Grudge | 1st past 80, 2nd past 70, 3rd past 80 | 1st past 80, 2nd past 70, 3rd past 80 | no |
| Rumble | Void Staff | 2nd past 60 | 2nd past 60 | no |
| Rumble | Cryptbloom | 2nd past 50 | 2nd past 50 | no |
| Rumble | Bloodletter's Curse | 2nd past 150, 3rd past 120 | 2nd past 150, 3rd past 130 | yes |
| Ryze | Void Staff | 2nd past 140, 3rd past 80 | 2nd past 140, 3rd past 80 | no |
| Ryze | Cryptbloom | 2nd past 170, 3rd past 60 | 2nd past 170, 3rd past 70 | yes |
| Ryze | Bloodletter's Curse | 3rd past 100, 6th past 100 | 3rd past 120, 6th past 100 | yes |
| Shaco | Mortal Reminder | 4th past 120 | 4th past 120 | no |
| Shaco | Lord Dominik's Regards | none | none | no |
| Shaco | Void Staff | 2nd past 180 | 2nd past 190 | yes |
| Shaco | Cryptbloom | 3rd past 160, 4th past 170 | 3rd past 160, 4th past 170 | no |
| Shaco | Serylda's Grudge | none | none | no |
| Shaco | Bloodletter's Curse | none | none | no |
| Vayne | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| Vayne | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Xayah | Mortal Reminder | none | none | no |
| Xayah | Terminus | 1st past 150, 2nd past 180 | 1st past 150, 2nd past 180 | no |
| Xayah | Serylda's Grudge | 1st past 70, 2nd past 120 | 1st past 70, 2nd past 120 | no |
| Yorick | Mortal Reminder | none | none | no |
| Yorick | Lord Dominik's Regards | none | none | no |
| Yorick | Black Cleaver | none | none | no |
| Yorick | Serylda's Grudge | none | none | no |
| Ziggs | Void Staff | 1st past 190, 3rd past 60 | 3rd past 60 | yes |
| Ziggs | Cryptbloom | none | none | no |
| Ziggs | Bloodletter's Curse | 3rd past 80 | 3rd past 80 | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Iceborn Gauntlet (changed) has engine data in web/src/data/augment-item-shift.json, web/src/data/augment-lean-in.json, web/src/data/breakpoints.json, web/src/data/card-slot-swaps.json, web/src/data/core-strictness.json, web/src/data/descriptions.json, web/src/data/fun-builds.json, web/src/data/item-buy-slot.json, web/src/data/item-groups.json, web/src/data/item-keywords.json, web/src/data/item-labels.json, web/src/data/item-limits.json, web/src/data/item-purpose.json, web/src/data/item-sim.json, web/src/data/masterwork-value.json, web/src/data/part-ranks.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- Item Ultra Hydra (changed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json, web/src/data/item-limits.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- PBE tracker change to champion Kennen is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Wukong is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Brass Blast is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Upgrade Sundered Sky is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Take'em Down Down Down is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
