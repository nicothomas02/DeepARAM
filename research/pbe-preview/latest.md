# PBE build preview: 16.23 -> 16.24

Built 2026-11-28T19:34:46Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
- Champion Camille (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 0.4 -> 0.8`
  - `abilities[0].hits[0].scaling.const: 53.04 -> 106.08`
  - `abilities[0].hits[1].alt: false -> true`
  - `abilities[0].hits[1].scaling.bonus_ad: 1.6 -> 0.8`
  - `abilities[0].hits[1].scaling.const: 212.16 -> 106.08`
  - `abilities[0].hits[1].true_share: {"base": 0.36, "per_level": 0.04} -> null`
- Champion Gwen (changed)
  - `abilities[0].hits[0].true_share: 0.5 -> null`
  - `abilities[0].hits[1].true_share: 0.5 -> null`
- Champion Sett (changed)
  - `abilities[1].grit: {"cap": 0.35, "ratio": 0.2, "per_100_bonus_ad": 0.25, "hold": 4, "decay": 0.3... -> null`
  - `abilities[1].hits[0].scaling.const: 160.0 -> 240.0`
  - `abilities[1].shield: null -> {"scaling": {"const": 300}, "duration": 3.0}`
- Champion Yone (changed)
  - `abilities[2].mark: {"duration": 5, "share": 0.35, "type": "true", "post_mitigation": true} -> null`
- Item Sword of Blossoming Dawn (removed)
- Item Hubris (removed)
- Item Rite of Ruin (removed)
- Augment Surge Field (new, no simulator effect)
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Akshan | +0.35% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |
| Camille | -7.05% DPS | yes | berserkers, black_cleaver, essence_reaver, kraken, navori, seryldas | berserkers, botrk, collector, kraken, navori, seryldas |
| Gwen | -1.18% DPS | no | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff | sorcerers, lich_bane, nashors, rabadons, shadowflame, void_staff |
| Sett | -1.10% DPS | yes | berserkers, axiom_arc, black_cleaver, collector, seryldas, umbral_glaive | berserkers, black_cleaver, botrk, collector, kraken, seryldas |
| Yone | -4.76% DPS | no | berserkers, botrk, collector, essence_reaver, kraken, seryldas | berserkers, black_cleaver, botrk, collector, essence_reaver, seryldas |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Aatrox | Mortal Reminder | 1st past 40, 2nd past 120, 3rd past 80 | 1st past 40, 2nd past 120 | yes |
| Aatrox | Lord Dominik's Regards | 1st past 40, 2nd past 90 | 1st past 40, 2nd past 90 | no |
| Aatrox | Black Cleaver | 3rd past 100 | none | yes |
| Aatrox | Serylda's Grudge | none | none | no |
| Akshan | Mortal Reminder | none | none | no |
| Akshan | Terminus | 1st past 210 | 1st past 220 | yes |
| Ambessa | Mortal Reminder | 1st past 50, 3rd past 90 | 1st past 50 | yes |
| Ambessa | Lord Dominik's Regards | 1st past 40, 3rd past 80 | 1st past 40 | yes |
| Ambessa | Black Cleaver | none | none | no |
| Ambessa | Serylda's Grudge | none | none | no |
| Briar | Mortal Reminder | 1st past 200, 2nd past 80, 3rd past 190 | 1st past 200, 2nd past 80, 3rd past 190 | no |
| Briar | Lord Dominik's Regards | 1st past 110, 2nd past 70, 3rd past 120 | 1st past 110, 2nd past 70, 3rd past 120 | no |
| Briar | Black Cleaver | 2nd past 60, 3rd past 140 | 2nd past 60, 3rd past 140 | no |
| Camille | Mortal Reminder | 1st past 80 | 1st past 60 | yes |
| Camille | Lord Dominik's Regards | 1st past 60, 2nd past 250 | 1st past 50, 2nd past 190 | yes |
| Draven | Mortal Reminder | none | none | no |
| Draven | Serylda's Grudge | 3rd past 140, 4th past 100 | 3rd past 140 | yes |
| Fiora | Mortal Reminder | 3rd past 90 | 3rd past 90 | no |
| Fiora | Lord Dominik's Regards | none | none | no |
| Fiora | Black Cleaver | 1st past 150 | 1st past 150 | no |
| Gangplank | Mortal Reminder | none | none | no |
| Gangplank | Serylda's Grudge | 1st past 160, 3rd past 220, 4th past 110 | 1st past 160, 3rd past 220, 4th past 110 | no |
| Garen | Mortal Reminder | 1st past 190 | 1st past 190 | no |
| Garen | Lord Dominik's Regards | 1st past 160 | 1st past 160 | no |
| Garen | Black Cleaver | 1st past 80 | 1st past 80 | no |
| Garen | Serylda's Grudge | 1st past 80 | 1st past 80 | no |
| Graves | Mortal Reminder | none | none | no |
| Graves | Serylda's Grudge | 3rd past 200 | 3rd past 200 | no |
| Gwen | Void Staff | 1st past 130, 3rd past 90, 5th past 140 | 1st past 70, 3rd past 80, 5th past 90 | yes |
| Gwen | Bloodletter's Curse | none | none | no |
| Hecarim | Mortal Reminder | 1st past 40 | 1st past 40 | no |
| Hecarim | Lord Dominik's Regards | 1st past 30 | 1st past 30 | no |
| Hecarim | Black Cleaver | 1st past 100 | 1st past 100 | no |
| Hecarim | Serylda's Grudge | 1st past 60 | 1st past 60 | no |
| Illaoi | Lord Dominik's Regards | none | none | no |
| Illaoi | Black Cleaver | none | none | no |
| JarvanIV | Mortal Reminder | 1st past 90, 2nd past 60, 3rd past 80 | 1st past 90 | yes |
| JarvanIV | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| JarvanIV | Black Cleaver | 1st past 210, 2nd past 100, 3rd past 100, 5th past 200 | 1st past 210 | yes |
| JarvanIV | Void Staff | 4th past 70 | none | yes |
| JarvanIV | Cryptbloom | none | none | no |
| JarvanIV | Serylda's Grudge | 1st past 120, 2nd past 70 | 1st past 120 | yes |
| Jayce | Mortal Reminder | 1st past 130, 2nd past 80, 4th past 110 | 1st past 130 | yes |
| Jayce | Lord Dominik's Regards | 1st past 100, 2nd past 60 | 1st past 100 | yes |
| Jayce | Black Cleaver | 1st past 70, 2nd past 90 | 1st past 70 | yes |
| Jayce | Serylda's Grudge | 1st past 60, 2nd past 70, 4th past 140 | 1st past 60 | yes |
| Jhin | Mortal Reminder | 1st past 110, 2nd past 60 | 1st past 110, 2nd past 60 | no |
| Jhin | Lord Dominik's Regards | 1st past 100 | 1st past 100 | no |
| Jhin | Serylda's Grudge | 1st past 120, 2nd past 70 | 1st past 120, 2nd past 70 | no |
| Kayn | Mortal Reminder | 1st past 90 | none | yes |
| Kayn | Lord Dominik's Regards | 1st past 80 | none | yes |
| Kayn | Black Cleaver | 1st past 150 | none | yes |
| Kayn | Serylda's Grudge | 1st past 80 | none | yes |
| Khazix | Mortal Reminder | 1st past 80, 2nd past 70 | none | yes |
| Khazix | Lord Dominik's Regards | 1st past 70, 2nd past 60 | none | yes |
| Khazix | Serylda's Grudge | 1st past 80, 2nd past 70 | none | yes |
| Kled | Lord Dominik's Regards | none | none | no |
| Kled | Black Cleaver | none | none | no |
| LeeSin | Mortal Reminder | 1st past 30, 2nd past 70 | 1st past 30, 2nd past 70 | no |
| LeeSin | Lord Dominik's Regards | 2nd past 60 | 2nd past 60 | no |
| LeeSin | Black Cleaver | 1st past 60 | 1st past 60 | no |
| LeeSin | Serylda's Grudge | 1st past 40, 2nd past 90 | 1st past 40, 2nd past 90 | no |
| MonkeyKing | Mortal Reminder | 1st past 30 | 1st past 30 | no |
| MonkeyKing | Black Cleaver | 1st past 60, 3rd past 170 | 1st past 60 | yes |
| MonkeyKing | Void Staff | 5th past 80 | none | yes |
| MonkeyKing | Serylda's Grudge | 1st past 40, 3rd past 140, 4th past 210 | 1st past 40 | yes |
| Naafiri | Mortal Reminder | 1st past 30, 2nd past 70, 3rd past 80 | 1st past 30, 2nd past 70 | yes |
| Naafiri | Lord Dominik's Regards | 1st past 30, 2nd past 60 | 1st past 30, 2nd past 60 | no |
| Naafiri | Black Cleaver | 1st past 50, 2nd past 80 | 1st past 50, 2nd past 80 | no |
| Naafiri | Serylda's Grudge | 1st past 30, 2nd past 70 | 1st past 30, 2nd past 70 | no |
| Nocturne | Mortal Reminder | 1st past 100 | 1st past 100 | no |
| Nocturne | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Nocturne | Serylda's Grudge | 1st past 140, 2nd past 70, 4th past 100 | 1st past 140, 2nd past 70 | yes |
| Pantheon | Mortal Reminder | 1st past 30, 2nd past 80 | 1st past 30 | yes |
| Pantheon | Lord Dominik's Regards | 1st past 30, 2nd past 70 | 1st past 30 | yes |
| Pantheon | Black Cleaver | 1st past 60, 2nd past 90, 3rd past 90 | 1st past 60 | yes |
| Pantheon | Serylda's Grudge | 1st past 40, 2nd past 70 | 1st past 40 | yes |
| Pyke | Mortal Reminder | 1st past 80 | 1st past 80 | no |
| Pyke | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Pyke | Serylda's Grudge | 1st past 80, 2nd past 60 | 1st past 80 | yes |
| Qiyana | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Qiyana | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Qiyana | Serylda's Grudge | 1st past 80, 2nd past 70 | 1st past 80 | yes |
| RekSai | Lord Dominik's Regards | none | none | no |
| Renekton | Mortal Reminder | 1st past 70 | 1st past 70 | no |
| Renekton | Lord Dominik's Regards | 1st past 60 | 1st past 60 | no |
| Renekton | Black Cleaver | 1st past 40 | 1st past 40 | no |
| Renekton | Serylda's Grudge | 1st past 30 | 1st past 30 | no |
| Rengar | Mortal Reminder | none | none | no |
| Rengar | Serylda's Grudge | 1st past 90, 3rd past 150 | 1st past 90, 3rd past 150 | no |
| Riven | Mortal Reminder | 1st past 50, 2nd past 60 | 1st past 50 | yes |
| Riven | Lord Dominik's Regards | 1st past 40 | 1st past 40 | no |
| Riven | Black Cleaver | 1st past 60, 2nd past 100 | 1st past 60 | yes |
| Riven | Serylda's Grudge | 1st past 40, 2nd past 60 | 1st past 40 | yes |
| Sett | Mortal Reminder | none | none | no |
| Sett | Lord Dominik's Regards | none | none | no |
| Sett | Black Cleaver | none | none | no |
| Sett | Serylda's Grudge | none | none | no |
| Shaco | Mortal Reminder | none | none | no |
| Shaco | Serylda's Grudge | 3rd past 170 | 3rd past 170 | no |
| Sion | Mortal Reminder | none | none | no |
| Sion | Lord Dominik's Regards | none | none | no |
| Sylas | Lord Dominik's Regards | none | none | no |
| Talon | Mortal Reminder | 1st past 100 | 1st past 100 | no |
| Talon | Lord Dominik's Regards | 1st past 80 | 1st past 80 | no |
| Talon | Black Cleaver | 1st past 230, 2nd past 100 | 1st past 230, 2nd past 100 | no |
| Talon | Serylda's Grudge | 1st past 130, 2nd past 70 | 1st past 130, 2nd past 70 | no |
| Tryndamere | Cryptbloom | none | none | no |
| Udyr | Mortal Reminder | 5th past 190 | 5th past 190 | no |
| Udyr | Lord Dominik's Regards | 5th past 130 | 5th past 130 | no |
| Varus | Mortal Reminder | 2nd past 110 | 2nd past 110 | no |
| Varus | Lord Dominik's Regards | 2nd past 100 | 2nd past 100 | no |
| Varus | Serylda's Grudge | 2nd past 110, 4th past 100, 6th past 170 | 2nd past 110, 4th past 100 | yes |
| Vi | Mortal Reminder | 1st past 100, 2nd past 80 | 1st past 100 | yes |
| Vi | Lord Dominik's Regards | 1st past 80, 2nd past 70 | 1st past 80 | yes |
| Vi | Black Cleaver | 1st past 250, 2nd past 100, 4th past 130 | 1st past 250 | yes |
| Vi | Serylda's Grudge | 1st past 120, 2nd past 80, 4th past 100 | 1st past 120 | yes |
| Viego | Mortal Reminder | none | none | no |
| Yasuo | Mortal Reminder | 4th past 100, 5th past 150 | none | yes |
| Yasuo | Lord Dominik's Regards | none | none | no |
| Yasuo | Terminus | none | none | no |
| Yone | Mortal Reminder | none | none | no |
| Yone | Lord Dominik's Regards | 2nd past 220 | 2nd past 230 | yes |
| Yone | Terminus | none | none | no |
| Yorick | Serylda's Grudge | none | none | no |
| Zaahen | Mortal Reminder | 1st past 40 | 1st past 40 | no |
| Zaahen | Lord Dominik's Regards | 1st past 40 | 1st past 40 | no |
| Zaahen | Black Cleaver | 1st past 40, 4th past 100 | 1st past 40 | yes |
| Zed | Mortal Reminder | 1st past 160, 2nd past 90 | 1st past 160 | yes |
| Zed | Lord Dominik's Regards | 1st past 120, 2nd past 70 | 1st past 120 | yes |
| Zed | Black Cleaver | 1st past 110, 2nd past 80 | 1st past 110 | yes |
| Zed | Serylda's Grudge | 1st past 100, 2nd past 70 | 1st past 100 | yes |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).
- Item Sword of Blossoming Dawn (removed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json: re-check those rules once live data arrives.
- Item Hubris (removed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json: re-check those rules once live data arrives.
- Item Rite of Ruin (removed) has engine data in web/src/data/descriptions.json, web/src/data/item-groups.json: re-check those rules once live data arrives.

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
