# PBE build preview: 16.23 -> 16.24

Built 2026-12-01T01:49:40Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Aatrox (changed)
  - `abilities[0].cc.duration: 0.25 -> 0.75`
  - `abilities[2].attack_reset: true -> null`
- Champion Akali (changed)
  - `abilities[0].cc.amount: 0.5 -> 0.3`
- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
- Champion Ambessa (changed)
  - `abilities[2].cc.amount: 0.495 -> 0.3`
  - `abilities[3].geometry.move: blink -> null`
- Champion Aurora (changed)
  - `abilities[1].geometry.move: dash -> null`
  - `abilities[2].cc.amount: 0.4 -> 0.3`
  - `abilities[2].geometry.shape: line -> single`
  - `abilities[2].geometry.width: 175 -> 0.0`
  - `abilities[3].cc.duration: 2.0 -> 1.5`
  - `abilities[3].geometry.move: dash -> null`
- Champion Azir (changed)
  - `abilities[0].cc.amount: 0.25 -> 0.3`
- Champion Brand (changed)
  - `abilities[3].cc.duration: 0.25 -> 1.5`
- Champion Braum (changed)
  - `abilities[0].cc.amount: 0.35 -> 0.7`
  - `abilities[3].cc.duration: 0.6 -> 0.75`
  - `passives[0].hits[0].scaling.const: 196.0 -> 186.0`
- Champion Briar (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[0].debuff: {"duration": 5.0, "armor_shred": 0.2, "mr_shred": 0.2} -> null`
  - `abilities[1].attack_reset: true -> null`
- Champion Camille (changed)
  - `abilities[1].cc.amount: 0.4 -> 0.8`
- Champion Cho'Gath (changed)
  - `abilities[2].attack_reset: true -> null`
  - `abilities[2].cc.amount: 0.25 -> 0.5`
- Champion Corki (changed)
  - `abilities[2].debuff: {"duration": 6, "armor_reduce": 20.0, "mr_reduce": 20.0, "own_hits": true} -> null`
- Champion Dr. Mundo (changed)
  - `abilities[0].cc.amount: 0.4 -> 0.3`
  - `abilities[2].attack_reset: true -> null`
- Champion Ekko (changed)
  - `abilities[0].cc.amount: 0.6 -> 0.3`
- Champion Elise (changed)
  - `abilities[3].rank: 4 -> 3`
- Champion Evelynn (changed)
  - `abilities[1].debuff: {"duration": 4.0, "mr_shred": 0.45} -> null`
- Champion Fizz (changed)
  - `abilities[1].attack_reset: true -> null`
  - `abilities[2].cc.amount: 0.6 -> 0.3`
- Champion Garen (changed)
  - `abilities[2].debuff: {"duration": 6.0, "armor_shred": 0.25} -> null`
- Champion Gnar (changed)
  - `abilities[0].cc.amount: 0.35 -> 0.3`
  - `abilities[0].cc.duration: 2.0 -> 1.5`
  - `abilities[2].cc.amount: 0.8 -> 0.3`
  - `abilities[2].cc.duration: 0.5 -> 1.5`
- Champion Gragas (changed)
  - `abilities[0].cc.amount: 0.75 -> 0.3`
- Champion Graves (changed)
  - `abilities[1].cc.duration: 0.5 -> 1.5`
- Champion Gwen (changed)
  - `abilities[2].attack_reset: true -> null`
  - `abilities[3].cc.amount: 0.6 -> 0.3`
- Champion Hwei (changed)
  - `abilities[1].variants[0].ally: true -> null`
  - `abilities[1].variants[1].ally: true -> null`
  - `abilities[3].cc.amount: 0.62 -> 0.1`
  - `abilities[3].cc.duration: 3.0 -> 1.5`
- Champion Illaoi (changed)
  - `abilities[2].cc.amount: 0.8 -> 0.3`
- Champion Ivern (changed)
  - `abilities[1].cc.amount: 0.6 -> 0.3`
- Champion Janna (changed)
  - `abilities[1].cc.amount: 0.36 -> 0.3`
- Champion Jarvan IV (changed)
  - `abilities[0].debuff: {"duration": 3.0, "armor_shred": 0.26} -> null`
  - `abilities[1].cc.amount: 0.35 -> 0.3`
- Champion Jayce (changed)
  - `abilities[0].cc.amount: 0.6 -> 0.3`
  - `abilities[0].cc.duration: 2.0 -> 1.5`
  - `abilities[0].cooldown: 6.0 -> 8.0`
  - `abilities[0].hits[0].scaling.const: 310.0 -> 260.0`
  - `abilities[0].rank: 6 -> 5`
  - `abilities[1].hits[0].scaling.const: 440.0 -> 380.0`
  - `abilities[1].rank: 6 -> 5`
  - `abilities[2].cc.duration: 0.35 -> 0.75`
  - `abilities[2].cooldown: 10.0 -> 12.0`
  - `abilities[2].hits[1].scaling.const: 0.22 -> 0.192`
  - `abilities[2].rank: 6 -> 5`
- Champion Jhin (changed)
  - `abilities[2].cc.amount: 0.35 -> 0.3`
  - `abilities[3].cc.amount: 0.8 -> 0.3`
- Champion K'Sante (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[1].cc.duration: 1.125 -> 0.5`
- Champion Kai'Sa (changed)
  - `abilities[3].attack_reset: true -> null`
- Champion Kalista (changed)
  - `abilities[1].cc.amount: 0.42 -> 0.3`
  - `abilities[2].cc.duration: 2.0 -> 0.75`
- Champion Karma (changed)
  - `abilities[0].cc.amount: 0.4 -> 0.3`
  - `abilities[3].cooldown: 34.0 -> 36.0`
  - `abilities[3].hits[0].scaling.const: 190.0 -> 140.0`
  - `abilities[3].hits[1].scaling.const: 310.0 -> 220.0`
  - `abilities[3].rank: 4 -> 3`
- Champion Karthus (changed)
  - `abilities[1].cc.amount: 0.4 -> 0.8`
  - `abilities[1].cc.duration: 5.0 -> 1.5`
  - `abilities[1].debuff: {"duration": 5.0, "mr_shred": 0.25} -> null`
- Champion Katarina (changed)
  - `abilities[2].attack_reset: true -> null`
  - `passives[0].hits[0].scaling.const: 240.0154 -> 223.7538`
- Champion Kayle (changed)
  - `abilities[0].debuff: {"duration": 4.0, "armor_shred": 0.15, "mr_shred": 0.15} -> null`
  - `abilities[2].attack_reset: true -> null`
- Champion Kayn (changed)
  - `abilities[1].cc.duration: 1.0 -> 0.75`
- Champion Kha'Zix (changed)
  - `passives[0].hits[0].scaling.const: 141.0 -> 134.0`
- Champion Kog'Maw (changed)
  - `abilities[0].debuff: {"duration": 4.0, "armor_shred": 0.27, "mr_shred": 0.27} -> null`
  - `abilities[2].cc.duration: 0.25 -> 1.5`
- Champion Lee Sin (changed)
  - `abilities[2].cc.amount: 0.375 -> 0.75`
- Champion Leona (changed)
  - `abilities[3].cc.duration: 1.75 -> 1.0`
- Champion Lillia (changed)
  - `abilities[2].cc.amount: 0.4 -> 0.3`
- Champion Lissandra (changed)
  - `abilities[0].cc.amount: 0.36 -> 0.3`
- Champion Locke (changed)
  - `abilities[3].cc.amount: 0.495 -> 0.3`
- Champion Lulu (changed)
  - `abilities[0].cc.amount: 0.4 -> 0.3`
- Champion Lux (changed)
  - `abilities[2].cc.duration: 1.0 -> 1.5`
  - `passives[0].hits[0].scaling.const: 200.0 -> 190.0`
- Champion Malphite (changed)
  - `abilities[0].cc.amount: 0.4 -> 0.3`
  - `abilities[1].attack_reset: true -> null`
- Champion Maokai (changed)
  - `abilities[2].cc.amount: 0.45 -> 0.3`
  - `abilities[3].cc.duration: 1.5 -> 0.75`
- Champion Master Yi (changed)
  - `abilities[1].attack_reset: true -> null`
- Champion Miss Fortune (changed)
  - `abilities[2].cc.amount: 0.4 -> 0.3`
- Champion Morgana (changed)
  - `abilities[3].cc.duration: 2.0 -> 1.5`
- Champion Naafiri (changed)
  - `abilities[3].cc.duration: 0.25 -> 1.5`
- Champion Nami (changed)
  - `abilities[2].cc.amount: 0.35 -> 0.3`
  - `abilities[3].cc.duration: 0.5 -> 0.75`
- Champion Nasus (changed)
  - `abilities[2].debuff: {"duration": 6.0, "armor_shred": 0.5} -> null`
- Champion Nautilus (changed)
  - `abilities[2].cc.amount: 0.25 -> 0.3`
- Champion Neeko (changed)
  - `abilities[2].cc.duration: 2.25 -> 1.5`
- Champion Nidalee (changed)
  - `abilities[3].rank: 4 -> 3`
- Champion Nilah (changed)
  - `abilities[2].attack_reset: true -> null`
- Champion Nocturne (changed)
  - `abilities[2].cc.duration: 2.25 -> 1.25`
- Champion Nunu & Willump (changed)
  - `abilities[3].cc.amount: 0.5 -> 0.3`
  - `abilities[3].cc.duration: 3.0 -> 1.5`
- Champion Olaf (changed)
  - `abilities[0].cc.amount: 0.5 -> 0.3`
  - `abilities[0].cc.duration: 2.0 -> 3.0`
  - `abilities[0].debuff: {"duration": 4.0, "armor_shred": 0.2} -> null`
- Champion Orianna (changed)
  - `abilities[1].cc.amount: 0.2 -> 0.3`
- Champion Pantheon (changed)
  - `abilities[3].cc.amount: 0.5 -> 0.3`
- Champion Poppy (changed)
  - `abilities[0].cc.amount: 0.32 -> 0.3`
  - `abilities[0].cc.duration: 0.5 -> 1.5`
  - `abilities[1].cc.amount: 0.25 -> 0.3`
- Champion Pyke (changed)
  - `abilities[2].cc.duration: 1.25 -> 1.0`
- Champion Quinn (changed)
  - `abilities[2].attack_reset: true -> null`
- Champion Rell (changed)
  - `abilities[1].attack_reset: true -> null`
- Champion Rengar (changed)
  - `abilities[1].hits[1].scaling.const: 220.0 -> 210.0`
  - `abilities[3].debuff: {"duration": 4.0, "armor_reduce": 25.0} -> null`
- Champion Riven (changed)
  - `abilities[0].recast_gap: 0.3125 -> null`
  - `abilities[0].recast_window: 4 -> null`
- Champion Ryze (changed)
  - `abilities[0].hits[0].scaling.ap: 1.1 -> 0.825`
  - `abilities[0].hits[0].scaling.bonus_mana: 0.04 -> 0.03`
  - `abilities[0].hits[0].scaling.const: 310.0 -> 232.5`
  - `abilities[1].cc.duration: 1.5 -> 1.25`
- Champion Samira (changed)
  - `abilities[2].attack_reset: true -> null`
- Champion Senna (changed)
  - `abilities[0].cc.amount: 0.15 -> 0.3`
- Champion Seraphine (changed)
  - `abilities[2].cc.amount: 0.99 -> 0.6`
- Champion Sett (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[2].attack_reset: false -> null`
  - `passives[0].hits[0].scaling.const: 90.0 -> 85.0`
- Champion Shyvana (changed)
  - `abilities[2].cc.duration: 2.0 -> 1.5`
  - `abilities[3].cc.duration: 0.75 -> 1.25`
- Champion Sion (changed)
  - `abilities[2].debuff: {"duration": 4.0, "armor_shred": 0.25} -> null`
  - `abilities[3].cc.duration: 1.25 -> 0.75`
- Champion Skarner (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[0].cc.amount: 0.4 -> 0.3`
  - `abilities[1].cc.amount: 0.2 -> 0.3`
- Champion Smolder (changed)
  - `abilities[1].cc.amount: 0.35 -> 0.3`
  - `abilities[3].cc.amount: 0.4 -> 0.3`
- Champion Sona (changed)
  - `abilities[2].cc.amount: 0.5 -> 0.3`
- Champion Swain (changed)
  - `abilities[1].cc.amount: 0.5 -> 0.3`
  - `abilities[3].cc.amount: 0.25 -> 0.3`
- Champion Sylas (changed)
  - `abilities[0].cc.amount: 0.35 -> 0.3`
  - `abilities[1].attack_reset: false -> null`
  - `abilities[2].attack_reset: true -> null`
  - `abilities[3].attack_reset: true -> null`
- Champion Tahm Kench (changed)
  - `abilities[3].cc.amount: null -> 0.3`
  - `abilities[3].cc.duration: 3.0 -> 1.5`
  - `abilities[3].cc.type: suppress -> slow`
- Champion Talon (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[1].cc.amount: 0.6 -> 0.3`
- Champion Thresh (changed)
  - `abilities[0].cc.duration: 1.5 -> 1.0`
  - `kit.stats.ap_l18: 70 -> 52`
  - `passives[0].hits[0].scaling.const: 119 -> 142`
- Champion Tristana (changed)
  - `abilities[1].cc.amount: 0.4 -> 0.3`
- Champion Trundle (changed)
  - `abilities[3].debuff: {"duration": 8.0, "armor_shred": 0.4, "mr_shred": 0.4, "upfront": 0.5, "ramp"... -> null`
- Champion Tryndamere (changed)
  - `abilities[1].cc.amount: 0.5 -> 0.3`
- Champion Twisted Fate (changed)
  - `abilities[1].attack_reset: true -> null`
- Champion Twitch (changed)
  - `abilities[1].cc.amount: 0.5 -> 0.3`
- Champion Udyr (changed)
  - `abilities[3].cc.amount: 0.21 -> 0.3`
  - `abilities[3].cc.duration: 2.0 -> 1.5`
- Champion Urgot (changed)
  - `abilities[0].cc.amount: 0.65 -> 0.3`
  - `abilities[1].cc.amount: 0.9 -> 0.3`
- Champion Varus (changed)
  - `abilities[0].cc: null -> {"type": "slow", "duration": 1.5, "amount": 0.3}`
  - `abilities[2].cc.amount: 0.5 -> 0.3`
- Champion Vel'Koz (changed)
  - `abilities[0].cc.amount: 0.35 -> 0.3`
  - `abilities[3].cc.amount: 0.2 -> 0.3`
- Champion Vex (changed)
  - `abilities[2].cc.amount: 0.5 -> 0.3`
- Champion Viego (changed)
  - `abilities[1].attack_reset: true -> null`
- Champion Vladimir (changed)
  - `abilities[1].cc.amount: 0.4 -> 0.3`
  - `abilities[2].cc.amount: 0.6 -> 0.3`
  - `abilities[2].geometry.radius: 600 -> 0.0`
  - `abilities[2].geometry.range: 0 -> 600.0`
  - `abilities[2].geometry.shape: circle -> line`
  - `abilities[3].debuff: {"duration": 4.0, "damage_taken": 0.1, "own_hits": true, "amp_true": false} -> null`
  - `kit.effects.ap_per_bonus_hp: 0.0333 -> null`
  - `kit.effects.hp_per_ap: 1.6 -> null`
- Champion Volibear (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[2].cc.amount: 0.4 -> 0.3`
  - `abilities[3].cc.amount: 0.25 -> 0.3`
  - `abilities[3].cc.duration: 1.0 -> 1.5`
- Champion Wukong (changed)
  - `abilities[0].debuff: {"duration": 3.0, "armor_shred": 0.3} -> null`
- Champion Xayah (changed)
  - `abilities[1].attack_reset: true -> null`
- Champion Xerath (changed)
  - `abilities[0].cc: null -> {"type": "slow", "duration": 1.5, "amount": 0.3}`
  - `abilities[1].cc.amount: 0.25 -> 0.3`
  - `abilities[2].cc.duration: 1.5 -> 2.25`
- Champion Xin Zhao (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[1].cc.amount: 0.5 -> 0.3`
- Champion Yorick (changed)
  - `abilities[2].debuff: {"duration": 4.0, "armor_shred": 0.25} -> null`
- Champion Yunara (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[2].attack_reset: true -> null`
  - `abilities[3].attack_reset: true -> null`
- Champion Yuumi (changed)
  - `abilities[0].cc.duration: 1.0 -> 1.5`
  - `abilities[0].cost: 75.0 -> 70.0`
  - `abilities[0].hits[0].scaling.const: 235.0 -> 200.0`
  - `abilities[0].hits[1].scaling.const: 355.0 -> 300.0`
  - `abilities[0].hits[2].scaling.const: 20.0 -> 18.0`
  - `abilities[0].rank: 6 -> 5`
  - `abilities[2].cc.amount: 0.1 -> 0.3`
- Champion Zaahen (changed)
  - `abilities[0].attack_reset: true -> null`
- Champion Zac (changed)
  - `abilities[0].attack_reset: true -> null`
  - `abilities[3].cc.duration: 1.0 -> 0.75`
- Champion Zed (changed)
  - `abilities[2].cc.amount: 0.4 -> 0.3`
- Champion Zeri (changed)
  - `abilities[1].cc.amount: 0.5 -> 0.3`
  - `abilities[2].attack_reset: true -> null`
- Champion Ziggs (changed)
  - `abilities[2].cc.amount: 0.5 -> 0.3`
- Champion Zilean (changed)
  - `abilities[2].cc.amount: 0.9 -> 0.3`
- Champion Zoe (changed)
  - `abilities[2].cc.duration: 2.25 -> 1.5`
- Augment Arcane Axiom (changed, no simulator effect)
  - `effects: {"kill_refund_r_l1": 0.15, "kill_refund_r_l18": 0.3} -> null`
- Augment Blue Barrier (changed, no simulator effect)
  - `effects: {"mana_shield_l1": 2, "mana_shield_l18": 4.5, "mana_shield_cap_l1": 300, "man... -> null`
- Augment Ethereal Weapon (changed)
  - `effects.trig_cd: 1 -> 1.5`
- Augment Mad Scientist (changed, no simulator effect)
  - `effects: {"mad_scientist": 1, "mad_ap_amp": 0.3, "mad_ad_amp": 0.3, "mad_hp_pct": 0.2,... -> null`
- Augment Mercy's Strike (changed, no simulator effect)
  - `effects: {"cast_empower_max_hp": 0.025, "cast_empower_max_hp_per_hsp": 0.2} -> null`
  - `spell_bind: any -> null`
- Augment One Hit Wonder (changed, no simulator effect)
  - `effects: {"spell_no_haste": 1, "spell_amp_per_ah": 0.0075} -> null`
  - `spell_bind: any -> null`
- Augment RISE (changed, no simulator effect)
  - `effects: {"rise_recasts": 2, "rise_window": 3, "rise_amp": 0.25, "rise_duration": 5} -> null`
- Augment Steadfaster Presence (changed)
  - `effects.bonus_armor_pct: null -> 0.16`
  - `effects.bonus_mr_pct: null -> 0.16`
  - `effects.bonus_resist_pct: 0.16 -> null`
  - `effects.low_resist_pct: 0.32 -> null`
  - `effects.low_resist_threshold: 0.4 -> null`
- Augment Surge Field (new, no simulator effect)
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
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Aatrox | -17.06% DPS | yes | berserkers, axiom_arc, black_cleaver, hubris, profane_hydra, seryldas | gluttonous, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Akali | -0.12% DPS | yes | berserkers, infinity_edge, lord_dominiks, seryldas, stormrazor, yuntal | berserkers, infinity_edge, lord_dominiks, seryldas, stormrazor, yuntal |
| Akshan | +0.64% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Ambessa | -8.89% DPS | yes | berserkers, axiom_arc, black_cleaver, botrk, profane_hydra, seryldas | berserkers, black_cleaver, botrk, hubris, seryldas, umbral_glaive |
| Aurora | +1.74% DPS | yes | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Azir | -0.11% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Brand | +0.37% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Braum | -0.08% DPS | no | sorcerers, dusk_and_dawn, liandrys, nashors, rageblade, wits_end | sorcerers, dusk_and_dawn, liandrys, nashors, rageblade, wits_end |
| Briar | -3.06% DPS | yes | berserkers, botrk, collector, kraken, profane_hydra, seryldas | berserkers, botrk, collector, rageblade, seryldas, terminus |
| Camille | -0.02% DPS | no | berserkers, black_cleaver, botrk, hubris, navori, seryldas | berserkers, essence_reaver, hubris, kraken, navori, seryldas |
| Cho'Gath | +0.15% DPS | no | sorcerers, horizon_focus, lich_bane, rabadons, shadowflame, void_staff | sorcerers, horizon_focus, lich_bane, rabadons, shadowflame, void_staff |
| Corki | +0.03% DPS | yes | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Dr. Mundo | -10.17% DPS | yes | ionian, atmas, black_cleaver, endless_hunger, heartsteel, trinity | ionian, atmas, black_cleaver, heartsteel, shojin, trinity |
| Ekko | +0.10% DPS | no | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Elise | -0.01% DPS | no | sorcerers, blackfire, liandrys, lich_bane, nashors, rabadons | sorcerers, blackfire, liandrys, lich_bane, nashors, rabadons |
| Evelynn | -5.18% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Fizz | -1.08% DPS | no | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff |
| Garen | -8.91% DPS | yes | gluttonous, black_cleaver, botrk, hubris, profane_hydra, seryldas | gluttonous, black_cleaver, botrk, collector, profane_hydra, seryldas |
| Gnar | +0.28% DPS | no | berserkers, botrk, kraken, navori, rageblade, terminus | berserkers, botrk, kraken, navori, rageblade, terminus |
| Gragas | -1.25% DPS | yes | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff |
| Graves | -0.06% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Gwen | +0.28% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Hwei | -0.16% DPS | no | sorcerers, blackfire, liandrys, rabadons, stormsurge, void_staff | sorcerers, blackfire, liandrys, lich_bane, ludens, void_staff |
| Illaoi | +0.90% DPS | no | berserkers, black_cleaver, hubris, profane_hydra, seryldas, umbral_glaive | swiftness, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Ivern | -0.48% DPS | no | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Janna | +0.05% DPS | no | sorcerers, blackfire, liandrys, lich_bane, ludens, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Jarvan IV | -2.77% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Jayce | -8.16% DPS | no | berserkers, botrk, collector, essence_reaver, navori, seryldas | berserkers, botrk, essence_reaver, kraken, navori, seryldas |
| Jhin | +0.10% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, infinity_edge, lord_dominiks, profane_hydra, seryldas, yuntal |
| K'Sante | -0.53% DPS | no | plated, black_cleaver, eclipse, hexplate, ravenous, trinity | plated, black_cleaver, eclipse, hexplate, ravenous, trinity |
| Kai'Sa | -0.09% DPS | no | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal |
| Kalista | -0.31% DPS | no | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal | berserkers, botrk, infinity_edge, lord_dominiks, seryldas, yuntal |
| Karma | +0.00% DPS | yes | sorcerers, lich_bane, nashors, rabadons, stormsurge, void_staff | sorcerers, lich_bane, ludens, nashors, rabadons, void_staff |
| Karthus | +3.22% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Katarina | -2.83% DPS | yes | sorcerers, dusk_and_dawn, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Kayle | -0.84% DPS | no | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal |
| Kayn | +0.00% DPS | no | berserkers, botrk, collector, kraken, profane_hydra, seryldas | berserkers, botrk, collector, kraken, profane_hydra, seryldas |
| Kha'Zix | -0.09% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Kog'Maw | -1.34% DPS | yes | berserkers, dusk_and_dawn, malignance, nashors, rageblade, void_staff | berserkers, nashors, rageblade, shadowflame, terminus, void_staff |
| Lee Sin | +0.37% DPS | no | berserkers, botrk, kraken, rageblade, seryldas, terminus | berserkers, botrk, kraken, rageblade, seryldas, terminus |
| Leona | +0.04% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Lillia | +0.22% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Lissandra | -0.12% DPS | no | sorcerers, lich_bane, nashors, rabadons, stormsurge, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Locke | +0.33% DPS | no | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff |
| Lulu | -0.20% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |
| Lux | -0.32% DPS | yes | ionian, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Malphite | -0.24% DPS | no | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff |
| Maokai | +1.64% DPS | no | sorcerers, lich_bane, nashors, rabadons, rageblade, void_staff | sorcerers, lich_bane, nashors, rabadons, stormsurge, void_staff |
| Master Yi | -0.03% DPS | no | berserkers, botrk, kraken, rageblade, terminus, wits_end | berserkers, botrk, kraken, rageblade, terminus, wits_end |
| Miss Fortune | -0.01% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Morgana | -0.23% DPS | no | sorcerers, lich_bane, nashors, rabadons, stormsurge, void_staff | sorcerers, lich_bane, nashors, rabadons, stormsurge, void_staff |
| Naafiri | -7.49% DPS | yes | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Nami | -0.01% DPS | no | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff | sorcerers, blackfire, liandrys, ludens, shadowflame, void_staff |
| Nasus | -7.60% DPS | yes | berserkers, botrk, hubris, kraken, navori, seryldas | sorcerers, black_cleaver, botrk, collector, kraken, seryldas |
| Nautilus | +0.27% DPS | no | sorcerers, blackfire, lich_bane, nashors, rabadons, void_staff | sorcerers, blackfire, lich_bane, nashors, rabadons, void_staff |
| Neeko | +0.11% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Nidalee | -0.02% DPS | no | ionian, hexoptics, infinity_edge, lord_dominiks, trinity, yuntal | ionian, hexoptics, infinity_edge, lord_dominiks, trinity, yuntal |
| Nilah | -0.25% DPS | no | berserkers, botrk, kraken, rageblade, terminus, wits_end | berserkers, botrk, kraken, rageblade, terminus, wits_end |
| Nocturne | +0.13% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Nunu & Willump | +0.10% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |
| Olaf | -0.77% DPS | no | berserkers, botrk, collector, kraken, seryldas, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Orianna | -0.09% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |
| Pantheon | +0.20% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Poppy | +0.05% DPS | no | ionian, black_cleaver, eclipse, ravenous, shojin, trinity | ionian, black_cleaver, eclipse, ravenous, shojin, trinity |
| Pyke | +0.07% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Quinn | -0.63% DPS | no | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Rell | -4.53% DPS | yes | sorcerers, nashors, rabadons, shadowflame, stormsurge, void_staff | sorcerers, nashors, rabadons, rageblade, shadowflame, void_staff |
| Rengar | -0.30% DPS | no | berserkers, fiendhunter_bolts, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, essence_reaver, infinity_edge, lord_dominiks, seryldas, yuntal |
| Riven | -14.27% DPS | yes | berserkers, axiom_arc, black_cleaver, essence_reaver, profane_hydra, seryldas | berserkers, axiom_arc, collector, hubris, profane_hydra, seryldas |
| Ryze | -10.64% DPS | yes | sorcerers, lich_bane, ludens, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Samira | -0.87% DPS | yes | berserkers, axiom_arc, hubris, lord_dominiks, profane_hydra, seryldas | berserkers, essence_reaver, infinity_edge, lord_dominiks, seryldas, yuntal |
| Senna | -0.41% DPS | no | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal |
| Seraphine | -1.87% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, ludens, void_staff |
| Sett | -14.89% DPS | yes | gluttonous, axiom_arc, black_cleaver, eclipse, profane_hydra, seryldas | berserkers, axiom_arc, black_cleaver, hubris, profane_hydra, seryldas |
| Shyvana | +0.08% DPS | no | berserkers, botrk, endless_hunger, essence_reaver, hubris, seryldas | berserkers, black_cleaver, botrk, endless_hunger, seryldas, shojin |
| Sion | -2.47% DPS | no | ionian, atmas, black_cleaver, eclipse, titanic, trinity | ionian, black_cleaver, eclipse, hullbreaker, titanic, trinity |
| Skarner | -0.61% DPS | no | sorcerers, black_cleaver, blackfire, liandrys, shojin, trinity | ionian, black_cleaver, blackfire, liandrys, shojin, trinity |
| Smolder | +0.17% DPS | no | berserkers, collector, essence_reaver, infinity_edge, lord_dominiks, seryldas | berserkers, collector, essence_reaver, infinity_edge, lord_dominiks, seryldas |
| Sona | -0.03% DPS | no | sorcerers, dusk_and_dawn, gunblade, nashors, rageblade, wits_end | sorcerers, dusk_and_dawn, gunblade, nashors, rageblade, wits_end |
| Swain | -0.08% DPS | yes | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Sylas | -0.37% DPS | no | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff | sorcerers, blackfire, lich_bane, rabadons, shadowflame, void_staff |
| Tahm Kench | -0.06% DPS | no | sorcerers, nashors, rabadons, shadowflame, stormsurge, void_staff | sorcerers, nashors, rabadons, shadowflame, stormsurge, void_staff |
| Talon | +0.16% DPS | no | berserkers, essence_reaver, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, essence_reaver, infinity_edge, lord_dominiks, seryldas, yuntal |
| Thresh | -0.33% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Tristana | +0.13% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Trundle | -0.39% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, essence_reaver, kraken, seryldas |
| Tryndamere | +0.11% DPS | no | berserkers, botrk, collector, kraken, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Twisted Fate | -4.77% DPS | yes | sorcerers, blackfire, liandrys, lich_bane, nashors, void_staff | berserkers, collector, hexoptics, infinity_edge, lord_dominiks, yuntal |
| Twitch | +0.03% DPS | no | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal |
| Udyr | +0.00% DPS | no | berserkers, botrk, collector, essence_reaver, navori, seryldas | berserkers, botrk, collector, essence_reaver, navori, seryldas |
| Urgot | -0.34% DPS | no | berserkers, black_cleaver, botrk, collector, profane_hydra, seryldas | berserkers, botrk, collector, kraken, profane_hydra, seryldas |
| Varus | +0.59% DPS | no | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Veigar | -0.04% DPS | no | sorcerers, blackfire, cryptbloom, liandrys, lich_bane, rabadons | sorcerers, blackfire, cryptbloom, liandrys, lich_bane, rabadons |
| Vel'Koz | +0.22% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Vex | +0.13% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Viego | -0.43% DPS | no | berserkers, botrk, collector, manamune, seryldas, terminus | berserkers, botrk, collector, manamune, seryldas, terminus |
| Vladimir | -14.10% DPS | no | sorcerers, blackfire, horizon_focus, liandrys, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Volibear | +0.28% DPS | no | gluttonous, botrk, kraken, rageblade, seryldas, terminus | gluttonous, botrk, kraken, rageblade, seryldas, terminus |
| Wukong | -4.54% DPS | yes | berserkers, botrk, kraken, navori, rageblade, terminus | berserkers, botrk, kraken, navori, rageblade, seryldas |
| Xayah | -0.16% DPS | no | berserkers, essence_reaver, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, botrk, collector, infinity_edge, lord_dominiks, yuntal |
| Xerath | -0.19% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Xin Zhao | -0.48% DPS | no | berserkers, botrk, navori, rageblade, seryldas, terminus | berserkers, black_cleaver, botrk, kraken, navori, seryldas |
| Yorick | -1.89% DPS | no | berserkers, botrk, kraken, rageblade, seryldas, terminus | berserkers, botrk, kraken, rageblade, seryldas, terminus |
| Yunara | -1.28% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, stormrazor, yuntal | berserkers, botrk, infinity_edge, lord_dominiks, stormrazor, yuntal |
| Yuumi | -4.35% DPS | no | sorcerers, blackfire, liandrys, shadowflame, stormsurge, void_staff | sorcerers, blackfire, cryptbloom, liandrys, ludens, stormsurge |
| Zaahen | -1.74% DPS | no | berserkers, botrk, collector, kraken, navori, seryldas | berserkers, botrk, collector, kraken, seryldas, terminus |
| Zac | +0.10% DPS | no | sorcerers, lich_bane, rabadons, shadowflame, stormsurge, void_staff | sorcerers, lich_bane, rabadons, shadowflame, stormsurge, void_staff |
| Zed | -0.07% DPS | no | berserkers, infinity_edge, lord_dominiks, profane_hydra, seryldas, yuntal | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal |
| Zeri | -1.90% DPS | no | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal | berserkers, botrk, infinity_edge, kraken, lord_dominiks, yuntal |
| Ziggs | +0.35% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Zilean | -0.21% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Zoe | -0.23% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Aatrox | Mortal Reminder | 1st past 150 | 1st past 200 | yes |
| Aatrox | Lord Dominik's Regards | 1st past 120 | 1st past 150 | yes |
| Aatrox | Black Cleaver | 1st past 40, 3rd past 80 | 1st past 60 | yes |
| Aatrox | Serylda's Grudge | 1st past 50 | 1st past 50 | no |
| Akali | Void Staff | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Akali | Cryptbloom | 2nd past 110, 3rd past 100, 4th past 70 | 2nd past 110, 3rd past 100, 4th past 70 | no |
| Akshan | Mortal Reminder | 1st past 90, 2nd past 170 | 1st past 90, 2nd past 170 | no |
| Akshan | Terminus | 1st past 40, 2nd past 130 | 1st past 50, 2nd past 130 | yes |
| Ambessa | Mortal Reminder | 1st past 100, 2nd past 70 | 1st past 110, 2nd past 70 | yes |
| Ambessa | Lord Dominik's Regards | 1st past 80 | 1st past 90 | yes |
| Ambessa | Black Cleaver | 1st past 50 | 1st past 60 | yes |
| Ambessa | Serylda's Grudge | 1st past 60 | 1st past 60 | no |
| Aurora | Void Staff | 1st past 180, 2nd past 70, 3rd past 60 | 1st past 50, 2nd past 70, 3rd past 60 | yes |
| Aurora | Cryptbloom | 2nd past 60, 3rd past 60 | 1st past 100, 2nd past 60 | yes |
| Azir | Void Staff | 1st past 70, 3rd past 70 | 1st past 70, 3rd past 70 | no |
| Azir | Cryptbloom | 1st past 210, 3rd past 120, 4th past 80 | 1st past 210, 3rd past 120, 4th past 80 | no |
| Azir | Terminus | none | none | no |
| Brand | Void Staff | 2nd past 180 | 2nd past 180 | no |
| Brand | Cryptbloom | none | none | no |
| Brand | Bloodletter's Curse | none | none | no |
| Briar | Mortal Reminder | 1st past 130, 2nd past 90, 3rd past 120 | 1st past 120, 2nd past 80, 3rd past 80 | yes |
| Briar | Lord Dominik's Regards | 1st past 100, 2nd past 60, 3rd past 80 | 1st past 100, 2nd past 60 | yes |
| Briar | Black Cleaver | 3rd past 90 | 1st past 40 | yes |
| Camille | Mortal Reminder | 1st past 240, 2nd past 90 | 1st past 240, 2nd past 90 | no |
| Camille | Lord Dominik's Regards | 1st past 150, 2nd past 60 | 1st past 150, 2nd past 60 | no |
| Corki | Mortal Reminder | none | none | no |
| Corki | Serylda's Grudge | 1st past 160, 2nd past 140, 4th past 180 | 1st past 150, 2nd past 150, 4th past 160 | yes |
| Ekko | Void Staff | 2nd past 70, 3rd past 70 | 2nd past 70, 3rd past 70 | no |
| Ekko | Cryptbloom | 1st past 60, 2nd past 120, 3rd past 90 | 1st past 60, 2nd past 120, 3rd past 90 | no |
| Elise | Void Staff | 2nd past 70, 3rd past 200, 4th past 70 | 2nd past 70, 3rd past 200, 4th past 70 | no |
| Elise | Cryptbloom | none | none | no |
| Evelynn | Void Staff | 1st past 80, 2nd past 80, 3rd past 100 | 1st past 50, 2nd past 70, 3rd past 70 | yes |
| Fizz | Void Staff | 2nd past 70, 3rd past 80 | 2nd past 70, 3rd past 80 | no |
| Fizz | Cryptbloom | 1st past 50, 2nd past 180, 3rd past 210 | 1st past 60, 2nd past 150, 3rd past 200 | yes |
| Garen | Mortal Reminder | none | 3rd past 230 | yes |
| Garen | Lord Dominik's Regards | 3rd past 130 | 3rd past 110 | yes |
| Garen | Black Cleaver | 3rd past 160 | 3rd past 190 | yes |
| Garen | Serylda's Grudge | 3rd past 130 | 3rd past 130 | no |
| Gnar | Lord Dominik's Regards | none | none | no |
| Gnar | Black Cleaver | none | none | no |
| Gnar | Void Staff | 5th past 80 | 5th past 80 | no |
| Gnar | Terminus | none | none | no |
| Gragas | Void Staff | 1st past 200, 2nd past 70 | 1st past 200, 2nd past 70 | no |
| Gragas | Cryptbloom | 2nd past 60 | 2nd past 60 | no |
| Graves | Mortal Reminder | 1st past 90, 2nd past 160 | 1st past 90, 2nd past 160 | no |
| Graves | Serylda's Grudge | 1st past 100, 2nd past 110 | 1st past 100, 2nd past 110 | no |
| Gwen | Void Staff | 1st past 80, 3rd past 90, 5th past 140 | 1st past 80, 3rd past 90, 5th past 140 | no |
| Gwen | Bloodletter's Curse | 4th past 80 | 4th past 80 | no |
| Hwei | Void Staff | none | none | no |
| Hwei | Cryptbloom | none | none | no |
| Hwei | Bloodletter's Curse | none | none | no |
| Illaoi | Lord Dominik's Regards | none | none | no |
| Illaoi | Black Cleaver | none | none | no |
| Janna | Void Staff | 4th past 90 | 4th past 90 | no |
| Janna | Cryptbloom | 4th past 90 | 4th past 90 | no |
| Jayce | Mortal Reminder | 1st past 210 | 1st past 150 | yes |
| Jayce | Lord Dominik's Regards | 1st past 140 | 1st past 110 | yes |
| Jayce | Black Cleaver | 1st past 60, 4th past 200 | 1st past 80, 4th past 140 | yes |
| Jhin | Mortal Reminder | 1st past 70, 2nd past 120 | 1st past 70, 2nd past 120 | no |
| Jhin | Serylda's Grudge | 1st past 60, 2nd past 90 | 1st past 60, 2nd past 90 | no |
| Kalista | Mortal Reminder | 2nd past 90, 4th past 120 | 2nd past 90, 4th past 120 | no |
| Kalista | Lord Dominik's Regards | none | none | no |
| Karma | Void Staff | 1st past 110, 2nd past 70, 4th past 70 | 1st past 130, 2nd past 70 | yes |
| Karma | Cryptbloom | 2nd past 80, 3rd past 70, 4th past 100 | 2nd past 80, 3rd past 70 | yes |
| Karthus | Void Staff | 1st past 150, 3rd past 70 | 1st past 70, 3rd past 60 | yes |
| Karthus | Cryptbloom | 3rd past 80 | 1st past 170, 3rd past 70 | yes |
| Karthus | Bloodletter's Curse | 3rd past 130, 4th past 130 | 3rd past 130, 4th past 140 | yes |
| Katarina | Lord Dominik's Regards | 2nd past 130 | 2nd past 140 | yes |
| Katarina | Void Staff | 5th past 90 | none | yes |
| Kayle | Mortal Reminder | none | none | no |
| Kayle | Lord Dominik's Regards | none | none | no |
| Kayle | Void Staff | 3rd past 130, 4th past 80 | 3rd past 110, 4th past 70 | yes |
| Kayle | Terminus | none | none | no |
| Kayn | Mortal Reminder | 1st past 90 | 1st past 90 | no |
| Kayn | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Kayn | Black Cleaver | 1st past 150 | 1st past 150 | no |
| Kayn | Serylda's Grudge | 1st past 80 | 1st past 80 | no |
| Lillia | Void Staff | 2nd past 50, 5th past 90 | 2nd past 50, 5th past 90 | no |
| Lillia | Cryptbloom | 2nd past 90, 5th past 100 | 2nd past 90, 5th past 100 | no |
| Lillia | Bloodletter's Curse | 2nd past 210, 3rd past 60 | 2nd past 210, 3rd past 60 | no |
| Lissandra | Void Staff | 2nd past 70, 3rd past 60 | 2nd past 70, 3rd past 60 | no |
| Lissandra | Cryptbloom | 2nd past 70, 3rd past 70 | 2nd past 70, 3rd past 70 | no |
| Locke | Void Staff | 1st past 60, 2nd past 70, 3rd past 90 | 1st past 60, 2nd past 70, 3rd past 90 | no |
| Locke | Cryptbloom | 2nd past 120, 3rd past 60 | 2nd past 120, 3rd past 60 | no |
| Lux | Void Staff | 2nd past 70 | 2nd past 70 | no |
| Lux | Cryptbloom | none | none | no |
| Malphite | Void Staff | none | none | no |
| Malphite | Cryptbloom | none | none | no |
| Maokai | Void Staff | 4th past 100, 5th past 100 | 4th past 100, 5th past 100 | no |
| Maokai | Cryptbloom | 4th past 70, 5th past 80 | 4th past 70, 5th past 80 | no |
| Maokai | Bloodletter's Curse | 4th past 110, 5th past 110 | 4th past 110, 5th past 110 | no |
| Morgana | Void Staff | 3rd past 60 | 3rd past 60 | no |
| Morgana | Cryptbloom | 2nd past 50 | 2nd past 50 | no |
| Morgana | Bloodletter's Curse | 2nd past 120, 3rd past 100, 5th past 80 | 2nd past 120, 3rd past 100, 5th past 80 | no |
| Naafiri | Mortal Reminder | 1st past 80, 2nd past 80 | 1st past 80, 2nd past 80 | no |
| Naafiri | Lord Dominik's Regards | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Naafiri | Black Cleaver | 1st past 110, 2nd past 90 | 1st past 110, 2nd past 90 | no |
| Naafiri | Serylda's Grudge | 1st past 80, 2nd past 80 | 1st past 80, 2nd past 80 | no |
| Nami | Void Staff | none | none | no |
| Nami | Cryptbloom | none | none | no |
| Nasus | Mortal Reminder | 6th past 170 | 5th past 190 | yes |
| Nasus | Lord Dominik's Regards | 4th past 120 | none | yes |
| Nasus | Void Staff | 2nd past 110 | 2nd past 100 | yes |
| Nasus | Cryptbloom | none | 1st past 160, 2nd past 50 | yes |
| Nasus | Bloodletter's Curse | 2nd past 200 | none | yes |
| Nautilus | Void Staff | none | none | no |
| Neeko | Void Staff | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Neeko | Cryptbloom | 2nd past 70 | 2nd past 70 | no |
| Nidalee | Void Staff | 1st past 60, 2nd past 70 | 1st past 60, 2nd past 70 | no |
| Nidalee | Cryptbloom | 1st past 110 | 1st past 110 | no |
| Nilah | Mortal Reminder | 1st past 110 | 1st past 110 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Serylda's Grudge | 1st past 80, 2nd past 70, 3rd past 80, 4th past 110 | 1st past 80, 2nd past 70, 3rd past 80, 4th past 110 | no |
| Olaf | Mortal Reminder | none | none | no |
| Olaf | Lord Dominik's Regards | none | none | no |
| Olaf | Black Cleaver | 4th past 220 | 4th past 180 | yes |
| Orianna | Void Staff | 2nd past 70, 3rd past 60 | 2nd past 70, 3rd past 60 | no |
| Orianna | Cryptbloom | 2nd past 70, 3rd past 60 | 2nd past 70, 3rd past 60 | no |
| Pantheon | Mortal Reminder | 4th past 110 | 4th past 110 | no |
| Pantheon | Lord Dominik's Regards | none | none | no |
| Pantheon | Black Cleaver | none | none | no |
| Pantheon | Serylda's Grudge | none | none | no |
| Pyke | Mortal Reminder | 1st past 90, 2nd past 80 | 1st past 90, 2nd past 80 | no |
| Pyke | Lord Dominik's Regards | 1st past 80, 2nd past 60 | 1st past 80, 2nd past 60 | no |
| Pyke | Serylda's Grudge | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Quinn | Mortal Reminder | 1st past 100 | 1st past 100 | no |
| Rengar | Mortal Reminder | 1st past 130, 2nd past 70, 3rd past 110 | 1st past 120, 2nd past 70, 3rd past 110 | yes |
| Rengar | Lord Dominik's Regards | 1st past 110, 2nd past 60 | 1st past 100 | yes |
| Rengar | Cryptbloom | none | none | no |
| Rengar | Serylda's Grudge | 1st past 70 | 1st past 70 | no |
| Riven | Mortal Reminder | 1st past 120 | 1st past 80, 4th past 110 | yes |
| Riven | Lord Dominik's Regards | 1st past 100 | 1st past 70 | yes |
| Riven | Black Cleaver | 1st past 90 | 1st past 100, 6th past 140 | yes |
| Riven | Serylda's Grudge | 1st past 70 | 1st past 70 | no |
| Ryze | Void Staff | 2nd past 80, 3rd past 80 | 2nd past 90, 3rd past 80 | yes |
| Ryze | Cryptbloom | 2nd past 80, 3rd past 60 | 2nd past 90, 3rd past 60 | yes |
| Samira | Mortal Reminder | 1st past 90, 2nd past 170 | 1st past 90, 2nd past 160 | yes |
| Senna | Mortal Reminder | 1st past 100, 2nd past 230 | 1st past 100, 2nd past 230 | no |
| Senna | Black Cleaver | 1st past 130, 5th past 180 | 1st past 130, 5th past 180 | no |
| Senna | Terminus | 1st past 30, 2nd past 80 | 1st past 30, 2nd past 80 | no |
| Senna | Serylda's Grudge | 1st past 70, 2nd past 120, 5th past 130 | 1st past 70, 2nd past 120, 5th past 130 | no |
| Seraphine | Void Staff | 2nd past 60 | 2nd past 60 | no |
| Seraphine | Cryptbloom | 2nd past 50 | 2nd past 50 | no |
| Seraphine | Bloodletter's Curse | 2nd past 110, 4th past 130 | 2nd past 110, 4th past 130 | no |
| Sett | Mortal Reminder | 4th past 100 | none | yes |
| Sett | Lord Dominik's Regards | none | none | no |
| Sett | Black Cleaver | none | none | no |
| Sett | Serylda's Grudge | none | none | no |
| Shyvana | Void Staff | 5th past 80 | 5th past 80 | no |
| Shyvana | Cryptbloom | none | none | no |
| Shyvana | Bloodletter's Curse | none | none | no |
| Sion | Mortal Reminder | 5th past 130 | none | yes |
| Sion | Lord Dominik's Regards | none | none | no |
| Smolder | Mortal Reminder | 1st past 200, 2nd past 250 | 1st past 200, 2nd past 250 | no |
| Smolder | Black Cleaver | 2nd past 170 | 2nd past 170 | no |
| Smolder | Serylda's Grudge | 1st past 110, 2nd past 120 | 1st past 110, 2nd past 120 | no |
| Sona | Void Staff | 5th past 90 | 5th past 90 | no |
| Sona | Cryptbloom | 5th past 200 | 5th past 200 | no |
| Swain | Void Staff | none | none | no |
| Swain | Bloodletter's Curse | 4th past 140 | 4th past 140 | no |
| Sylas | Lord Dominik's Regards | 5th past 120 | 5th past 120 | no |
| Sylas | Void Staff | 1st past 40, 2nd past 70, 3rd past 80, 4th past 80 | 2nd past 70, 3rd past 80 | yes |
| Sylas | Cryptbloom | 1st past 80 | 1st past 80 | no |
| Sylas | Bloodletter's Curse | 1st past 150, 2nd past 70 | 1st past 150, 2nd past 80 | yes |
| Talon | Mortal Reminder | 1st past 70 | 1st past 70, 2nd past 70 | yes |
| Talon | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Talon | Black Cleaver | 1st past 180, 2nd past 100, 3rd past 80 | 1st past 200, 2nd past 100 | yes |
| Talon | Serylda's Grudge | 1st past 120, 2nd past 80 | 1st past 120, 2nd past 90 | yes |
| Thresh | Lord Dominik's Regards | none | none | no |
| Thresh | Void Staff | 4th past 110 | 4th past 110 | no |
| Tristana | Mortal Reminder | 1st past 150 | 1st past 150 | no |
| Tristana | Terminus | 1st past 30, 2nd past 80, 5th past 220 | 1st past 30, 2nd past 80, 5th past 220 | no |
| Trundle | Mortal Reminder | none | 4th past 250 | yes |
| Trundle | Lord Dominik's Regards | 4th past 100 | 4th past 110 | yes |
| Trundle | Black Cleaver | 5th past 200 | 5th past 210 | yes |
| Trundle | Void Staff | none | none | no |
| Trundle | Cryptbloom | 4th past 70 | 6th past 150 | yes |
| Trundle | Terminus | 4th past 180 | 4th past 140 | yes |
| Trundle | Bloodletter's Curse | none | none | no |
| Tryndamere | Mortal Reminder | 1st past 50, 2nd past 80, 3rd past 200 | 1st past 50, 2nd past 80, 3rd past 200 | no |
| Tryndamere | Lord Dominik's Regards | 1st past 50, 2nd past 60, 3rd past 100 | 1st past 50, 2nd past 60, 3rd past 100 | no |
| Tryndamere | Black Cleaver | 1st past 100, 2nd past 220 | 1st past 100, 2nd past 220 | no |
| Tryndamere | Cryptbloom | none | none | no |
| Tryndamere | Terminus | 3rd past 140 | 3rd past 140 | no |
| Twitch | Mortal Reminder | 1st past 120, 6th past 160 | 1st past 120, 6th past 160 | no |
| Twitch | Lord Dominik's Regards | 1st past 100, 3rd past 190 | 1st past 100, 3rd past 190 | no |
| Twitch | Void Staff | none | none | no |
| Twitch | Cryptbloom | none | none | no |
| Twitch | Terminus | 3rd past 120 | 3rd past 120 | no |
| Udyr | Mortal Reminder | 5th past 250 | 5th past 250 | no |
| Udyr | Lord Dominik's Regards | none | none | no |
| Udyr | Void Staff | 2nd past 80, 3rd past 80, 4th past 210 | 2nd past 80, 3rd past 80, 4th past 210 | no |
| Udyr | Cryptbloom | 1st past 140, 2nd past 130, 4th past 100 | 1st past 140, 2nd past 130, 4th past 100 | no |
| Udyr | Bloodletter's Curse | 2nd past 180, 3rd past 130 | 2nd past 180, 3rd past 130 | no |
| Urgot | Black Cleaver | none | none | no |
| Varus | Mortal Reminder | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| Varus | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Varus | Void Staff | 6th past 90 | 6th past 90 | no |
| Varus | Cryptbloom | 5th past 80, 6th past 150 | 5th past 80, 6th past 150 | no |
| Varus | Terminus | 1st past 40 | 1st past 40 | no |
| Varus | Serylda's Grudge | 1st past 90, 2nd past 70, 6th past 140 | 1st past 90, 2nd past 70, 6th past 140 | no |
| Vex | Void Staff | 2nd past 70 | 2nd past 70 | no |
| Vex | Cryptbloom | 2nd past 60 | 2nd past 60 | no |
| Viego | Mortal Reminder | none | none | no |
| Vladimir | Void Staff | 1st past 70, 2nd past 90, 3rd past 60, 4th past 70 | 1st past 70, 2nd past 80, 4th past 70 | yes |
| Vladimir | Cryptbloom | 1st past 40 | none | yes |
| Vladimir | Bloodletter's Curse | 1st past 40 | 1st past 50 | yes |
| Volibear | Void Staff | 4th past 80, 5th past 90 | 3rd past 60, 4th past 80, 5th past 90 | yes |
| Volibear | Cryptbloom | 3rd past 80, 4th past 110, 5th past 190 | 3rd past 70, 4th past 100, 5th past 180 | yes |
| Volibear | Terminus | 1st past 70 | 1st past 70 | no |
| Xayah | Mortal Reminder | 1st past 220, 3rd past 240 | 1st past 210, 3rd past 240 | yes |
| Xayah | Lord Dominik's Regards | 1st past 150, 3rd past 110 | 1st past 140, 3rd past 110 | yes |
| Xayah | Terminus | 1st past 140, 3rd past 150, 4th past 100 | 1st past 130, 3rd past 160 | yes |
| Xerath | Void Staff | 2nd past 70, 3rd past 60 | 2nd past 70, 3rd past 60 | no |
| Xerath | Cryptbloom | 2nd past 70, 3rd past 60 | 2nd past 70, 3rd past 60 | no |
| Yorick | Serylda's Grudge | none | none | no |
| Yunara | Mortal Reminder | none | none | no |
| Yunara | Lord Dominik's Regards | none | none | no |
| Yunara | Terminus | 3rd past 240 | 1st past 210, 3rd past 220 | yes |
| Yuumi | Void Staff | none | 4th past 70 | yes |
| Yuumi | Cryptbloom | none | 4th past 70 | yes |
| Zaahen | Mortal Reminder | 1st past 130 | 1st past 110 | yes |
| Zaahen | Lord Dominik's Regards | 1st past 110 | 1st past 90 | yes |
| Zaahen | Black Cleaver | 1st past 110 | 1st past 120, 5th past 120 | yes |
| Zac | Void Staff | 4th past 70 | 4th past 80 | yes |
| Zed | Mortal Reminder | 1st past 100, 2nd past 120 | 1st past 100, 2nd past 120 | no |
| Zed | Lord Dominik's Regards | 1st past 80, 2nd past 90 | 1st past 80, 2nd past 90 | no |
| Zed | Black Cleaver | 1st past 70, 2nd past 90 | 1st past 70, 2nd past 90 | no |
| Zed | Serylda's Grudge | 1st past 70, 2nd past 80 | 1st past 70, 2nd past 80 | no |
| Zeri | Mortal Reminder | none | none | no |
| Zeri | Lord Dominik's Regards | 3rd past 230 | 3rd past 220 | yes |
| Ziggs | Void Staff | 1st past 190, 3rd past 70 | 1st past 190, 3rd past 70 | no |
| Ziggs | Cryptbloom | none | none | no |
| Ziggs | Bloodletter's Curse | 3rd past 80 | 3rd past 80 | no |
| Zilean | Void Staff | 1st past 150, 2nd past 80, 3rd past 60 | 1st past 150, 2nd past 80, 3rd past 60 | no |
| Zilean | Cryptbloom | 2nd past 100, 3rd past 120 | 2nd past 100, 3rd past 120 | no |
| Zoe | Void Staff | 1st past 130, 2nd past 50 | 1st past 130, 2nd past 50 | no |
| Zoe | Cryptbloom | none | none | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
