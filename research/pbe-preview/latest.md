# PBE build preview: 16.23 -> 16.24

Built 2026-12-03T21:57:36Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
  - `abilities[2].hits[0].scaling.const: 65.75 -> 73.75`
- Champion Briar (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 0.8 -> 0.6`
  - `abilities[2].hits[1].scaling.bonus_ad: 2.4 -> 2.0`
  - `abilities[2].hits[1].scaling.const: 440.0 -> 380.0`
- Champion Darius (changed)
  - `passives[0].hits[0].scaling.bonus_ad: 0.3 -> 0.25`
- Champion Ekko (changed)
  - `resource.pool_per_level: 70.0 -> 60.0`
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
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Akshan | +0.69% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Briar | -0.53% DPS | yes | berserkers, botrk, kraken, navori, rageblade, seryldas | berserkers, botrk, collector, kraken, rageblade, seryldas |
| Darius | -0.50% DPS | no | berserkers, axiom_arc, botrk, collector, hubris, seryldas | berserkers, botrk, collector, hubris, profane_hydra, seryldas |
| Ekko | -0.32% DPS | no | sorcerers, blackfire, liandrys, nashors, rabadons, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Ivern | +0.66% DPS | no | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff | sorcerers, blackfire, liandrys, lich_bane, rabadons, void_staff |
| Jhin | -4.11% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, essence_reaver, infinity_edge, lord_dominiks, seryldas |
| Kai'Sa | -0.41% DPS | no | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, infinity_edge, lord_dominiks, rageblade, yuntal |
| Leona | +0.12% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Neeko | +0.38% DPS | yes | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, nashors, rabadons, void_staff |
| Nocturne | +0.40% DPS | no | berserkers, botrk, collector, kraken, rageblade, terminus | berserkers, botrk, collector, kraken, rageblade, terminus |
| Rumble | +0.32% DPS | yes | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, liandrys, lich_bane, rabadons, shadowflame, void_staff |
| Ryze | +3.35% DPS | no | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff | sorcerers, blackfire, liandrys, rabadons, shadowflame, void_staff |
| Shaco | +0.00% DPS | no | berserkers, infinity_edge, lord_dominiks, seryldas, stormrazor, yuntal | berserkers, infinity_edge, lord_dominiks, seryldas, stormrazor, yuntal |
| Vayne | -0.05% DPS | no | mercurys, botrk, infinity_edge, lord_dominiks, rageblade, yuntal | berserkers, botrk, collector, lord_dominiks, rageblade, yuntal |
| Xayah | -0.51% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Ziggs | +3.30% DPS | no | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff | sorcerers, blackfire, liandrys, lich_bane, shadowflame, void_staff |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Akshan | Mortal Reminder | 1st past 90, 2nd past 170 | 1st past 90, 2nd past 170 | no |
| Akshan | Terminus | 1st past 40, 2nd past 120 | 1st past 40, 2nd past 130 | yes |
| Akshan | Serylda's Grudge | 1st past 80, 2nd past 130 | 1st past 80, 2nd past 130 | no |
| Briar | Mortal Reminder | 1st past 160, 2nd past 90, 5th past 120 | 1st past 150, 2nd past 80, 5th past 120 | yes |
| Briar | Lord Dominik's Regards | 1st past 120, 2nd past 60 | 1st past 120, 2nd past 60 | no |
| Briar | Black Cleaver | 1st past 50, 4th past 110, 5th past 170 | 1st past 50, 4th past 100, 5th past 200 | yes |
| Briar | Serylda's Grudge | 1st past 80, 4th past 100 | 1st past 80, 4th past 100 | no |
| Darius | Mortal Reminder | 1st past 140, 2nd past 110, 3rd past 180 | 1st past 140, 2nd past 110, 3rd past 180 | no |
| Darius | Lord Dominik's Regards | 1st past 120, 2nd past 80, 3rd past 90 | 1st past 120, 2nd past 80, 3rd past 90 | no |
| Darius | Black Cleaver | 2nd past 100, 3rd past 170 | 2nd past 100, 3rd past 170 | no |
| Darius | Serylda's Grudge | 1st past 130, 2nd past 70, 3rd past 120 | 1st past 130, 2nd past 70, 3rd past 120 | no |
| Ekko | Void Staff | 2nd past 70, 3rd past 70 | 2nd past 70, 3rd past 70 | no |
| Ekko | Cryptbloom | 1st past 80, 2nd past 120, 3rd past 90 | 1st past 80, 2nd past 120, 3rd past 90 | no |
| Ekko | Bloodletter's Curse | 2nd past 240, 3rd past 150, 4th past 70 | 3rd past 150, 4th past 70 | yes |
| Ivern | Void Staff | none | none | no |
| Ivern | Cryptbloom | 6th past 150 | 6th past 150 | no |
| KSante | Lord Dominik's Regards | none | none | no |
| Neeko | Void Staff | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Neeko | Cryptbloom | 2nd past 70 | 2nd past 70 | no |
| Neeko | Terminus | none | none | no |
| Neeko | Bloodletter's Curse | 2nd past 110, 3rd past 140 | 2nd past 110, 3rd past 140 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Black Cleaver | 1st past 150, 2nd past 100, 3rd past 120, 5th past 150 | 1st past 150, 2nd past 100, 3rd past 120, 5th past 150 | no |
| Nocturne | Terminus | none | 1st past 30 | yes |
| Nocturne | Serylda's Grudge | 1st past 80, 2nd past 70, 3rd past 80 | 1st past 80, 2nd past 70, 3rd past 80 | no |
| Rumble | Void Staff | 2nd past 60 | 2nd past 60 | no |
| Rumble | Cryptbloom | 2nd past 50 | 2nd past 50 | no |
| Rumble | Bloodletter's Curse | 2nd past 140, 3rd past 120 | 2nd past 150, 3rd past 130 | yes |
| Ryze | Void Staff | 2nd past 80, 3rd past 80 | 2nd past 80, 3rd past 80 | no |
| Ryze | Cryptbloom | 2nd past 80, 3rd past 60 | 2nd past 80, 3rd past 70 | yes |
| Ryze | Bloodletter's Curse | 2nd past 160, 3rd past 110, 6th past 100 | 2nd past 170, 3rd past 130, 6th past 100 | yes |
| Shaco | Mortal Reminder | 4th past 120 | 4th past 120 | no |
| Shaco | Lord Dominik's Regards | none | none | no |
| Shaco | Void Staff | 2nd past 180 | 2nd past 190 | yes |
| Shaco | Cryptbloom | 3rd past 160, 4th past 170 | 3rd past 160, 4th past 170 | no |
| Shaco | Serylda's Grudge | none | none | no |
| Shaco | Bloodletter's Curse | none | none | no |
| Vayne | Mortal Reminder | 1st past 50, 4th past 130 | 1st past 50, 4th past 130 | no |
| Vayne | Lord Dominik's Regards | 1st past 40 | 1st past 40 | no |
| Xayah | Mortal Reminder | 1st past 230, 2nd past 250 | 1st past 230, 2nd past 250 | no |
| Xayah | Terminus | 1st past 140, 2nd past 230 | 1st past 140, 2nd past 230 | no |
| Xayah | Serylda's Grudge | 1st past 80, 2nd past 110 | 1st past 80, 2nd past 110 | no |
| Yorick | Mortal Reminder | none | none | no |
| Yorick | Lord Dominik's Regards | none | none | no |
| Yorick | Black Cleaver | none | 4th past 170 | yes |
| Yorick | Serylda's Grudge | none | none | no |
| Ziggs | Void Staff | 1st past 190, 3rd past 60 | 3rd past 60 | yes |
| Ziggs | Cryptbloom | none | none | no |
| Ziggs | Bloodletter's Curse | 3rd past 80 | 3rd past 80 | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Iceborn Gauntlet (changed) has engine data in web/src/data/augment-item-shift.json, web/src/data/augment-lean-in.json, web/src/data/breakpoints.json, web/src/data/core-strictness.json, web/src/data/descriptions.json, web/src/data/fun-builds.json, web/src/data/item-buy-slot.json, web/src/data/item-groups.json, web/src/data/item-keywords.json, web/src/data/item-labels.json, web/src/data/item-limits.json, web/src/data/item-purpose.json, web/src/data/item-sim.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- Item Ultra Hydra (changed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json, web/src/data/item-limits.json, web/src/lib/engine/build-engine.ts: re-check those rules once live data arrives.
- PBE tracker change to champion Kennen is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Wukong is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Brass Blast is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Upgrade Sundered Sky is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Titan's Resolve is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Take'em Down Down Down is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
