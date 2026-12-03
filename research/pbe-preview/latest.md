# PBE build preview: 16.23 -> 16.24

Built 2026-12-03T18:16:06Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
- Champion Kayle (changed)
  - `death: null -> {"act": 2.5, "needs_r": true}`
- Champion Taric (changed)
  - `death: null -> {"act": 2.5, "needs_r": true}`
- Item Hubris (changed)
  - `effects.stack_first_ad~ranged: 10 -> 10.005`
- Augment Ethereal Weapon (changed)
  - `effects.trig_cd: 1 -> 1.5`
- Augment Surge Field (new, no simulator effect)
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Aatrox | +0.00% DPS | no | ionian, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive | ionian, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Akshan | +0.65% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Darius | +0.00% DPS | no | berserkers, axiom_arc, botrk, collector, hubris, seryldas | berserkers, axiom_arc, botrk, collector, hubris, seryldas |
| Garen | +0.00% DPS | no | ionian, axiom_arc, black_cleaver, botrk, profane_hydra, seryldas | ionian, axiom_arc, black_cleaver, botrk, profane_hydra, seryldas |
| Illaoi | +0.00% DPS | no | berserkers, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive | berserkers, axiom_arc, hubris, profane_hydra, seryldas, umbral_glaive |
| Kayle | -0.16% DPS | no | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal | berserkers, botrk, lord_dominiks, rageblade, terminus, yuntal |
| Pantheon | +0.00% DPS | no | berserkers, axiom_arc, black_cleaver, botrk, collector, seryldas | berserkers, axiom_arc, black_cleaver, botrk, collector, seryldas |
| Pyke | +0.00% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Senna | +0.00% DPS | no | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal |
| Sett | +0.00% DPS | no | berserkers, axiom_arc, black_cleaver, eclipse, hubris, seryldas | berserkers, axiom_arc, black_cleaver, eclipse, hubris, seryldas |
| Taric | +2.19% DPS | no | sorcerers, liandrys, nashors, rageblade, void_staff, wits_end | sorcerers, liandrys, nashors, rageblade, void_staff, wits_end |
| Zed | +0.00% DPS | no | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, hubris, infinity_edge, lord_dominiks, seryldas, yuntal |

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
| Akshan | Serylda's Grudge | 1st past 80, 2nd past 130 | 1st past 80, 2nd past 130 | no |
| Ambessa | Mortal Reminder | 1st past 100, 2nd past 70 | 1st past 100, 2nd past 70 | no |
| Ambessa | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Ambessa | Black Cleaver | 1st past 50 | 1st past 50 | no |
| Ambessa | Serylda's Grudge | 1st past 60 | 1st past 60 | no |
| Briar | Mortal Reminder | 1st past 160, 2nd past 90, 5th past 120 | 1st past 160, 2nd past 90, 5th past 120 | no |
| Briar | Lord Dominik's Regards | 1st past 120, 2nd past 60 | 1st past 120, 2nd past 60 | no |
| Briar | Black Cleaver | 1st past 50, 4th past 110, 5th past 170 | 1st past 50, 4th past 110, 5th past 170 | no |
| Briar | Serylda's Grudge | 1st past 80, 4th past 100 | 1st past 80, 4th past 100 | no |
| Darius | Mortal Reminder | 1st past 140, 2nd past 110, 3rd past 180 | 1st past 140, 2nd past 110, 3rd past 180 | no |
| Darius | Lord Dominik's Regards | 1st past 120, 2nd past 80, 3rd past 90 | 1st past 120, 2nd past 80, 3rd past 90 | no |
| Darius | Black Cleaver | 2nd past 100, 3rd past 170 | 2nd past 100, 3rd past 170 | no |
| Darius | Serylda's Grudge | 1st past 130, 2nd past 70, 3rd past 120 | 1st past 130, 2nd past 70, 3rd past 120 | no |
| Draven | Mortal Reminder | 1st past 110 | 1st past 110 | no |
| Draven | Serylda's Grudge | 1st past 80, 2nd past 180, 4th past 100 | 1st past 80, 2nd past 180, 4th past 100 | no |
| Fiora | Mortal Reminder | none | none | no |
| Fiora | Lord Dominik's Regards | 1st past 140 | 1st past 140 | no |
| Fiora | Black Cleaver | 2nd past 60 | 2nd past 60 | no |
| Fiora | Serylda's Grudge | 1st past 240, 4th past 120 | 1st past 240, 4th past 120 | no |
| Gangplank | Mortal Reminder | 2nd past 70, 3rd past 220 | 2nd past 70, 3rd past 220 | no |
| Gangplank | Lord Dominik's Regards | 3rd past 90 | 3rd past 90 | no |
| Gangplank | Serylda's Grudge | 2nd past 90 | 2nd past 90 | no |
| Graves | Mortal Reminder | 1st past 90, 2nd past 160 | 1st past 90, 2nd past 160 | no |
| Graves | Black Cleaver | 4th past 120 | 4th past 120 | no |
| Graves | Serylda's Grudge | 1st past 100, 2nd past 110 | 1st past 100, 2nd past 110 | no |
| Hecarim | Mortal Reminder | none | none | no |
| Hecarim | Lord Dominik's Regards | 2nd past 170 | 2nd past 170 | no |
| Hecarim | Black Cleaver | 1st past 30 | 1st past 30 | no |
| Hecarim | Serylda's Grudge | none | none | no |
| Illaoi | Mortal Reminder | 5th past 140 | 5th past 140 | no |
| Illaoi | Lord Dominik's Regards | none | none | no |
| Illaoi | Black Cleaver | none | none | no |
| Illaoi | Serylda's Grudge | none | none | no |
| JarvanIV | Mortal Reminder | 1st past 50, 2nd past 70 | 1st past 50, 2nd past 70 | no |
| JarvanIV | Lord Dominik's Regards | 1st past 40 | 1st past 40 | no |
| JarvanIV | Black Cleaver | 1st past 190, 2nd past 120, 4th past 160, 5th past 230 | 1st past 190, 2nd past 120, 4th past 160, 5th past 230 | no |
| JarvanIV | Void Staff | none | none | no |
| JarvanIV | Cryptbloom | none | none | no |
| JarvanIV | Serylda's Grudge | 1st past 90, 2nd past 80, 4th past 100 | 1st past 90, 2nd past 80, 4th past 100 | no |
| JarvanIV | Bloodletter's Curse | 5th past 90, 6th past 220 | 5th past 90, 6th past 220 | no |
| Jayce | Mortal Reminder | 1st past 210, 2nd past 120 | 1st past 210, 2nd past 120 | no |
| Jayce | Lord Dominik's Regards | 1st past 140, 2nd past 70 | 1st past 140, 2nd past 70 | no |
| Jayce | Black Cleaver | 1st past 60, 2nd past 60, 6th past 170 | 1st past 60, 2nd past 60, 6th past 170 | no |
| Jayce | Serylda's Grudge | 1st past 60 | 1st past 60 | no |
| Jhin | Mortal Reminder | 1st past 70, 2nd past 120 | 1st past 70, 2nd past 120 | no |
| Jhin | Serylda's Grudge | 1st past 60, 2nd past 90 | 1st past 60, 2nd past 90 | no |
| Kayle | Mortal Reminder | none | none | no |
| Kayle | Lord Dominik's Regards | none | none | no |
| Kayle | Void Staff | 3rd past 130, 4th past 80 | 3rd past 130, 4th past 80 | no |
| Kayle | Cryptbloom | 2nd past 90, 4th past 90 | 2nd past 90, 4th past 90 | no |
| Kayle | Terminus | none | none | no |
| Kayn | Mortal Reminder | 1st past 90, 2nd past 100 | 1st past 90, 2nd past 100 | no |
| Kayn | Lord Dominik's Regards | 1st past 80, 2nd past 80 | 1st past 80, 2nd past 80 | no |
| Kayn | Black Cleaver | 1st past 150, 2nd past 110 | 1st past 150, 2nd past 110 | no |
| Kayn | Serylda's Grudge | 1st past 80, 2nd past 80 | 1st past 80, 2nd past 80 | no |
| Khazix | Mortal Reminder | 1st past 80, 2nd past 60 | 1st past 80, 2nd past 60 | no |
| Khazix | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Khazix | Black Cleaver | 1st past 130, 2nd past 80 | 1st past 130, 2nd past 80 | no |
| Khazix | Serylda's Grudge | 1st past 80, 2nd past 60 | 1st past 80, 2nd past 60 | no |
| LeeSin | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| LeeSin | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| LeeSin | Black Cleaver | 1st past 140, 4th past 100 | 1st past 140, 4th past 100 | no |
| LeeSin | Serylda's Grudge | 1st past 80 | 1st past 80 | no |
| MonkeyKing | Mortal Reminder | 1st past 130, 6th past 140 | 1st past 130, 6th past 140 | no |
| MonkeyKing | Lord Dominik's Regards | 1st past 100 | 1st past 100 | no |
| MonkeyKing | Black Cleaver | 1st past 170, 3rd past 80, 4th past 160 | 1st past 170, 3rd past 80, 4th past 160 | no |
| MonkeyKing | Void Staff | 4th past 90, 5th past 80 | 4th past 90, 5th past 80 | no |
| MonkeyKing | Cryptbloom | none | none | no |
| MonkeyKing | Serylda's Grudge | 1st past 100, 4th past 130, 6th past 250 | 1st past 100, 4th past 130, 6th past 250 | no |
| Naafiri | Mortal Reminder | 1st past 90, 2nd past 90 | 1st past 90, 2nd past 90 | no |
| Naafiri | Lord Dominik's Regards | 1st past 70, 2nd past 70 | 1st past 70, 2nd past 70 | no |
| Naafiri | Black Cleaver | 1st past 110, 2nd past 90 | 1st past 110, 2nd past 90 | no |
| Naafiri | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| Nocturne | Mortal Reminder | 1st past 60 | 1st past 60 | no |
| Nocturne | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Nocturne | Black Cleaver | 1st past 150, 2nd past 100, 3rd past 120, 5th past 150 | 1st past 150, 2nd past 100, 3rd past 120, 5th past 150 | no |
| Nocturne | Terminus | none | none | no |
| Nocturne | Serylda's Grudge | 1st past 80, 2nd past 70, 3rd past 80 | 1st past 80, 2nd past 70, 3rd past 80 | no |
| Pantheon | Mortal Reminder | 1st past 120 | 1st past 120 | no |
| Pantheon | Lord Dominik's Regards | 1st past 100 | 1st past 100 | no |
| Pantheon | Black Cleaver | 1st past 160, 4th past 110 | 1st past 160, 4th past 110 | no |
| Pantheon | Serylda's Grudge | 1st past 120, 4th past 110 | 1st past 120, 4th past 110 | no |
| Poppy | Mortal Reminder | none | none | no |
| Poppy | Lord Dominik's Regards | none | none | no |
| Poppy | Black Cleaver | none | none | no |
| Pyke | Mortal Reminder | 1st past 90, 2nd past 70 | 1st past 90, 2nd past 70 | no |
| Pyke | Lord Dominik's Regards | 1st past 70, 2nd past 60 | 1st past 70, 2nd past 60 | no |
| Pyke | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| Qiyana | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Qiyana | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Qiyana | Black Cleaver | 1st past 140, 2nd past 80 | 1st past 140, 2nd past 80 | no |
| Qiyana | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80, 2nd past 70 | no |
| RekSai | Mortal Reminder | none | none | no |
| RekSai | Lord Dominik's Regards | none | none | no |
| RekSai | Black Cleaver | 6th past 180 | 6th past 180 | no |
| Renekton | Mortal Reminder | 1st past 120 | 1st past 120 | no |
| Renekton | Lord Dominik's Regards | 1st past 100 | 1st past 100 | no |
| Renekton | Black Cleaver | 1st past 90 | 1st past 90 | no |
| Renekton | Terminus | 1st past 60 | 1st past 60 | no |
| Renekton | Serylda's Grudge | 1st past 70 | 1st past 70 | no |
| Rengar | Mortal Reminder | 1st past 80, 2nd past 70, 3rd past 130 | 1st past 80, 2nd past 70, 3rd past 130 | no |
| Rengar | Lord Dominik's Regards | 1st past 70, 2nd past 60 | 1st past 70, 2nd past 60 | no |
| Rengar | Black Cleaver | 1st past 70, 2nd past 90 | 1st past 70, 2nd past 90 | no |
| Rengar | Void Staff | 4th past 100, 6th past 100 | 4th past 100, 6th past 100 | no |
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
| Shaco | Mortal Reminder | 4th past 120 | 4th past 120 | no |
| Shaco | Lord Dominik's Regards | none | none | no |
| Shaco | Serylda's Grudge | none | none | no |
| Sion | Mortal Reminder | 5th past 130 | 5th past 130 | no |
| Sion | Lord Dominik's Regards | none | none | no |
| Sion | Serylda's Grudge | none | none | no |
| Skarner | Mortal Reminder | 5th past 120 | 5th past 120 | no |
| Skarner | Lord Dominik's Regards | none | none | no |
| Skarner | Serylda's Grudge | none | none | no |
| Talon | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Talon | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Talon | Black Cleaver | 1st past 180, 2nd past 100, 3rd past 80 | 1st past 180, 2nd past 100, 3rd past 80 | no |
| Talon | Serylda's Grudge | 1st past 120, 2nd past 80 | 1st past 120, 2nd past 80 | no |
| Udyr | Mortal Reminder | none | none | no |
| Udyr | Lord Dominik's Regards | none | none | no |
| Udyr | Serylda's Grudge | none | none | no |
| Varus | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| Varus | Lord Dominik's Regards | 1st past 70 | 1st past 70 | no |
| Varus | Void Staff | 6th past 90 | 6th past 90 | no |
| Varus | Cryptbloom | 5th past 130 | 5th past 130 | no |
| Varus | Terminus | 1st past 40 | 1st past 40 | no |
| Vi | Mortal Reminder | 1st past 60, 2nd past 70, 3rd past 110 | 1st past 60, 2nd past 70, 3rd past 110 | no |
| Vi | Lord Dominik's Regards | 1st past 50 | 1st past 50 | no |
| Vi | Black Cleaver | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Vi | Serylda's Grudge | 1st past 80, 3rd past 140 | 1st past 80, 3rd past 140 | no |
| Viego | Mortal Reminder | 1st past 90, 2nd past 190 | 1st past 90, 2nd past 190 | no |
| Viego | Serylda's Grudge | 1st past 40, 2nd past 140, 5th past 220 | 1st past 40, 2nd past 140, 5th past 220 | no |
| Zaahen | Mortal Reminder | 1st past 130 | 1st past 130 | no |
| Zaahen | Lord Dominik's Regards | 1st past 110 | 1st past 110 | no |
| Zaahen | Black Cleaver | 1st past 110 | 1st past 110 | no |
| Zaahen | Serylda's Grudge | 1st past 100 | 1st past 100 | no |
| Zed | Mortal Reminder | 1st past 120, 2nd past 120 | 1st past 120, 2nd past 120 | no |
| Zed | Lord Dominik's Regards | 1st past 90, 2nd past 90 | 1st past 90, 2nd past 90 | no |
| Zed | Black Cleaver | 1st past 70, 2nd past 90 | 1st past 70, 2nd past 90 | no |
| Zed | Serylda's Grudge | 1st past 70, 2nd past 90 | 1st past 70, 2nd past 90 | no |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Hubris (changed) has engine data in web/src/data/descriptions.json, web/src/data/fun-builds.json, web/src/data/item-groups.json, web/src/data/item-purpose.json, web/src/data/item-sim.json: re-check those rules once live data arrives.
- PBE tracker change to champion Briar is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Darius is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Ekko is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Ivern is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Kai'Sa is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Kennen is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Leona is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Neeko is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Nocturne is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Rumble is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Ryze is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Shaco is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Vayne is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Wukong is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Xayah is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to champion Ziggs is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to item Iceborn Gauntlet is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to item Ultra Hydra is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Hands off the Talent is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Brass Blast is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Upgrade Sundered Sky is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Titan's Resolve is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Big Shot is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.
- PBE tracker change to augment Take'em Down Down Down is not in the simulator's PBE numbers (server-side or not modeled): no simulated estimate for it.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
