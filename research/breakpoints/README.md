# Simulator breakpoints beyond pen (2026-11-28)

Research only. Nothing here feeds the engine yet.

## Wide item sweep (sweep.py, analyse.py → breakpoints.json)

- 4,327 champion, item and slot pairs were tested. In 2,825 of them, the item loses to the planned item at the typical state.
- A breakpoint counts as clear when the item flips to winning inside the range real games reach (team p5–p95).
  - Fight length: 866. These can't be seen in game, so they aren't shipped.
  - HP: 56.
  - MR: 16.
  - Armor: 12.
- Archive check (same champion and slot, buyers vs non-buyers by enemy stat):
  - Only 2 agree. Collector over Blade of the Ruined King against squishy teams (HP at or below 1,200–1,800) for Varus and Twitch: z 2.9, but only n 18.
  - The rest can't tell. For example, Blade of the Ruined King against tanky teams (HP at or above 1,800–2,400) for 13 ADCs and fighters: z 0.3, n 43.
- Verdict: nothing to ship. Real teams sit close to the typical state, so these flips rarely fire, and the archive can't confirm them.

## Augment stat sweep (aug_breakpoints.py, aug_analyse.py → aug_flips.txt)

- 10,549 comparisons, with and without each flat-stat augment in the champion's pool, slots 2–6. That gives 3,042 flips, where a ±2% loss turns into a ±2% win.
- The archive check pools each augment and item over all champions (augment-item-shift.json): 526 agree, 326 contradict, 2,190 no signal.
- **Crit augments** (It's Critical, Critical Rhythm, Zealot, Jeweled, Twin Fire, ...): 176 agree, 53 contradict.
  - With a big crit augment, a crit item later in the path loses to a non-crit damage item such as Axiom Arc, Serylda's or Bloodthirster.
  - This fits crit overcap at 100%.
- **Big Shot and Double Tap:** with Big Shot, Lord Dominik's and other non-on-hit items pass Blade of the Ruined King and Kraken Slayer; with Double Tap, Blade of the Ruined King passes crit items. The archive mostly agrees.
- **Haste augments** (Infinite Recursion, Shrink Engine, Recursion, Back To Basics): many flips, but they're inconsistent.
  - Infinite Recursion and Shrink Engine have the same effect but get opposite archive verdicts (Archangel's or Malignance over Shadowflame).
  - Likely simulator mana or cooldown artefacts. Not used.
- Overlap: the engine's augmentShift rule already moves items by how real holders of each augment build. A simulator rule would only matter where holders are too few.

## Upgrade-item timing (upgrade_timing.py, upgrade_analyse.py → upgrade_timing.txt)

Nico 2026-11-28: with an "Upgrade X" augment, when should X be built? For every champion with the augment in its pool
whose players build X, at each legendary decision 1–6 (archive state), five-enemy fights: base + X vs base + the planned
item, with and without the augment. Estimated.

- **Upgrade Stormsurge** (now 10% + 2% per 100 AP of max Health, as the wiki says): +17 to +24% damage on Stormsurge,
  biggest early. Stormsurge wins slot 1 for 87 of 90 champions with the augment (67 without). Rush it.
- **Upgrade Ravenous Hydra**: +3 to +6%; first slot for 27 of 31 (22 without). Rush it.
- **Upgrade Sheen**: +4% on the spellblade item at every slot; it moves that item earlier for 40 of 125 champions
  (Lich Bane on Syndra, Orianna, Evelynn; Essence Reaver on Caitlyn, Lucian, Gangplank).
- **Upgrade Infinity Edge, Upgrade Collector**: the upgrade itself adds under 1.5%; IE is already first for 38 of 40
  crit champions. Their pull in real games is mostly the item players already build plus the gold.
- Real holders (archive, research/deep-review/upgrade-holders): almost every holder builds the item (282 of 288
  Collector, 580 of 602 IE), so building it can't be tested; "first item" vs later shows nothing clear (Collector
  -11 ± 7 pts win, IE -0 ± 5).
- Not modeled yet: Death's Dance, Sundered Sky and Zhonya's passives (so their upgrades can't be timed), Sword of
  Blossoming Dawn (needs PR #808's item).

## Augment-driven builds from real holders (wide_opens.py --pull → pull_opens.json, 2026-12-06)

Nico 2026-12-06: find builds that change with an augment (Heavy Hitter Irelia → Heartsteel) automatically, rather than from his game reports.

- Leads: every augment and item pair where 50+ real holders build the item more (augment-item-shift.json, z 3+), on each champion whose pool has the augment and whose path doesn't already hold the item. That gives 11,017 leads.
- A one-seed screen at decisions 2-5 drops 8,963 of them. The rest are rechecked like the wide sweep: 4 seeds, role-scored five-enemy fights, the noise bar, and no later path item beating it.
- An item that already leads without the augment by more than the augment adds is the simulator preferring it anyway (Titanic Hydra on Irelia). That's a base-path flag, not an opening.
- Result: 710 entries over 67 augments and 165 champions. 109 of them come from Upgrade augments. Irelia + Heavy Hitter → Heartsteel at the 2nd item (6.9 pts) is among them.
- Not yet in augment-opens.json. It's engine data (the engine bundle embeds it), so it ships through the engine merge queue.
- To review before shipping: non-damage items on carries (Mountain Soul → Locket on Ahri and Twisted Fate), attack items on tanks (Dual Wield → Blade of the Ruined King on Braum), and very large shifts (Overflow → Rod of Ages on Karthus 115, Kog'Maw Seraph's 83).

Top pairs by summed shift (`python3 research/breakpoints/pull_rank.py 15`):

710 entries, 67 augments, 165 champions (109 from Upgrade augments)
| augment | item | champions | median shift | usual slot | biggest |
|---|---|---|---|---|---|
| Typhoon | Blade of The Ruined King | 29 | 13.6 | 2 | reksai 28.6, nilah 28.6, zeri 27.9 |
| Mountain Soul | Locket of the Iron Solari | 23 | 11.6 | 2 | ahri 19.6, twistedfate 19.5, aurora 17.3 |
| Steel Your Heart | Heartsteel | 31 | 8.9 | 2 | rengar 12.6, vi 12.5, tryndamere 11.8 |
| Ethereal Weapon | Blade of The Ruined King | 17 | 9.9 | 2 | naafiri 20.4, khazix 19.7, pantheon 14.8 |
| Double Tap | Blade of The Ruined King | 12 | 13.3 | 3 | jinx 30.4, zeri 19.0, nilah 15.2 |
| Dual Wield | Blade of The Ruined King | 19 | 8.6 | 2 | braum 12.1, sejuani 11.3, rammus 10.8 |
| Mind to Matter | Seraph's Embrace | 23 | 6.7 | 2 | ahri 10.3, blitzcrank 9.3, malphite 7.8 |
| Ethereal Weapon | Dusk and Dawn | 4 | 51.1 | 2 | xerath 62.9, karthus 51.1, aurelionsol 12.8 |
| Purist - Caster | Nashor's Tooth | 26 | 4.6 | 2 | shyvana 10.8, lillia 9.7, veigar 8.5 |
| Overflow | Seraph's Embrace | 9 | 5.2 | 3 | kogmaw 83.3, lillia 7.8, evelynn 7.4 |
| Overflow | Rod of Ages | 3 | 2.8 | 2 | karthus 115.5, fiddlesticks 2.8, nasus 2.2 |
| Lich Brain | Heartsteel | 19 | 6.7 | 2 | fizz 9.0, gwen 8.4, leblanc 8.3 |
| Still Here | Lord Dominik's Regards | 14 | 8.5 | 4 | sejuani 11.4, leona 10.7, chogath 10.6 |
| Overflow | Fimbulwinter | 15 | 5.1 | 3 | azir 18.1, sylas 15.7, alistar 12.5 |
| Draw Your Sword | Death's Dance | 7 | 6.6 | 2 | jinx 39.2, zeri 37.9, aphelios 9.2 |
