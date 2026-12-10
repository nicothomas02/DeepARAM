# PBE build preview: 16.23 -> 16.24

Built 2026-12-10T18:21:03Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Only the PBE tab reads this (its "Next patch's builds" card); live tabs and apps don't.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[2].hits[0].scaling.const: 65.75 -> 73.75`
- Champion Briar (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 0.8 -> 0.6`
  - `abilities[2].heal_duration: 1.0 -> null`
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
- Champion Janna (changed)
  - `abilities[3].heal_duration: 3.0 -> null`
- Champion Kai'Sa (changed)
  - `abilities[0].hits[0].scaling.ap: 0.45 -> 0.3375`
  - `abilities[0].hits[0].scaling.const: 225.0 -> 213.75`
- Champion Kalista (changed)
  - `abilities[1].after_attacks: 1 -> 4`
  - `abilities[1].hits[1].scaling.ap: 0.5 -> 3.0`
  - `abilities[1].hits[1].scaling.bonus_ad: 0.5 -> 3.0`
  - `abilities[1].hits[1].scaling.const: 103.875 -> 623.25`
  - `abilities[1].per_stack_calc: AdditionalDamage -> null`
  - `abilities[1].per_stack_cashout: 1 -> null`
  - `kit.effects.attack_rate: 0.57 -> 0.45`
- Champion Karma (changed)
  - `abilities[2].ally: true -> null`
- Champion Leona (changed)
  - `stats.armor: 43.0 -> 38.0`
- Champion Master Yi (changed)
  - `abilities[1].heal_duration: 4.0 -> null`
- Champion Milio (changed)
  - `abilities[1].heal_duration: 6.0 -> null`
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
- Champion Sejuani (changed)
  - `passives[0].cooldown: 0.0 -> 12.0`
  - `passives[0].needs_stunned: true -> null`
  - `passives[0].per_target: false -> true`
  - `passives[0].trigger: hit -> attack`
- Champion Shaco (changed)
  - `abilities[1].hits[0].scaling.ap: 0.108 -> 0.09`
- Champion Soraka (changed)
  - `abilities[0].heal_duration: 2.5 -> null`
- Champion Talon (changed)
  - `passives[0].cooldown: 0.0 -> 6.0`
  - `passives[0].per_target: false -> true`
- Champion Urgot (changed)
  - `passives[0].hits[0].scaling.bonus_ad: 1.0 -> 1.5`
  - `passives[0].hits[0].scaling.const: 131.0 -> 196.5`
  - `passives[0].hits[1].scaling.const: 0.06 -> 0.09`
  - `passives[0].legs: 6 -> null`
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
| Akshan | +0.10% DPS | no | berserkers, botrk, collector, essence_reaver, infinity_edge, lord_dominiks | berserkers, botrk, collector, essence_reaver, infinity_edge, lord_dominiks |
| Ashe | +0.00% DPS | no | berserkers, botrk, collector, hexoptics, infinity_edge, lord_dominiks | berserkers, botrk, collector, hexoptics, infinity_edge, lord_dominiks |
| Briar | -1.13% DPS | yes | swiftness, botrk, endless_hunger, hubris, seryldas, umbral_glaive | sorcerers, axiom_arc, botrk, hubris, seryldas, umbral_glaive |
| Darius | -0.43% DPS | no | berserkers, botrk, collector, eclipse, profane_hydra, seryldas | berserkers, botrk, collector, eclipse, profane_hydra, seryldas |
| Ekko | -1.27% DPS | no | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff |
| Ivern | +0.69% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Janna | +0.01% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |
| Jhin | -4.35% DPS | no | berserkers, collector, hubris, infinity_edge, lord_dominiks, yuntal | berserkers, collector, essence_reaver, hubris, infinity_edge, lord_dominiks |
| Kai'Sa | -0.26% DPS | no | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal | berserkers, botrk, lord_dominiks, phantom_dancer, rageblade, yuntal |
| Kalista | -8.93% DPS | yes | berserkers, collector, infinity_edge, kraken, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Karma | +0.02% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |
| Kindred | +0.00% DPS | no | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Leona | +0.10% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, shadowflame, stormsurge, void_staff |
| Master Yi | +0.03% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Milio | -0.02% DPS | no | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff |
| Neeko | -0.02% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff |
| Nocturne | +0.58% DPS | no | berserkers, axiom_arc, botrk, collector, kraken, seryldas | berserkers, axiom_arc, botrk, collector, kraken, seryldas |
| Rumble | -0.01% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Ryze | +2.36% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Sejuani | -8.91% DPS | yes | sorcerers, blackfire, liandrys, shadowflame, stormsurge, void_staff | sorcerers, blackfire, cryptbloom, liandrys, shadowflame, stormsurge |
| Shaco | -0.16% DPS | no | sorcerers, blackfire, eclipse, liandrys, lord_dominiks, manamune | sorcerers, blackfire, eclipse, liandrys, lord_dominiks, manamune |
| Smolder | -5.34% DPS | no | berserkers, essence_reaver, hubris, infinity_edge, lord_dominiks, umbral_glaive | berserkers, essence_reaver, hubris, infinity_edge, lord_dominiks, umbral_glaive |
| Soraka | +0.01% DPS | no | sorcerers, archangels, blackfire, liandrys, shadowflame, void_staff | sorcerers, archangels, blackfire, liandrys, shadowflame, void_staff |
| Talon | -0.59% DPS | no | berserkers, axiom_arc, hubris, lord_dominiks, manamune, profane_hydra | berserkers, axiom_arc, hubris, lord_dominiks, manamune, profane_hydra |
| Urgot | +4.82% DPS | no | berserkers, botrk, collector, hubris, kraken, seryldas | berserkers, botrk, collector, kraken, profane_hydra, seryldas |
| Vayne | -0.08% DPS | no | berserkers, botrk, lord_dominiks, rageblade, stormrazor, yuntal | berserkers, botrk, lord_dominiks, rageblade, stormrazor, yuntal |
| Xayah | -1.07% DPS | no | berserkers, essence_reaver, infinity_edge, lord_dominiks, umbral_glaive, yuntal | berserkers, essence_reaver, infinity_edge, lord_dominiks, umbral_glaive, yuntal |
| Ziggs | +0.64% DPS | yes | sorcerers, archangels, blackfire, liandrys, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |

## The site's builds on PBE numbers (the PBE tab's "Next patch's builds")

Each champion page build tab (boots, core, the two after it), six items, 5-enemy fights at level 17, role score over seeds 7, 8, 9, 10; a change counts past 1% and twice its seed noise.

| Champion | Augment | Build | Change on PBE | Vs default live | Vs default PBE | Shift | Counts |
|---|---|---|---|---|---|---|---|
| Aatrox | Titan's Resolve | lethality (default) | -1.57% |  |  |  | yes |
| Aatrox | Titan's Resolve | fighter | +0.53% | -2.9 | -0.8 | +2.10 | yes |
| Aatrox | Titan's Resolve | tank | +0.51% | 23.9 | 26.0 | +2.09 | yes |
| Aatrox | Titan's Resolve | crit | -0.87% | 11.6 | 12.3 | +0.76 | no |
| Akshan | Big Shot | crit (default) | -6.54% |  |  |  | yes |
| Akshan | Big Shot | ap | -5.38% | -38.6 | -37.9 | +0.77 | yes |
| Akshan | Hands off the Talent | crit (default) | +1.99% |  |  |  | yes |
| Akshan | Hands off the Talent | ap | +0.91% | -38.5 | -39.1 | -0.64 | no |
| Aphelios | Big Shot | main (default) | -9.64% |  |  |  | yes |
| Ashe | Big Shot | ap (default) | -1.76% |  |  |  | yes |
| Ashe | Big Shot | crit | -7.04% | 352.4 | 328.1 | -24.31 | yes |
| Ashe | Big Shot | fighter | -8.64% | 55.7 | 44.8 | -10.91 | yes |
| Ashe | Hands off the Talent | ap (default) | +1.03% |  |  |  | yes |
| Ashe | Hands off the Talent | crit | +0.93% | 273.7 | 273.3 | -0.35 | no |
| Ashe | Hands off the Talent | fighter | +0.92% | 42.7 | 42.6 | -0.18 | no |
| Briar | Big Shot | lethality (default) | -10.43% |  |  |  | yes |
| Briar | Big Shot | crit | -9.98% | 3.1 | 3.5 | +0.49 | yes |
| Briar | Big Shot | fighter | -8.95% | -21.2 | -20.0 | +1.27 | yes |
| Briar | Big Shot | tank | +0.81% | 8.8 | 9.5 | +0.69 | no |
| Briar | Titan's Resolve | lethality (default) | -3.23% |  |  |  | no |
| Briar | Titan's Resolve | crit | -2.90% | 9.6 | 10.0 | +0.35 | yes |
| Briar | Titan's Resolve | fighter | -2.52% | -20.2 | -19.7 | +0.58 | yes |
| Briar | Titan's Resolve | tank | -0.02% | 12.6 | 12.2 | -0.33 | no |
| Caitlyn | Big Shot | main (default) | -6.65% |  |  |  | yes |
| Corki | Big Shot | crit (default) | -8.98% |  |  |  | yes |
| Corki | Big Shot | lethality | -6.42% | -35.1 | -33.2 | +1.84 | yes |
| Corki | Big Shot | fighter | -9.83% | -21.8 | -22.6 | -0.75 | yes |
| Darius | Titan's Resolve | tank (default) | +0.43% |  |  |  | no |
| Darius | Titan's Resolve | lethality | -1.07% | -6.5 | -6.9 | -0.42 | yes |
| Darius | Titan's Resolve | fighter | -1.56% | -8.0 | -9.0 | -1.00 | yes |
| Darius | Titan's Resolve | crit | -0.83% | -24.2 | -24.4 | -0.23 | no |
| Draven | Big Shot | main (default) | -9.32% |  |  |  | yes |
| Ezreal | Big Shot | ap (default) | +0.06% |  |  |  | no |
| Ezreal | Big Shot | fighter | -6.11% | 40.5 | 31.8 | -8.68 | yes |
| Ezreal | Big Shot | crit | -6.29% | 34.1 | 25.6 | -8.52 | yes |
| Ezreal | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Ezreal | Hands off the Talent | fighter | +1.16% | 21.3 | 22.7 | +1.41 | no |
| Ezreal | Hands off the Talent | crit | +1.48% | 9.7 | 11.4 | +1.63 | yes |
| Fiora | Titan's Resolve | fighter (default) | -1.58% |  |  |  | yes |
| Fiora | Titan's Resolve | ap | -2.33% | -16.4 | -17.0 | -0.65 | yes |
| Fiora | Titan's Resolve | tank | -0.03% | -18.3 | -18.1 | +0.18 | no |
| Fizz | Titan's Resolve | ap (default) | +0.02% |  |  |  | no |
| Fizz | Titan's Resolve | tank | -0.43% | 1.1 | -0.1 | -1.13 | yes |
| Gangplank | Big Shot | crit (default) | -6.09% |  |  |  | yes |
| Gangplank | Big Shot | ap | -0.06% | -52.4 | -49.4 | +3.08 | yes |
| Garen | Big Shot | crit (default) | -4.10% |  |  |  | yes |
| Garen | Big Shot | lethality | -5.63% | -16.7 | -18.0 | -1.32 | yes |
| Garen | Big Shot | onhit | -4.27% | -29.0 | -29.1 | -0.11 | yes |
| Garen | Big Shot | fighter | -7.20% | -0.7 | -3.9 | -3.23 | yes |
| Garen | Big Shot | tank | +0.01% | -14.3 | -14.2 | +0.16 | no |
| Graves | Big Shot | crit (default) | -7.10% |  |  |  | yes |
| Graves | Big Shot | fighter | -7.73% | -42.5 | -42.8 | -0.37 | yes |
| Graves | Big Shot | ap | -1.02% | -63.8 | -61.4 | +2.38 | yes |
| Graves | Hands off the Talent | crit (default) | +1.46% |  |  |  | yes |
| Graves | Hands off the Talent | fighter | +1.47% | -39.6 | -39.6 | +0.02 | yes |
| Graves | Hands off the Talent | ap | +0.02% | -55.1 | -55.7 | -0.63 | no |
| Jax | Titan's Resolve | onhit (default) | -1.20% |  |  |  | yes |
| Jax | Titan's Resolve | ap | -0.22% | -33.5 | -32.8 | +0.67 | no |
| Jax | Titan's Resolve | fighter | +0.43% | -1.2 | 0.5 | +1.65 | yes |
| Jax | Titan's Resolve | tank | -0.04% | -2.3 | -2.1 | +0.21 | no |
| Jayce | Big Shot | lethality (default) | -9.72% |  |  |  | yes |
| Jayce | Big Shot | crit | -6.57% | -14.5 | -11.5 | +3.00 | yes |
| Jhin | Big Shot | crit (default) | -6.29% |  |  |  | yes |
| Jhin | Big Shot | lethality | -5.22% | -33.1 | -32.3 | +0.82 | yes |
| Jhin | Hands off the Talent | crit (default) | +1.13% |  |  |  | yes |
| Jhin | Hands off the Talent | lethality | +0.70% | -25.9 | -26.2 | -0.30 | no |
| Jinx | Big Shot | main (default) | -6.71% |  |  |  | yes |
| K'Sante | Titan's Resolve | tank (default) | +1.08% |  |  |  | yes |
| K'Sante | Titan's Resolve | enchanter | -0.12% | 17.7 | 17.6 | -0.11 | no |
| Kai'Sa | Hands off the Talent | ap (default) | -1.02% |  |  |  | no |
| Kai'Sa | Hands off the Talent | onhit | +0.47% | 76.0 | 78.6 | +2.67 | yes |
| Kalista |  | onhit (default) | -14.30% |  |  |  | yes |
| Kalista |  | lethality | -20.69% | -48.5 | -52.3 | -3.84 | yes |
| Kalista | Hands off the Talent | onhit (default) | -14.24% |  |  |  | yes |
| Kalista | Hands off the Talent | lethality | -18.92% | -46.8 | -49.7 | -2.90 | yes |
| Karma |  | ap (default) | -0.01% |  |  |  | no |
| Karma |  | enchanter | -7.01% | 26.9 | 16.0 | -10.90 | yes |
| Karma | Titan's Resolve | ap (default) | -0.18% |  |  |  | no |
| Karma | Titan's Resolve | enchanter | -7.14% | 27.1 | 15.8 | -11.29 | yes |
| Katarina | Titan's Resolve | onhit (default) | +0.74% |  |  |  | no |
| Katarina | Titan's Resolve | lethality | -0.26% | -15.3 | -16.1 | -0.79 | no |
| Katarina | Titan's Resolve | ap | -1.77% | -14.0 | -16.1 | -2.08 | yes |
| Kha'Zix | Titan's Resolve | lethality (default) | +0.68% |  |  |  | no |
| Kha'Zix | Titan's Resolve | crit | -1.13% | -0.4 | -2.2 | -1.78 | yes |
| Kindred | Big Shot | crit (default) | -6.34% |  |  |  | yes |
| Kindred | Big Shot | lethality | -6.72% | -31.3 | -31.5 | -0.25 | yes |
| Kindred | Hands off the Talent | crit (default) | +1.85% |  |  |  | yes |
| Kindred | Hands off the Talent | lethality | +1.33% | -33.8 | -34.1 | -0.34 | yes |
| Lucian | Big Shot | crit (default) | -5.84% |  |  |  | yes |
| Lucian | Big Shot | ap | +0.01% | -55.0 | -52.3 | +2.78 | yes |
| Master Yi | Big Shot | crit (default) | -6.68% |  |  |  | yes |
| Master Yi | Big Shot | lethality | -8.27% | -23.4 | -24.7 | -1.30 | yes |
| Miss Fortune | Big Shot | ap (default) | +0.02% |  |  |  | no |
| Miss Fortune | Big Shot | crit | -7.21% | 32.6 | 22.9 | -9.61 | yes |
| Miss Fortune | Big Shot | lethality | -4.69% | -15.8 | -19.8 | -3.97 | yes |
| Miss Fortune | Hands off the Talent | ap (default) | +0.03% |  |  |  | no |
| Miss Fortune | Hands off the Talent | crit | +0.91% | 11.8 | 12.8 | +1.01 | yes |
| Miss Fortune | Hands off the Talent | lethality | +0.87% | -21.6 | -20.9 | +0.68 | no |
| Naafiri | Titan's Resolve | lethality (default) | -2.06% |  |  |  | yes |
| Naafiri | Titan's Resolve | crit | -0.21% | 0.2 | 2.1 | +1.90 | no |
| Nilah | Big Shot | crit (default) | -8.12% |  |  |  | yes |
| Nilah | Big Shot | lethality | -7.88% | -30.4 | -30.2 | +0.19 | yes |
| Nilah | Titan's Resolve | crit (default) | -2.36% |  |  |  | yes |
| Nilah | Titan's Resolve | lethality | -0.58% | -22.6 | -21.2 | +1.42 | yes |
| Nocturne |  | lethality (default) | +2.10% |  |  |  | yes |
| Nocturne |  | crit | +3.15% | 17.3 | 18.5 | +1.17 | yes |
| Nocturne | Big Shot | lethality (default) | -4.12% |  |  |  | yes |
| Nocturne | Big Shot | crit | -2.94% | 26.1 | 27.7 | +1.58 | yes |
| Nocturne | Titan's Resolve | lethality (default) | +0.76% |  |  |  | no |
| Nocturne | Titan's Resolve | crit | +1.45% | 16.3 | 17.1 | +0.80 | yes |
| Olaf | Titan's Resolve | fighter (default) | -1.12% |  |  |  | yes |
| Olaf | Titan's Resolve | lethality | -0.31% | 6.5 | 7.3 | +0.83 | no |
| Olaf | Titan's Resolve | crit | -1.24% | 19.0 | 18.7 | -0.24 | no |
| Quinn | Big Shot | main (default) | -7.21% |  |  |  | yes |
| Quinn | Hands off the Talent | main (default) | +3.04% |  |  |  | yes |
| Rengar | Big Shot | crit (default) | -6.02% |  |  |  | yes |
| Rengar | Big Shot | tank | +0.07% | -14.1 | -15.5 | -1.45 | yes |
| Rengar | Big Shot | ap | +0.02% | -60.5 | -57.9 | +2.55 | yes |
| Rengar | Titan's Resolve | crit (default) | -1.19% |  |  |  | yes |
| Rengar | Titan's Resolve | tank | -0.10% | -3.1 | -2.3 | +0.80 | no |
| Rengar | Titan's Resolve | ap | -0.14% | -57.1 | -56.6 | +0.46 | no |
| Rumble |  | main (default) | +1.97% |  |  |  | yes |
| Samira | Big Shot | crit (default) | -6.87% |  |  |  | yes |
| Samira | Big Shot | lethality | -6.14% | -16.8 | -16.2 | +0.65 | yes |
| Sejuani |  | tank (default) | +0.88% |  |  |  | no |
| Sejuani |  | enchanter | +11.40% | 6.5 | 9.4 | +2.92 | yes |
| Sejuani | Titan's Resolve | tank (default) | +1.11% |  |  |  | yes |
| Sejuani | Titan's Resolve | enchanter | +10.61% | 6.1 | 9.1 | +2.97 | yes |
| Senna | Big Shot | enchanter (default) | +0.65% |  |  |  | no |
| Senna | Big Shot | crit | -6.21% | -163.9 | -119.8 | +44.04 | yes |
| Senna | Big Shot | ap | -1.42% | -38.0 | -37.2 | +0.80 | yes |
| Senna | Big Shot | lethality | -6.94% | -41.2 | -39.3 | +1.93 | yes |
| Senna | Hands off the Talent | enchanter (default) | -0.14% |  |  |  | no |
| Senna | Hands off the Talent | crit | +1.00% | -86.2 | -51.7 | +34.54 | no |
| Senna | Hands off the Talent | ap | +0.12% | -36.9 | -36.9 | -0.09 | no |
| Senna | Hands off the Talent | lethality | +1.42% | -36.1 | -36.6 | -0.56 | yes |
| Shaco |  | crit (default) | -0.03% |  |  |  | no |
| Shaco |  | ap | -1.98% | -2.4 | -4.3 | -1.92 | yes |
| Shaco |  | lethality | +0.04% | -15.7 | -15.6 | +0.06 | no |
| Shaco | Big Shot | crit (default) | -6.93% |  |  |  | yes |
| Shaco | Big Shot | ap | -2.99% | -8.2 | -4.3 | +3.92 | yes |
| Shaco | Big Shot | lethality | -7.18% | -20.5 | -20.7 | -0.18 | yes |
| Shaco | Titan's Resolve | crit (default) | -0.13% |  |  |  | no |
| Shaco | Titan's Resolve | ap | -1.93% | -11.5 | -13.1 | -1.58 | yes |
| Shaco | Titan's Resolve | lethality | -1.02% | -17.3 | -18.0 | -0.73 | yes |
| Sivir | Big Shot | crit (default) | -7.92% |  |  |  | yes |
| Sivir | Big Shot | fighter | -11.28% | -57.3 | -58.9 | -1.58 | yes |
| Sivir | Hands off the Talent | crit (default) | +1.60% |  |  |  | yes |
| Sivir | Hands off the Talent | fighter | +2.65% | -57.6 | -57.1 | +0.44 | yes |
| Smolder | Big Shot | crit (default) | -8.21% |  |  |  | yes |
| Smolder | Big Shot | lethality | -7.55% | -1.9 | -1.2 | +0.72 | yes |
| Smolder | Big Shot | fighter | -11.10% | 14.9 | 11.3 | -3.60 | yes |
| Smolder | Hands off the Talent | crit (default) | +0.29% |  |  |  | no |
| Smolder | Hands off the Talent | lethality | +0.56% | -0.9 | -0.7 | +0.26 | no |
| Smolder | Hands off the Talent | fighter | +1.57% | 10.7 | 12.2 | +1.42 | yes |
| Tristana | Big Shot | crit (default) | -6.47% |  |  |  | yes |
| Tristana | Big Shot | lethality | -7.28% | -40.1 | -40.6 | -0.50 | yes |
| Tristana | Hands off the Talent | crit (default) | -0.02% |  |  |  | no |
| Tristana | Hands off the Talent | lethality | +1.21% | -41.9 | -41.2 | +0.70 | yes |
| Trundle | Titan's Resolve | ap (default) | -0.02% |  |  |  | no |
| Trundle | Titan's Resolve | fighter | +0.33% | 160.1 | 161.0 | +0.91 | no |
| Trundle | Titan's Resolve | tank | -0.00% | -27.3 | -27.3 | -0.00 | no |
| Trundle | Titan's Resolve | lethality | +0.01% | 22.0 | 22.0 | +0.03 | no |
| Trundle | Titan's Resolve | crit | -1.32% | 144.4 | 141.2 | -3.19 | yes |
| Trundle | Titan's Resolve | enchanter | -0.01% | -9.8 | -9.8 | -0.02 | no |
| Tryndamere | Big Shot | crit (default) | -6.83% |  |  |  | yes |
| Tryndamere | Big Shot | lethality | -7.32% | -2.6 | -3.1 | -0.48 | yes |
| Tryndamere | Titan's Resolve | crit (default) | -0.55% |  |  |  | no |
| Tryndamere | Titan's Resolve | lethality | -1.12% | -20.0 | -20.4 | -0.47 | yes |
| Twitch | Big Shot | crit (default) | -5.77% |  |  |  | yes |
| Twitch | Big Shot | lethality | -7.24% | -71.9 | -72.4 | -0.43 | yes |
| Twitch | Big Shot | ap | -0.01% | -68.3 | -66.3 | +1.94 | yes |
| Twitch | Hands off the Talent | crit (default) | +1.34% |  |  |  | no |
| Twitch | Hands off the Talent | lethality | +2.91% | -67.3 | -66.8 | +0.52 | yes |
| Twitch | Hands off the Talent | ap | +0.24% | -56.5 | -56.9 | -0.45 | no |
| Udyr | Titan's Resolve | ap (default) | +0.02% |  |  |  | no |
| Udyr | Titan's Resolve | fighter | -0.15% | 2.0 | 1.8 | -0.22 | no |
| Udyr | Titan's Resolve | crit | -1.52% | 11.6 | 9.9 | -1.71 | yes |
| Udyr | Titan's Resolve | tank | -0.45% | 112.8 | 110.8 | -2.04 | yes |
| Urgot |  | fighter (default) | +4.81% |  |  |  | yes |
| Urgot |  | tank | -0.22% | -4.2 | -3.9 | +0.32 | no |
| Urgot | Hands off the Talent | fighter (default) | +5.81% |  |  |  | yes |
| Urgot | Hands off the Talent | tank | -0.30% | -4.1 | -4.2 | -0.02 | no |
| Urgot | Titan's Resolve | fighter (default) | +4.33% |  |  |  | yes |
| Urgot | Titan's Resolve | tank | -0.38% | -3.5 | -3.4 | +0.15 | no |
| Varus | Big Shot | crit (default) | -5.52% |  |  |  | yes |
| Varus | Big Shot | onhit | -2.80% | -20.8 | -18.5 | +2.29 | yes |
| Varus | Big Shot | lethality | -5.76% | -33.0 | -33.1 | -0.17 | yes |
| Varus | Big Shot | ap | -0.27% | -47.1 | -44.2 | +2.94 | yes |
| Varus | Hands off the Talent | crit (default) | -0.41% |  |  |  | no |
| Varus | Hands off the Talent | onhit | +1.47% | -8.1 | -6.4 | +1.74 | yes |
| Varus | Hands off the Talent | lethality | +0.82% | -45.4 | -44.7 | +0.68 | no |
| Varus | Hands off the Talent | ap | +0.17% | -48.5 | -48.2 | +0.31 | no |
| Vayne |  | onhit (default) | +1.04% |  |  |  | no |
| Vayne |  | crit | +0.68% | 0.9 | 0.6 | -0.33 | no |
| Vayne |  | lethality | +1.82% | -46.4 | -45.9 | +0.42 | yes |
| Vayne |  | ap | +1.14% | -1.3 | -1.2 | +0.07 | no |
| Vayne | Big Shot | onhit (default) | -1.38% |  |  |  | yes |
| Vayne | Big Shot | crit | -6.01% | 58.4 | 51.0 | -7.42 | yes |
| Vayne | Big Shot | lethality | -4.76% | -23.8 | -26.4 | -2.60 | yes |
| Vayne | Big Shot | ap | -1.41% | 13.8 | 13.8 | -0.00 | no |
| Vayne | Hands off the Talent | onhit (default) | -0.06% |  |  |  | no |
| Vayne | Hands off the Talent | crit | -0.64% | 3.7 | 3.1 | -0.62 | no |
| Vayne | Hands off the Talent | lethality | +2.54% | -44.3 | -42.9 | +1.45 | yes |
| Vayne | Hands off the Talent | ap | +2.00% | 1.8 | 3.9 | +2.10 | yes |
| Vi | Big Shot | crit (default) | -8.78% |  |  |  | yes |
| Vi | Big Shot | lethality | -8.11% | -25.6 | -25.0 | +0.58 | yes |
| Vi | Big Shot | ap | -6.55% | -37.6 | -36.0 | +1.55 | yes |
| Vi | Big Shot | onhit | -4.42% | -36.6 | -33.5 | +3.07 | yes |
| Vi | Big Shot | tank | -0.03% | -4.3 | -7.0 | -2.62 | yes |
| Vi | Titan's Resolve | crit (default) | -1.47% |  |  |  | yes |
| Vi | Titan's Resolve | lethality | -1.18% | -30.9 | -30.6 | +0.24 | yes |
| Vi | Titan's Resolve | ap | -0.65% | -37.2 | -36.7 | +0.54 | no |
| Vi | Titan's Resolve | onhit | -0.47% | -22.3 | -21.5 | +0.82 | no |
| Vi | Titan's Resolve | tank | -0.01% | -5.5 | -5.0 | +0.52 | no |
| Viego | Big Shot | crit (default) | -7.50% |  |  |  | yes |
| Viego | Big Shot | lethality | -6.93% | -3.8 | -3.2 | +0.62 | yes |
| Viego | Big Shot | fighter | -6.76% | -20.3 | -19.6 | +0.68 | yes |
| Xayah |  | crit (default) | -1.47% |  |  |  | yes |
| Xayah |  | lethality | -1.28% | -33.3 | -33.2 | +0.12 | yes |
| Xayah |  | fighter | -2.49% | -54.5 | -55.0 | -0.48 | yes |
| Xayah | Big Shot | crit (default) | -8.94% |  |  |  | yes |
| Xayah | Big Shot | lethality | -6.59% | -34.4 | -32.7 | +1.75 | yes |
| Xayah | Big Shot | fighter | -9.80% | -55.5 | -55.9 | -0.42 | yes |
| Yunara | Big Shot | crit (default) | -7.21% |  |  |  | yes |
| Yunara | Big Shot | onhit-124011 | -5.77% | -45.5 | -44.6 | +0.86 | yes |
| Yunara | Big Shot | ap | -0.59% | -61.8 | -59.1 | +2.74 | yes |
| Yunara | Hands off the Talent | crit (default) | +1.07% |  |  |  | yes |
| Yunara | Hands off the Talent | onhit-124011 | +0.58% | -43.0 | -43.3 | -0.27 | no |
| Yunara | Hands off the Talent | ap | +0.27% | -60.3 | -60.6 | -0.32 | no |
| Zeri | Big Shot | crit (default) | -10.01% |  |  |  | yes |
| Zeri | Big Shot | fighter | -6.75% | -66.0 | -64.8 | +1.24 | yes |
| Zeri | Big Shot | ap | -0.06% | -64.3 | -60.3 | +3.95 | yes |
| Zeri | Hands off the Talent | crit (default) | -0.32% |  |  |  | no |
| Zeri | Hands off the Talent | fighter | +2.51% | -57.2 | -56.0 | +1.21 | yes |
| Zeri | Hands off the Talent | ap | +0.01% | -55.5 | -55.3 | +0.14 | no |
| Ahri | Hands off the Talent | main (default) | +0.08% |  |  |  | no |
| Akali | Titan's Resolve | ap (default) | -0.54% |  |  |  | no |
| Akali | Titan's Resolve | tank | -0.13% | 4.9 | 4.3 | -0.66 | no |
| Akshan |  | crit (default) | +0.10% |  |  |  | no |
| Akshan |  | ap | +0.05% | -40.2 | -40.2 | -0.02 | no |
| Alistar | Titan's Resolve | tank (default) | -0.21% |  |  |  | no |
| Alistar | Titan's Resolve | ap | -0.01% | -16.6 | -16.4 | +0.23 | no |
| Alistar | Titan's Resolve | enchanter | +0.36% | 33.2 | 33.0 | -0.16 | no |
| Ambessa | Titan's Resolve | main (default) | +1.86% |  |  |  | no |
| Amumu | Titan's Resolve | tank (default) | -0.04% |  |  |  | no |
| Amumu | Titan's Resolve | ap | +0.04% | -8.6 | -8.5 | +0.04 | no |
| Amumu | Titan's Resolve | enchanter | +0.69% | 23.8 | 23.9 | +0.12 | no |
| Amumu | Titan's Resolve | fighter | -0.46% | 4.8 | 4.9 | +0.10 | no |
| Aphelios | Hands off the Talent | main (default) | +0.91% |  |  |  | no |
| Aurora | Hands off the Talent | main (default) | +0.02% |  |  |  | no |
| Azir | Hands off the Talent | main (default) | -0.00% |  |  |  | no |
| Bard | Hands off the Talent | ap (default) | -0.00% |  |  |  | no |
| Bard | Hands off the Talent | onhit | +0.00% | -16.2 | -16.2 | +0.02 | no |
| Bard | Hands off the Talent | enchanter | -0.01% | 25.9 | 25.9 | -0.00 | no |
| Bard | Titan's Resolve | ap (default) | -0.00% |  |  |  | no |
| Bard | Titan's Resolve | onhit | +0.12% | -16.8 | -16.8 | -0.05 | no |
| Bard | Titan's Resolve | enchanter | +0.27% | 26.3 | 26.3 | +0.01 | no |
| Bel'Veth | Titan's Resolve | onhit (default) | -1.45% |  |  |  | no |
| Bel'Veth | Titan's Resolve | crit | -0.74% | 18.2 | 19.1 | +0.90 | no |
| Bel'Veth | Titan's Resolve | ap | -0.02% | -48.7 | -47.9 | +0.80 | no |
| Blitzcrank | Titan's Resolve | ap (default) | +0.03% |  |  |  | no |
| Blitzcrank | Titan's Resolve | tank | -0.00% | -51.7 | -51.8 | -0.05 | no |
| Blitzcrank | Titan's Resolve | enchanter | +0.52% | 0.7 | 1.1 | +0.34 | no |
| Blitzcrank | Titan's Resolve | crit | -0.07% | -0.8 | -0.7 | +0.15 | no |
| Braum | Titan's Resolve | tank (default) | +0.01% |  |  |  | no |
| Braum | Titan's Resolve | enchanter | +0.04% | 36.8 | 36.9 | +0.03 | no |
| Briar |  | lethality (default) | -1.42% |  |  |  | no |
| Briar |  | crit | -0.54% | 8.1 | 9.1 | +0.96 | no |
| Briar |  | fighter | -2.28% | -19.6 | -20.4 | -0.76 | no |
| Briar |  | tank | +0.07% | 11.2 | 10.2 | -0.96 | no |
| Caitlyn | Hands off the Talent | main (default) | +0.91% |  |  |  | no |
| Camille | Titan's Resolve | fighter (default) | -0.16% |  |  |  | no |
| Camille | Titan's Resolve | tank | -0.01% | -18.9 | -18.9 | -0.06 | no |
| Cassiopeia | Titan's Resolve | main (default) | -0.45% |  |  |  | no |
| Cho'Gath | Titan's Resolve | tank (default) | -0.20% |  |  |  | no |
| Cho'Gath | Titan's Resolve | enchanter | -0.02% | 8.5 | 7.8 | -0.69 | no |
| Cho'Gath | Titan's Resolve | ap | -0.04% | -9.1 | -9.0 | +0.06 | no |
| Corki | Hands off the Talent | crit (default) | +2.09% |  |  |  | no |
| Corki | Hands off the Talent | lethality | +0.57% | -30.4 | -31.4 | -1.04 | no |
| Corki | Hands off the Talent | fighter | +0.79% | -19.9 | -20.9 | -0.97 | no |
| Darius |  | tank (default) | +0.11% |  |  |  | no |
| Darius |  | lethality | -0.64% | -6.7 | -6.9 | -0.23 | no |
| Darius |  | fighter | +0.77% | -10.8 | -9.8 | +0.96 | no |
| Darius |  | crit | -0.75% | -24.2 | -24.3 | -0.08 | no |
| Diana | Titan's Resolve | ap (default) | +0.00% |  |  |  | no |
| Diana | Titan's Resolve | tank | +0.08% | -15.8 | -15.6 | +0.17 | no |
| Diana | Titan's Resolve | fighter | -0.47% | -13.9 | -14.3 | -0.40 | no |
| Dr. Mundo | Titan's Resolve | tank (default) | -0.36% |  |  |  | no |
| Dr. Mundo | Titan's Resolve | enchanter | -0.29% | 5.1 | 4.6 | -0.51 | no |
| Draven | Hands off the Talent | main (default) | +0.80% |  |  |  | no |
| Ekko |  | main (default) | -0.39% |  |  |  | no |
| Ekko | Titan's Resolve | main (default) | -0.94% |  |  |  | no |
| Elise | Titan's Resolve | main (default) | -0.49% |  |  |  | no |
| Fiddlesticks | Titan's Resolve | main (default) | +0.30% |  |  |  | no |
| Galio | Titan's Resolve | tank (default) | -0.03% |  |  |  | no |
| Galio | Titan's Resolve | enchanter | +0.50% | 5.1 | 5.4 | +0.23 | no |
| Galio | Titan's Resolve | fighter | -0.30% | 2.5 | 2.6 | +0.06 | no |
| Galio | Titan's Resolve | ap | -0.06% | -11.1 | -11.0 | +0.07 | no |
| Garen | Titan's Resolve | crit (default) | -0.26% |  |  |  | no |
| Garen | Titan's Resolve | lethality | -0.72% | -18.4 | -18.8 | -0.37 | no |
| Garen | Titan's Resolve | onhit | +0.14% | -24.7 | -24.4 | +0.30 | no |
| Garen | Titan's Resolve | fighter | -0.35% | -3.1 | -3.2 | -0.10 | no |
| Garen | Titan's Resolve | tank | -0.04% | -11.5 | -11.5 | +0.01 | no |
| Gnar | Titan's Resolve | fighter (default) | -0.41% |  |  |  | no |
| Gnar | Titan's Resolve | tank | +0.15% | 49.4 | 50.0 | +0.65 | no |
| Gnar | Titan's Resolve | ap | -0.67% | -8.3 | -8.5 | -0.22 | no |
| Gragas | Titan's Resolve | ap (default) | -0.21% |  |  |  | no |
| Gragas | Titan's Resolve | enchanter | +0.42% | 19.5 | 19.6 | +0.12 | no |
| Gragas | Titan's Resolve | tank | +0.28% | 26.7 | 26.7 | -0.07 | no |
| Graves | Titan's Resolve | crit (default) | -0.90% |  |  |  | no |
| Graves | Titan's Resolve | fighter | -0.34% | -41.3 | -41.0 | +0.33 | no |
| Graves | Titan's Resolve | ap | +0.05% | -62.1 | -61.7 | +0.36 | no |
| Gwen | Titan's Resolve | main (default) | -0.64% |  |  |  | no |
| Hecarim | Titan's Resolve | fighter (default) | -1.41% |  |  |  | no |
| Hecarim | Titan's Resolve | ap | simulator run failed | | | | |
| Hecarim | Titan's Resolve | tank | -0.34% | -61.9 | -61.7 | +0.15 | no |
| Illaoi | Titan's Resolve | tank (default) | +0.10% |  |  |  | no |
| Illaoi | Titan's Resolve | lethality | -0.03% | 23.8 | 24.0 | +0.15 | no |
| Illaoi | Titan's Resolve | fighter | +0.52% | 31.3 | 31.8 | +0.51 | no |
| Irelia | Titan's Resolve | fighter (default) | +0.08% |  |  |  | no |
| Irelia | Titan's Resolve | onhit | +0.04% | 18.2 | 18.1 | -0.06 | no |
| Irelia | Titan's Resolve | tank | +0.17% | 6.9 | 7.1 | +0.26 | no |
| Irelia | Titan's Resolve | ap | -0.05% | -40.5 | -40.6 | -0.03 | no |
| Ivern |  | main (default) | -0.12% |  |  |  | no |
| Ivern | Hands off the Talent | main (default) | -0.02% |  |  |  | no |
| Janna |  | enchanter (default) | -0.01% |  |  |  | no |
| Janna |  | ap | -0.01% | -16.3 | -16.2 | +0.02 | no |
| Jarvan IV | Titan's Resolve | crit (default) | +0.42% |  |  |  | no |
| Jarvan IV | Titan's Resolve | lethality | -0.14% | -20.8 | -21.2 | -0.44 | no |
| Jarvan IV | Titan's Resolve | enchanter | +0.16% | 22.1 | 22.6 | +0.54 | no |
| Jarvan IV | Titan's Resolve | tank | +0.21% | -23.2 | -23.5 | -0.32 | no |
| Jarvan IV | Titan's Resolve | ap | +0.07% | -51.5 | -51.6 | -0.17 | no |
| Jinx | Hands off the Talent | main (default) | +0.04% |  |  |  | no |
| K'Sante |  | tank (default) | +0.54% |  |  |  | no |
| K'Sante |  | enchanter | -0.09% | 17.9 | 17.9 | +0.01 | no |
| Kai'Sa |  | ap (default) | -1.57% |  |  |  | no |
| Kai'Sa |  | onhit | -0.55% | 83.5 | 85.4 | +1.92 | no |
| Kassadin | Titan's Resolve |  | simulator run failed | | | | |
| Kayn | Titan's Resolve | main (default) | -1.18% |  |  |  | no |
| Kennen | Hands off the Talent | main (default) | +0.00% |  |  |  | no |
| Kled | Titan's Resolve | fighter (default) | -0.18% |  |  |  | no |
| Kled | Titan's Resolve | tank | +0.05% | 28.1 | 34.5 | +6.38 | no |
| Kog'Maw | Hands off the Talent | onhit (default) | +0.28% |  |  |  | no |
| Kog'Maw | Hands off the Talent | ap | -0.18% | 17.8 | 17.3 | -0.52 | no |
| Lee Sin | Titan's Resolve | lethality (default) | -0.68% |  |  |  | no |
| Lee Sin | Titan's Resolve | enchanter | +0.24% | 23.3 | 23.5 | +0.15 | no |
| Leona |  | tank (default) | +0.14% |  |  |  | no |
| Leona |  | enchanter | +0.21% | 18.6 | 18.6 | +0.06 | no |
| Leona | Titan's Resolve | tank (default) | +0.08% |  |  |  | no |
| Leona | Titan's Resolve | enchanter | +0.43% | 18.9 | 19.0 | +0.07 | no |
| Lillia | Titan's Resolve | main (default) | -0.63% |  |  |  | no |
| Lissandra | Titan's Resolve | main (default) | -0.28% |  |  |  | no |
| Locke | Titan's Resolve | main (default) | -0.14% |  |  |  | no |
| Lucian | Hands off the Talent | crit (default) | +0.02% |  |  |  | no |
| Lucian | Hands off the Talent | ap | -0.06% | -46.3 | -46.3 | -0.04 | no |
| Lulu | Hands off the Talent | main (default) | -0.02% |  |  |  | no |
| Malphite | Titan's Resolve | ap (default) | -0.16% |  |  |  | no |
| Malphite | Titan's Resolve | tank | +0.09% | -52.0 | -52.0 | +0.02 | no |
| Malphite | Titan's Resolve | enchanter | +0.34% | 7.0 | 7.2 | +0.23 | no |
| Maokai | Titan's Resolve | ap (default) | -0.27% |  |  |  | no |
| Maokai | Titan's Resolve | tank | +0.05% | -15.0 | -14.9 | +0.14 | no |
| Master Yi |  | crit (default) | +0.02% |  |  |  | no |
| Master Yi |  | lethality | +0.02% | -24.5 | -24.5 | -0.00 | no |
| Master Yi | Titan's Resolve | crit (default) | -0.06% |  |  |  | no |
| Master Yi | Titan's Resolve | lethality | -0.12% | -24.3 | -24.4 | -0.04 | no |
| Mel | Hands off the Talent | main (default) | +0.01% |  |  |  | no |
| Milio |  | enchanter (default) | +0.01% |  |  |  | no |
| Milio |  | ap | +0.00% | -48.4 | -48.5 | -0.04 | no |
| Wukong | Titan's Resolve | crit (default) | -1.67% |  |  |  | no |
| Wukong | Titan's Resolve | lethality | -0.49% | -26.3 | -25.4 | +0.91 | no |
| Wukong | Titan's Resolve | fighter | -0.67% | -28.3 | -27.6 | +0.74 | no |
| Wukong | Titan's Resolve | tank | -0.01% | -15.5 | -15.3 | +0.18 | no |
| Mordekaiser | Titan's Resolve | tank (default) | -0.89% |  |  |  | no |
| Mordekaiser | Titan's Resolve | ap | -0.26% | -9.7 | -9.2 | +0.45 | no |
| Nasus |  | tank (default) | -0.07% |  |  |  | no |
| Nasus |  | ap | +0.06% | 8.8 | 9.0 | +0.19 | no |
| Nasus |  | lethality | +0.02% | 4.8 | 4.9 | +0.08 | no |
| Nasus |  | enchanter | +0.01% | 5.2 | 6.8 | +1.60 | no |
| Nasus |  | fighter | -0.06% | 73.8 | 73.8 | -0.01 | no |
| Nasus | Titan's Resolve | tank (default) | -0.20% |  |  |  | no |
| Nasus | Titan's Resolve | ap | -0.07% | 7.8 | 8.0 | +0.15 | no |
| Nasus | Titan's Resolve | lethality | -0.66% | 3.5 | 3.6 | +0.12 | no |
| Nasus | Titan's Resolve | enchanter | +0.07% | 4.2 | 4.2 | +0.05 | no |
| Nasus | Titan's Resolve | fighter | +0.25% | 82.5 | 84.3 | +1.84 | no |
| Nautilus | Titan's Resolve | tank (default) | +0.12% |  |  |  | no |
| Nautilus | Titan's Resolve | enchanter | +0.14% | 10.0 | 9.9 | -0.09 | no |
| Nautilus | Titan's Resolve | ap | -0.28% | -10.9 | -11.2 | -0.22 | no |
| Neeko |  | main (default) | +0.82% |  |  |  | no |
| Neeko | Hands off the Talent | main (default) | +0.62% |  |  |  | no |
| Nidalee | Titan's Resolve | main (default) | -0.85% |  |  |  | no |
| Nunu & Willump | Titan's Resolve | ap (default) | +0.14% |  |  |  | no |
| Nunu & Willump | Titan's Resolve | tank | +0.03% | 26.1 | 26.2 | +0.08 | no |
| Orianna | Hands off the Talent | ap (default) | +0.02% |  |  |  | no |
| Orianna | Hands off the Talent | enchanter | +0.00% | 33.5 | 33.6 | +0.02 | no |
| Ornn | Titan's Resolve | fighter (default) | -0.47% |  |  |  | no |
| Ornn | Titan's Resolve | tank | +0.00% | -2.6 | -2.7 | -0.04 | no |
| Pantheon | Titan's Resolve | lethality (default) | +0.10% |  |  |  | no |
| Pantheon | Titan's Resolve | crit | -0.46% | -2.1 | -2.6 | -0.55 | no |
| Poppy | Titan's Resolve | tank (default) | -0.20% |  |  |  | no |
| Poppy | Titan's Resolve | enchanter | +0.11% | 9.2 | 9.0 | -0.20 | no |
| Poppy | Titan's Resolve | fighter | -0.95% | 284.4 | 279.0 | -5.46 | no |
| Poppy | Titan's Resolve | lethality | -0.08% | 2.4 | 2.7 | +0.28 | no |
| Pyke | Titan's Resolve | main (default) | +0.33% |  |  |  | no |
| Qiyana | Titan's Resolve | lethality (default) | -0.86% |  |  |  | no |
| Qiyana | Titan's Resolve | ap | +0.10% | -50.0 | -49.5 | +0.49 | no |
| Qiyana | Titan's Resolve | crit | -0.49% | 9.6 | 10.0 | +0.41 | no |
| Rakan | Titan's Resolve | tank (default) | -0.20% |  |  |  | no |
| Rakan | Titan's Resolve | ap | -0.02% | 18.3 | 18.8 | +0.44 | no |
| Rakan | Titan's Resolve | enchanter | +0.16% | 36.3 | 36.6 | +0.37 | no |
| Rammus | Titan's Resolve | tank (default) | +0.12% |  |  |  | no |
| Rammus | Titan's Resolve | enchanter | +0.10% | 18.3 | 18.4 | +0.14 | no |
| Rek'Sai | Titan's Resolve | tank (default) | +0.41% |  |  |  | no |
| Rek'Sai | Titan's Resolve | fighter | +0.66% | 275.9 | 278.8 | +2.97 | no |
| Rell | Titan's Resolve | main (default) | -0.05% |  |  |  | no |
| Renata Glasc | Hands off the Talent | enchanter (default) | +0.00% |  |  |  | no |
| Renata Glasc | Hands off the Talent | tank | +0.07% | -45.5 | -45.4 | +0.09 | no |
| Renekton | Titan's Resolve | lethality (default) | -0.10% |  |  |  | no |
| Renekton | Titan's Resolve | fighter | +0.60% | 4.1 | 4.8 | +0.73 | no |
| Renekton | Titan's Resolve | onhit | -0.55% | 11.3 | 10.8 | -0.46 | no |
| Renekton | Titan's Resolve | tank | -0.07% | 2.9 | 3.2 | +0.29 | no |
| Riven | Titan's Resolve | lethality (default) | -0.45% |  |  |  | no |
| Riven | Titan's Resolve | fighter | +0.44% | -2.7 | -1.9 | +0.81 | no |
| Rumble | Titan's Resolve | main (default) | +1.40% |  |  |  | no |
| Ryze |  |  | simulator run failed | | | | |
| Samira | Hands off the Talent | crit (default) | -0.04% |  |  |  | no |
| Samira | Hands off the Talent | lethality | +0.95% | -13.6 | -12.8 | +0.87 | no |
| Sett | Titan's Resolve | tank (default) | -0.06% |  |  |  | no |
| Sett | Titan's Resolve | lethality | -0.02% | 185.7 | 185.1 | -0.60 | no |
| Shen | Titan's Resolve | tank (default) | +0.04% |  |  |  | no |
| Shen | Titan's Resolve | enchanter | +0.61% | 10.3 | 10.4 | +0.10 | no |
| Shyvana | Titan's Resolve | ap (default) | -0.27% |  |  |  | no |
| Shyvana | Titan's Resolve | tank | -0.29% | 5.4 | 5.1 | -0.31 | no |
| Shyvana | Titan's Resolve | fighter | +0.38% | 35.6 | 36.5 | +0.90 | no |
| Singed | Titan's Resolve | ap (default) | -0.21% |  |  |  | no |
| Singed | Titan's Resolve | tank | -0.05% | 9.1 | 9.1 | +0.03 | no |
| Singed | Titan's Resolve | enchanter | +0.58% | 34.0 | 34.1 | +0.08 | no |
| Sion | Titan's Resolve | tank (default) | -0.24% |  |  |  | no |
| Sion | Titan's Resolve | enchanter | -0.11% | 8.1 | 7.9 | -0.22 | no |
| Sion | Titan's Resolve | lethality | -0.71% | -14.7 | -15.4 | -0.75 | no |
| Sion | Titan's Resolve | crit | -0.31% | -19.7 | -20.5 | -0.74 | no |
| Skarner | Titan's Resolve | tank (default) | +0.08% |  |  |  | no |
| Skarner | Titan's Resolve | enchanter | +0.07% | 3.3 | 3.4 | +0.15 | no |
| Soraka |  | main (default) | +0.01% |  |  |  | no |
| Swain | Titan's Resolve | tank (default) | -0.26% |  |  |  | no |
| Swain | Titan's Resolve | ap | +0.29% | 94.5 | 96.1 | +1.64 | no |
| Sylas | Titan's Resolve | fighter (default) | +0.32% |  |  |  | no |
| Sylas | Titan's Resolve | crit | -0.25% | 6.9 | 3.6 | -3.24 | no |
| Sylas | Titan's Resolve | ap | -0.47% | -13.9 | -14.9 | -0.97 | no |
| Tahm Kench | Titan's Resolve | tank (default) | +0.46% |  |  |  | no |
| Tahm Kench | Titan's Resolve | ap | +0.06% | -16.7 | -16.9 | -0.22 | no |
| Talon |  | main (default) | -1.13% |  |  |  | no |
| Taric | Titan's Resolve | main (default) | -0.01% |  |  |  | no |
| Teemo | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Teemo | Hands off the Talent | onhit | +0.05% | -17.9 | -17.8 | +0.05 | no |
| Thresh | Hands off the Talent | tank (default) | -0.00% |  |  |  | no |
| Thresh | Hands off the Talent | enchanter | +0.01% | 57.7 | 57.7 | +0.00 | no |
| Thresh | Hands off the Talent | ap | -0.00% | -3.1 | -3.1 | +0.02 | no |
| Thresh | Hands off the Talent | crit | +0.69% | -7.4 | -7.4 | -0.04 | no |
| Thresh | Titan's Resolve | tank (default) | +0.05% |  |  |  | no |
| Thresh | Titan's Resolve | enchanter | +0.10% | 57.5 | 57.5 | +0.05 | no |
| Thresh | Titan's Resolve | ap | -0.13% | -3.5 | -3.4 | +0.06 | no |
| Thresh | Titan's Resolve | crit | -0.51% | -8.1 | -8.0 | +0.01 | no |
| Twisted Fate | Hands off the Talent | ap (default) | -0.01% |  |  |  | no |
| Twisted Fate | Hands off the Talent | crit | +0.06% | -11.8 | -11.7 | +0.07 | no |
| Twisted Fate | Hands off the Talent | onhit | +0.35% | -5.7 | -5.3 | +0.31 | no |
| Viego | Titan's Resolve | crit (default) | -0.30% |  |  |  | no |
| Viego | Titan's Resolve | lethality | +1.02% | 6.4 | 7.8 | +1.38 | no |
| Viego | Titan's Resolve | fighter | -1.55% | -16.3 | -17.3 | -0.99 | no |
| Vladimir | Titan's Resolve | ap (default) | -0.44% |  |  |  | no |
| Vladimir | Titan's Resolve | tank | -0.18% | 11.4 | 11.7 | +0.29 | no |
| Volibear | Titan's Resolve | onhit (default) | -0.36% |  |  |  | no |
| Volibear | Titan's Resolve | tank | -0.27% | -6.0 | -6.2 | -0.16 | no |
| Volibear | Titan's Resolve | fighter | -0.64% | 10.2 | 9.9 | -0.29 | no |
| Volibear | Titan's Resolve | ap | -0.57% | 7.2 | 7.0 | -0.20 | no |
| Warwick | Titan's Resolve | onhit (default) | +0.20% |  |  |  | no |
| Warwick | Titan's Resolve | ap | +0.32% | -20.9 | -20.8 | +0.09 | no |
| Warwick | Titan's Resolve | fighter | +0.04% | 7.3 | 7.2 | -0.18 | no |
| Warwick | Titan's Resolve | tank | -0.01% | -9.3 | -9.6 | -0.32 | no |
| Xayah | Hands off the Talent | crit (default) | -0.27% |  |  |  | no |
| Xayah | Hands off the Talent | lethality | -0.33% | -32.7 | -32.7 | -0.04 | no |
| Xayah | Hands off the Talent | fighter | +0.21% | -53.8 | -53.6 | +0.22 | no |
| Xin Zhao | Titan's Resolve | onhit (default) | -0.97% |  |  |  | no |
| Xin Zhao | Titan's Resolve | ap | -0.48% | -22.1 | -21.8 | +0.39 | no |
| Xin Zhao | Titan's Resolve | fighter | -0.96% | 0.7 | 0.7 | +0.01 | no |
| Yasuo | Titan's Resolve | main (default) | -0.90% |  |  |  | no |
| Yone | Titan's Resolve | main (default) | +0.86% |  |  |  | no |
| Yorick |  | tank (default) | +0.53% |  |  |  | no |
| Yorick |  | fighter | -0.01% | -1.5 | -2.0 | -0.48 | no |
| Yorick | Titan's Resolve | tank (default) | -0.26% |  |  |  | no |
| Yorick | Titan's Resolve | fighter | -0.30% | -2.2 | -2.1 | +0.13 | no |
| Zaahen | Titan's Resolve | lethality (default) | +1.21% |  |  |  | no |
| Zaahen | Titan's Resolve | fighter | -0.89% | 0.6 | -1.5 | -2.05 | no |
| Zac | Titan's Resolve | tank (default) | +0.26% |  |  |  | no |
| Zac | Titan's Resolve | enchanter | -0.63% | 14.6 | 14.2 | -0.40 | no |
| Zed | Titan's Resolve | lethality (default) | -0.69% |  |  |  | no |
| Zed | Titan's Resolve | crit | +0.13% | 12.9 | 13.7 | +0.83 | no |
| Ziggs |  | main (default) | +0.76% |  |  |  | no |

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
| Briar | Terminus | 1st past 50 | 1st past 40 | yes |
| Briar | Serylda's Grudge | 1st past 80, 4th past 100 | 1st past 80, 4th past 100 | no |
| Darius | Mortal Reminder | 1st past 160, 2nd past 110, 3rd past 180 | 1st past 160, 2nd past 110, 3rd past 180 | no |
| Darius | Lord Dominik's Regards | 1st past 130, 2nd past 80, 3rd past 90 | 1st past 130, 2nd past 80, 3rd past 90 | no |
| Darius | Black Cleaver | 1st past 200, 2nd past 100, 3rd past 170 | 1st past 200, 2nd past 100, 3rd past 170 | no |
| Darius | Serylda's Grudge | 1st past 140, 2nd past 70, 3rd past 120 | 1st past 140, 2nd past 70, 3rd past 120 | no |
| Ekko | Lord Dominik's Regards | none | none | no |
| Ekko | Void Staff | 2nd past 70, 3rd past 70 | 2nd past 70, 3rd past 70 | no |
| Ekko | Cryptbloom | 1st past 90, 2nd past 120, 3rd past 90 | 1st past 90, 2nd past 120, 3rd past 90 | no |
| Ekko | Bloodletter's Curse | 3rd past 160, 4th past 70 | 3rd past 160, 4th past 70 | no |
| Ivern | Void Staff | none | none | no |
| Ivern | Cryptbloom | 6th past 150 | 6th past 150 | no |
| Janna | Void Staff | 4th past 80 | 4th past 80 | no |
| Janna | Cryptbloom | 4th past 120, 5th past 80 | 4th past 120, 5th past 80 | no |
| Janna | Bloodletter's Curse | none | none | no |
| KSante | Mortal Reminder | none | none | no |
| KSante | Lord Dominik's Regards | none | none | no |
| Kalista | Mortal Reminder | 1st past 100 | 2nd past 110 | yes |
| Kalista | Lord Dominik's Regards | 1st past 70 | none | yes |
| Kalista | Serylda's Grudge | 1st past 90 | none | yes |
| Karma | Void Staff | 4th past 150 | 4th past 150 | no |
| Karma | Cryptbloom | 4th past 100 | 4th past 100 | no |
| Karma | Bloodletter's Curse | 5th past 130, 6th past 150 | 5th past 130, 6th past 150 | no |
| Leona | Lord Dominik's Regards | none | none | no |
| Milio | Void Staff | 4th past 100 | 4th past 100 | no |
| Milio | Cryptbloom | 4th past 140, 5th past 80, 6th past 160 | 4th past 140, 5th past 80, 6th past 160 | no |
| Milio | Bloodletter's Curse | none | none | no |
| Neeko | Lord Dominik's Regards | 4th past 120 | none | yes |
| Neeko | Void Staff | 1st past 110, 2nd past 70 | 1st past 110, 2nd past 70 | no |
| Neeko | Cryptbloom | 2nd past 70 | 2nd past 70 | no |
| Neeko | Terminus | none | none | no |
| Neeko | Bloodletter's Curse | 2nd past 150, 3rd past 210 | 2nd past 150, 3rd past 210 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Black Cleaver | 1st past 140, 2nd past 100, 3rd past 120, 4th past 100, 5th past 190 | 1st past 140, 2nd past 100, 3rd past 120, 4th past 100, 5th past 190 | no |
| Nocturne | Terminus | none | none | no |
| Nocturne | Serylda's Grudge | 1st past 90, 2nd past 70, 3rd past 80 | 1st past 80, 2nd past 70, 3rd past 80 | yes |
| Rumble | Void Staff | 2nd past 60 | 2nd past 60 | no |
| Rumble | Cryptbloom | 2nd past 50 | 2nd past 60 | yes |
| Rumble | Bloodletter's Curse | 2nd past 150, 3rd past 120 | 2nd past 160, 3rd past 120 | yes |
| Ryze | Void Staff | 2nd past 140, 3rd past 80 | 2nd past 140, 3rd past 80 | no |
| Ryze | Cryptbloom | 2nd past 170, 3rd past 60 | 2nd past 170, 3rd past 70 | yes |
| Ryze | Bloodletter's Curse | 3rd past 100, 6th past 100 | 3rd past 120, 6th past 100 | yes |
| Sejuani | Void Staff | none | none | no |
| Sejuani | Cryptbloom | none | none | no |
| Shaco | Mortal Reminder | 4th past 120 | 4th past 120 | no |
| Shaco | Lord Dominik's Regards | none | none | no |
| Shaco | Void Staff | 2nd past 140 | 2nd past 140 | no |
| Shaco | Cryptbloom | 3rd past 130, 4th past 120 | 3rd past 130, 4th past 120 | no |
| Shaco | Serylda's Grudge | 4th past 150 | 4th past 150 | no |
| Shaco | Bloodletter's Curse | 3rd past 160, 4th past 200 | 3rd past 150, 4th past 190 | yes |
| Soraka | Void Staff | none | none | no |
| Soraka | Cryptbloom | none | none | no |
| Talon | Mortal Reminder | 1st past 110, 2nd past 80 | 1st past 100 | yes |
| Talon | Lord Dominik's Regards | 1st past 90, 2nd past 70 | 1st past 80 | yes |
| Talon | Black Cleaver | 1st past 110, 2nd past 100, 3rd past 80 | 1st past 210, 2nd past 110, 3rd past 90 | yes |
| Talon | Serylda's Grudge | 1st past 80, 2nd past 80 | 1st past 120, 2nd past 80 | yes |
| Urgot | Mortal Reminder | none | none | no |
| Urgot | Lord Dominik's Regards | none | none | no |
| Urgot | Black Cleaver | none | none | no |
| Urgot | Terminus | none | none | no |
| Urgot | Serylda's Grudge | none | none | no |
| Vayne | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| Vayne | Lord Dominik's Regards | 1st past 70 | 1st past 60 | yes |
| Vayne | Serylda's Grudge | 1st past 150 | 1st past 150 | no |
| Xayah | Mortal Reminder | none | none | no |
| Xayah | Terminus | 1st past 150, 2nd past 180 | 1st past 150, 2nd past 180 | no |
| Xayah | Serylda's Grudge | 1st past 70, 2nd past 120 | 1st past 70, 2nd past 120 | no |
| Yorick | Mortal Reminder | none | none | no |
| Yorick | Lord Dominik's Regards | none | none | no |
| Yorick | Black Cleaver | none | none | no |
| Yorick | Void Staff | 5th past 90 | none | yes |
| Yorick | Serylda's Grudge | none | none | no |
| Yorick | Bloodletter's Curse | 5th past 220, 6th past 170 | 6th past 120 | yes |
| Ziggs | Void Staff | 1st past 200 | none | yes |
| Ziggs | Cryptbloom | none | none | no |
| Ziggs | Bloodletter's Curse | 4th past 80 | 4th past 80 | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Iceborn Gauntlet (changed) has engine data in web/src/data/augment-item-shift.json, web/src/data/augment-lean-in.json, web/src/data/breakpoints.json, web/src/data/card-slot-swaps.json, web/src/data/core-strictness.json, web/src/data/descriptions.json, web/src/data/fun-builds.json, web/src/data/item-buy-slot.json, web/src/data/item-drivers.json, web/src/data/item-groups.json, web/src/data/item-keywords.json, web/src/data/item-labels.json, web/src/data/item-limits.json, web/src/data/item-purpose.json, web/src/data/item-sim.json, web/src/data/masterwork-value.json, web/src/data/part-ranks.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- Item Ultra Hydra (changed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json, web/src/data/item-limits.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- PBE tracker change to champion Kennen is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Wukong is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Brass Blast is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Upgrade Sundered Sky is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Take'em Down Down Down is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
