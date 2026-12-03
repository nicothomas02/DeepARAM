# PBE build preview: 16.23 -> 16.24

Built 2026-12-01T17:08:16Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
- Item Hubris (changed)
  - `effects.stack_first_ad~ranged: 10 -> 10.005`
- Augment Arcane Axiom (changed, no simulator effect)
  - `effects: {"kill_refund_r_l1": 0.15, "kill_refund_r_l18": 0.3} -> null`
- Augment BEES!!! (changed)
  - `effects.trig_onhit: 0.4 -> null`
  - `effects.trig_onhit_times: 4 -> null`
- Augment Blue Barrier (changed, no simulator effect)
  - `effects: {"mana_shield_l1": 2, "mana_shield_l18": 4.5, "mana_shield_cap_l1": 300, "man... -> null`
- Augment Clown College (changed)
  - `effects.trig_onhit_aug: 1 -> null`
- Augment Ethereal Weapon (changed)
  - `effects.trig_cd: 1 -> 1.5`
- Augment Goliath (changed)
  - `effects.adaptive_amp: null -> 0.15`
  - `effects.adaptive_amp_total: 0.15 -> null`
- Augment Mad Scientist (changed, no simulator effect)
  - `effects: {"mad_scientist": 1, "mad_ap_amp": 0.3, "mad_ad_amp": 0.3, "mad_hp_pct": 0.2,... -> null`
- Augment Master of Duality (changed)
  - `effects.stack_onhit_aug: 1 -> null`
- Augment Mercy's Strike (changed, no simulator effect)
  - `effects: {"cast_empower_max_hp": 0.025, "cast_empower_max_hp_per_hsp": 0.2} -> null`
  - `spell_bind: any -> null`
- Augment One Hit Wonder (changed, no simulator effect)
  - `effects: {"spell_no_haste": 1, "spell_amp_per_ah": 0.0075} -> null`
  - `spell_bind: any -> null`
- Augment RISE (changed, no simulator effect)
  - `effects: {"rise_recasts": 2, "rise_window": 3, "rise_amp": 0.25, "rise_duration": 5} -> null`
- Augment Stackosaurus Rex (changed, no simulator effect)
  - `effects: {"permanent_stack_amp": 1.0, "permanent_stack_from_level": 6} -> null`
- Augment Steadfaster Presence (changed)
  - `effects.bonus_armor_pct: null -> 0.16`
  - `effects.bonus_mr_pct: null -> 0.16`
  - `effects.bonus_resist_pct: 0.16 -> null`
  - `effects.low_resist_pct: 0.32 -> null`
  - `effects.low_resist_threshold: 0.4 -> null`
- Augment Surge Field (new, no simulator effect)
- Augment Take'em Down Down Down (changed)
  - `effects.trig_onhit_aug: 1 -> null`
- Augment Tap Dancer (changed)
  - `effects.stack_onhit_aug: 1 -> null`
- Augment The Boom and the Bass (changed)
  - `effects.trig_onhit: null -> 1`
- Augment Third Times the Harm (changed)
  - `effects.trig_onhit_aug: 1 -> null`
- Augment Ultra Hydra (changed, no simulator effect)
  - `lifts_limit: ["tiamat", "profane_hydra", "ravenous", "titanic"] -> null`
- Augment Upgrade Death's Dance (changed, no simulator effect)
  - `effects: {"delay_taken": 0.1, "delay_taken__ranged": 0.05, "trig_on": 8, "trig_heal_bo... -> null`
  - `requires_item: deaths_dance -> null`
- Augment Upgrade Stormsurge (changed)
  - `effects.trig_max_hp: 0.1 -> 0.16`
  - `effects.trig_max_hp_per_ap: 0.0002 -> null`
- Augment Upgrade Sundered Sky (changed, no simulator effect)
  - `effects: {"sky_cd_cut": 5, "sky_heal_missing": 0.05} -> null`
  - `requires_item: sundered_sky -> null`
- Augment Upgrade Sword of Blossoming Dawn (changed, no simulator effect)
  - `requires_item: blossoming_dawn -> null`
  - `stats: {"as": 1} -> null`
- Augment Wooglet's Witchcap (changed)
  - `stats: null -> {"ap": 60}`
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Aatrox | +0.00% DPS | no | ionian, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive | ionian, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Akshan | +0.66% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Ambessa | -30.87% DPS | yes | berserkers, axiom_arc, black_cleaver, botrk, profane_hydra, seryldas | berserkers, axiom_arc, black_cleaver, botrk, seryldas, umbral_glaive |
| Bel'Veth | -8.23% DPS | no | berserkers, botrk, collector, rageblade, seryldas, terminus | berserkers, botrk, collector, rageblade, seryldas, terminus |
| Blitzcrank | -1.39% DPS | no | sorcerers, liandrys, lich_bane, nashors, rageblade, void_staff | gluttonous, gunblade, lich_bane, nashors, rageblade, void_staff |
| Braum | -13.43% DPS | no | sorcerers, dusk_and_dawn, liandrys, nashors, rageblade, wits_end | sorcerers, liandrys, nashors, rageblade, titanic, wits_end |
| Briar | -7.09% DPS | yes | berserkers, botrk, kraken, navori, rageblade, seryldas | berserkers, botrk, hubris, kraken, navori, seryldas |
| Camille | -6.39% DPS | no | berserkers, botrk, kraken, navori, rageblade, seryldas | berserkers, black_cleaver, essence_reaver, kraken, navori, seryldas |
| Corki | -2.21% DPS | yes | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Darius | +0.00% DPS | no | berserkers, botrk, collector, hubris, profane_hydra, seryldas | berserkers, botrk, collector, hubris, profane_hydra, seryldas |
| Diana | -11.94% DPS | yes | sorcerers, dusk_and_dawn, nashors, rageblade, shadowflame, void_staff | sorcerers, dusk_and_dawn, nashors, rageblade, shadowflame, void_staff |
| Draven | -5.11% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, botrk, infinity_edge, lord_dominiks, seryldas, yuntal |
| Ezreal | -2.98% DPS | yes | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Fiora | -6.46% DPS | yes | berserkers, botrk, essence_reaver, kraken, rageblade, seryldas | berserkers, botrk, essence_reaver, kraken, profane_hydra, seryldas |
| Fizz | -3.18% DPS | yes | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff |
| Garen | -8.25% DPS | yes | gluttonous, botrk, hubris, kraken, navori, seryldas | gluttonous, botrk, hubris, kraken, navori, seryldas |
| Gnar | -3.95% DPS | no | gluttonous, botrk, dusk_and_dawn, nashors, rageblade, terminus | gluttonous, botrk, dusk_and_dawn, nashors, rageblade, terminus |
| Graves | +0.00% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Gwen | -3.69% DPS | no | sorcerers, dusk_and_dawn, nashors, rabadons, rageblade, void_staff | sorcerers, dusk_and_dawn, nashors, rabadons, rageblade, void_staff |
| Hwei | +0.00% DPS | no | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff |
| Illaoi | +0.00% DPS | no | berserkers, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive | berserkers, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Irelia | -11.74% DPS | yes | sorcerers, liandrys, nashors, rageblade, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff |
| Jarvan IV | -9.75% DPS | yes | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, terminus |
| Jax | +0.00% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Jinx | -2.07% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| K'Sante | -1.61% DPS | no | plated, black_cleaver, eclipse, hullbreaker, ravenous, trinity | plated, black_cleaver, eclipse, hullbreaker, titanic, trinity |
| Kai'Sa | -16.72% DPS | yes | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, kraken, lord_dominiks, rageblade, yuntal |
| Katarina | -7.95% DPS | yes | berserkers, dusk_and_dawn, nashors, rabadons, shadowflame, void_staff | berserkers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Kayle | -8.55% DPS | no | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Kled | -6.16% DPS | no | berserkers, botrk, kraken, rageblade, seryldas, terminus | berserkers, black_cleaver, botrk, collector, navori, seryldas |
| Kog'Maw | +0.00% DPS | no | sorcerers, malignance, nashors, rabadons, shadowflame, void_staff | sorcerers, malignance, nashors, rabadons, shadowflame, void_staff |
| Leona | +0.00% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Locke | -1.70% DPS | no | gluttonous, lich_bane, nashors, rabadons, rageblade, void_staff | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff |
| Lucian | -4.50% DPS | yes | berserkers, botrk, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Maokai | +0.00% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Master Yi | -7.02% DPS | no | berserkers, botrk, kraken, rageblade, terminus, wits_end | berserkers, botrk, kraken, rageblade, terminus, wits_end |
| Miss Fortune | -5.98% DPS | yes | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Nasus | -4.73% DPS | no | berserkers, botrk, collector, navori, rageblade, seryldas | berserkers, botrk, collector, navori, rageblade, seryldas |
| Nilah | -7.43% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Nocturne | -8.16% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Olaf | -5.02% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Pantheon | +0.00% DPS | no | berserkers, black_cleaver, botrk, collector, kraken, seryldas | berserkers, black_cleaver, botrk, collector, kraken, seryldas |
| Poppy | -1.37% DPS | no | ionian, black_cleaver, eclipse, shojin, stridebreaker, trinity | ionian, black_cleaver, eclipse, shojin, stridebreaker, trinity |
| Pyke | +0.00% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Quinn | -5.13% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, terminus, yuntal | berserkers, botrk, infinity_edge, lord_dominiks, seryldas, yuntal |
| Rek'Sai | -6.72% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Rell | +0.00% DPS | no | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff |
| Renata Glasc | +0.00% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Renekton | -7.47% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, seryldas, terminus |
| Rengar | -2.74% DPS | yes | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Riven | +0.00% DPS | no | berserkers, black_cleaver, botrk, collector, profane_hydra, seryldas | berserkers, black_cleaver, botrk, collector, profane_hydra, seryldas |
| Senna | +0.00% DPS | no | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal |
| Sett | -13.89% DPS | yes | berserkers, axiom_arc, black_cleaver, eclipse, profane_hydra, seryldas | ionian, axiom_arc, black_cleaver, hubris, profane_hydra, seryldas |
| Shyvana | -0.42% DPS | no | berserkers, eclipse, endless_hunger, essence_reaver, seryldas, shojin | berserkers, eclipse, endless_hunger, essence_reaver, seryldas, shojin |
| Sivir | -2.71% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Skarner | +0.00% DPS | no | ionian, black_cleaver, blackfire, eclipse, liandrys, shojin | ionian, black_cleaver, blackfire, eclipse, liandrys, shojin |
| Sona | -4.65% DPS | no | gluttonous, gunblade, nashors, rageblade, void_staff, wits_end | sorcerers, gunblade, nashors, rageblade, void_staff, wits_end |
| Taric | +0.00% DPS | no | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff |
| Teemo | -17.66% DPS | no | berserkers, botrk, dusk_and_dawn, kraken, rageblade, terminus | berserkers, dusk_and_dawn, nashors, rabadons, rageblade, void_staff |
| Tristana | -1.60% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal |
| Trundle | -8.05% DPS | no | berserkers, botrk, collector, essence_reaver, rageblade, seryldas | berserkers, botrk, collector, essence_reaver, seryldas, terminus |
| Tryndamere | -15.47% DPS | yes | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Twitch | +0.00% DPS | no | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal |
| Udyr | -8.35% DPS | no | berserkers, botrk, collector, rageblade, seryldas, terminus | ionian, botrk, collector, navori, rageblade, seryldas |
| Urgot | +0.00% DPS | no | berserkers, black_cleaver, botrk, collector, rageblade, seryldas | berserkers, black_cleaver, botrk, collector, rageblade, seryldas |
| Vi | -6.56% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Viego | -5.42% DPS | yes | berserkers, botrk, collector, manamune, rageblade, seryldas | berserkers, botrk, collector, manamune, seryldas, terminus |
| Volibear | -3.88% DPS | no | berserkers, botrk, kraken, rageblade, seryldas, terminus | berserkers, botrk, kraken, rageblade, seryldas, terminus |
| Warwick | -14.85% DPS | yes | berserkers, botrk, kraken, rageblade, seryldas, terminus | berserkers, botrk, kraken, rageblade, seryldas, terminus |
| Wukong | -5.21% DPS | no | berserkers, botrk, essence_reaver, rageblade, seryldas, umbral_glaive | berserkers, axiom_arc, botrk, essence_reaver, kraken, seryldas |
| Xin Zhao | -3.45% DPS | no | berserkers, botrk, navori, rageblade, seryldas, terminus | berserkers, botrk, navori, rageblade, seryldas, terminus |
| Yasuo | -13.07% DPS | yes | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, rageblade, seryldas, terminus |
| Yone | -11.48% DPS | yes | berserkers, botrk, collector, rageblade, seryldas, terminus | berserkers, botrk, collector, essence_reaver, kraken, seryldas |
| Yorick | -9.71% DPS | yes | berserkers, botrk, kraken, navori, rageblade, terminus | berserkers, botrk, essence_reaver, kraken, rageblade, terminus |
| Yunara | -15.76% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Zaahen | -3.15% DPS | no | berserkers, botrk, collector, essence_reaver, profane_hydra, seryldas | berserkers, botrk, collector, kraken, navori, seryldas |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Aatrox | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Aatrox | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Aatrox | Black Cleaver | 1st past 70 | 1st past 70 | no |
| Aatrox | Serylda's Grudge | 1st past 70 | 1st past 70 | no |
| Akshan | Mortal Reminder | 1st past 90, 2nd past 170 | 1st past 90, 2nd past 170 | no |
| Akshan | Terminus | 1st past 40, 2nd past 120 | 1st past 40, 2nd past 130 | yes |
| Ambessa | Mortal Reminder | 1st past 100, 2nd past 70 | 1st past 100, 2nd past 70 | no |
| Ambessa | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Ambessa | Black Cleaver | 1st past 50 | 1st past 50 | no |
| Ambessa | Serylda's Grudge | 1st past 60 | 1st past 60 | no |
| Briar | Mortal Reminder | 1st past 160, 2nd past 90, 3rd past 170, 5th past 120 | 1st past 160, 2nd past 90, 3rd past 170, 5th past 120 | no |
| Briar | Lord Dominik's Regards | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Briar | Black Cleaver | 1st past 50, 5th past 170 | 1st past 50, 5th past 170 | no |
| Draven | Mortal Reminder | 1st past 120, 2nd past 70, 3rd past 120 | 1st past 120, 2nd past 70, 3rd past 120 | no |
| Draven | Lord Dominik's Regards | 1st past 100, 2nd past 60 | 1st past 100, 2nd past 60 | no |
| Draven | Serylda's Grudge | 1st past 90, 2nd past 70, 3rd past 120 | 1st past 90, 2nd past 70, 3rd past 120 | no |
| Fiora | Mortal Reminder | none | none | no |
| Fiora | Lord Dominik's Regards | 1st past 140 | 1st past 140 | no |
| Fiora | Black Cleaver | 2nd past 60 | 2nd past 60 | no |
| Gangplank | Mortal Reminder | 2nd past 70, 3rd past 220 | 2nd past 70, 3rd past 220 | no |
| Gangplank | Lord Dominik's Regards | 3rd past 90 | 3rd past 90 | no |
| Gangplank | Serylda's Grudge | 2nd past 90 | 2nd past 90 | no |
| Garen | Mortal Reminder | none | none | no |
| Garen | Lord Dominik's Regards | 3rd past 130 | 3rd past 130 | no |
| Garen | Black Cleaver | 3rd past 160 | 3rd past 160 | no |
| Garen | Serylda's Grudge | 3rd past 130 | 3rd past 130 | no |
| Graves | Mortal Reminder | 1st past 90, 2nd past 160 | 1st past 90, 2nd past 160 | no |
| Graves | Serylda's Grudge | 1st past 100, 2nd past 110 | 1st past 100, 2nd past 110 | no |
| Hecarim | Mortal Reminder | none | none | no |
| Hecarim | Lord Dominik's Regards | 2nd past 170 | 2nd past 170 | no |
| Hecarim | Black Cleaver | 1st past 30 | 1st past 30 | no |
| Hecarim | Serylda's Grudge | none | none | no |
| Illaoi | Lord Dominik's Regards | none | none | no |
| Illaoi | Black Cleaver | none | none | no |
| JarvanIV | Mortal Reminder | 1st past 50, 2nd past 70 | 1st past 50, 2nd past 70 | no |
| JarvanIV | Lord Dominik's Regards | 1st past 40 | 1st past 40 | no |
| JarvanIV | Black Cleaver | 1st past 190, 2nd past 120, 4th past 160, 5th past 230 | 1st past 190, 2nd past 120, 4th past 160, 5th past 230 | no |
| JarvanIV | Void Staff | none | none | no |
| JarvanIV | Cryptbloom | none | none | no |
| JarvanIV | Serylda's Grudge | 1st past 90, 2nd past 80, 4th past 100 | 1st past 90, 2nd past 80, 4th past 100 | no |
| Jayce | Mortal Reminder | 1st past 210 | 1st past 210 | no |
| Jayce | Lord Dominik's Regards | 1st past 140 | 1st past 140 | no |
| Jayce | Black Cleaver | 1st past 60, 4th past 200 | 1st past 60, 4th past 200 | no |
| Jhin | Mortal Reminder | 1st past 70, 2nd past 120 | 1st past 70, 2nd past 120 | no |
| Jhin | Serylda's Grudge | 1st past 60, 2nd past 90 | 1st past 60, 2nd past 90 | no |
| Kayn | Mortal Reminder | 1st past 90 | 1st past 90 | no |
| Kayn | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Kayn | Black Cleaver | 1st past 150 | 1st past 150 | no |
| Kayn | Serylda's Grudge | 1st past 80 | 1st past 80 | no |
| Khazix | Mortal Reminder | 1st past 80, 2nd past 60 | 1st past 80, 2nd past 60 | no |
| Khazix | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Kled | Lord Dominik's Regards | none | none | no |
| Kled | Black Cleaver | none | none | no |
| LeeSin | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| LeeSin | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| LeeSin | Black Cleaver | 1st past 140, 4th past 150 | 1st past 140, 4th past 150 | no |
| LeeSin | Serylda's Grudge | 1st past 80 | 1st past 80 | no |
| MonkeyKing | Mortal Reminder | none | none | no |
| MonkeyKing | Lord Dominik's Regards | none | none | no |
| MonkeyKing | Black Cleaver | 6th past 180 | 6th past 180 | no |
| MonkeyKing | Serylda's Grudge | 6th past 160 | 6th past 160 | no |
| Naafiri | Mortal Reminder | 1st past 90, 2nd past 90 | 1st past 90, 2nd past 90 | no |
| Naafiri | Lord Dominik's Regards | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Naafiri | Black Cleaver | 1st past 110, 2nd past 90 | 1st past 110, 2nd past 90 | no |
| Naafiri | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Serylda's Grudge | 1st past 80, 2nd past 70, 3rd past 80, 4th past 110 | 1st past 80, 2nd past 70, 3rd past 80, 4th past 110 | no |
| Pantheon | Mortal Reminder | 4th past 160 | 4th past 160 | no |
| Pantheon | Lord Dominik's Regards | none | none | no |
| Pantheon | Black Cleaver | none | none | no |
| Pantheon | Serylda's Grudge | 4th past 110 | 4th past 110 | no |
| Pyke | Mortal Reminder | 1st past 90, 2nd past 80 | 1st past 90, 2nd past 80 | no |
| Pyke | Lord Dominik's Regards | 1st past 80, 2nd past 60 | 1st past 80, 2nd past 60 | no |
| Pyke | Serylda's Grudge | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Qiyana | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Qiyana | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Qiyana | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| RekSai | Lord Dominik's Regards | none | none | no |
| Renekton | Mortal Reminder | 2nd past 70 | 2nd past 70 | no |
| Renekton | Lord Dominik's Regards | none | none | no |
| Renekton | Black Cleaver | 2nd past 60 | 2nd past 60 | no |
| Renekton | Serylda's Grudge | none | none | no |
| Rengar | Mortal Reminder | 1st past 80, 2nd past 70, 3rd past 130 | 1st past 80, 2nd past 70, 3rd past 130 | no |
| Rengar | Lord Dominik's Regards | 1st past 70, 2nd past 60 | 1st past 70, 2nd past 60 | no |
| Rengar | Cryptbloom | 5th past 150 | 5th past 150 | no |
| Rengar | Serylda's Grudge | 1st past 70, 2nd past 90, 3rd past 100 | 1st past 70, 2nd past 90, 3rd past 100 | no |
| Riven | Mortal Reminder | 1st past 130 | 1st past 130 | no |
| Riven | Lord Dominik's Regards | 1st past 110 | 1st past 110 | no |
| Riven | Black Cleaver | 1st past 80 | 1st past 80 | no |
| Riven | Serylda's Grudge | 1st past 70 | 1st past 70 | no |
| Sett | Mortal Reminder | 4th past 100 | 4th past 100 | no |
| Sett | Lord Dominik's Regards | none | none | no |
| Sett | Black Cleaver | none | none | no |
| Sett | Serylda's Grudge | none | none | no |
| Shaco | Mortal Reminder | 1st past 80, 2nd past 80 | 1st past 80, 2nd past 80 | no |
| Shaco | Lord Dominik's Regards | 1st past 60, 2nd past 60, 3rd past 90 | 1st past 60, 2nd past 60, 3rd past 90 | no |
| Shaco | Void Staff | none | none | no |
| Shaco | Cryptbloom | 6th past 160 | 6th past 160 | no |
| Shaco | Serylda's Grudge | 1st past 100, 2nd past 140 | 1st past 100, 2nd past 140 | no |
| Shaco | Bloodletter's Curse | none | none | no |
| Sion | Mortal Reminder | 5th past 130 | 5th past 130 | no |
| Sion | Lord Dominik's Regards | none | none | no |
| Talon | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Talon | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Talon | Black Cleaver | 1st past 180, 2nd past 100, 3rd past 80 | 1st past 180, 2nd past 100, 3rd past 80 | no |
| Talon | Serylda's Grudge | 1st past 120, 2nd past 80 | 1st past 120, 2nd past 80 | no |
| Udyr | Mortal Reminder | none | none | no |
| Udyr | Lord Dominik's Regards | none | none | no |
| Varus | Mortal Reminder | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| Varus | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Varus | Void Staff | 6th past 90 | 6th past 90 | no |
| Varus | Cryptbloom | 5th past 80, 6th past 150 | 5th past 80, 6th past 150 | no |
| Varus | Terminus | 1st past 40 | 1st past 40 | no |
| Varus | Serylda's Grudge | 1st past 90, 2nd past 70, 6th past 140 | 1st past 90, 2nd past 70, 6th past 140 | no |
| Vi | Mortal Reminder | 1st past 60, 2nd past 70, 3rd past 110 | 1st past 60, 2nd past 70, 3rd past 110 | no |
| Vi | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Vi | Black Cleaver | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Vi | Serylda's Grudge | 1st past 80, 3rd past 140 | 1st past 80, 3rd past 140 | no |
| Viego | Mortal Reminder | none | none | no |
| Zaahen | Mortal Reminder | 1st past 130 | 1st past 130 | no |
| Zaahen | Lord Dominik's Regards | 1st past 110 | 1st past 110 | no |
| Zaahen | Black Cleaver | 1st past 110 | 1st past 110 | no |
| Zed | Mortal Reminder | 1st past 100, 2nd past 120 | 1st past 100, 2nd past 120 | no |
| Zed | Lord Dominik's Regards | 1st past 80, 2nd past 90 | 1st past 80, 2nd past 90 | no |
| Zed | Black Cleaver | 1st past 70, 2nd past 90 | 1st past 70, 2nd past 90 | no |
| Zed | Serylda's Grudge | 1st past 70, 2nd past 80 | 1st past 70, 2nd past 80 | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Hubris (changed) has engine data in web/src/data/descriptions.json, web/src/data/fun-builds.json, web/src/data/item-groups.json, web/src/data/item-purpose.json, web/src/data/item-sim.json: re-check those rules once live data arrives.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
