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
