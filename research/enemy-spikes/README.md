# Enemy spikes: do defensive items pay more right after an enemy spikes? (2026-12-10)

Nico approved "enemy-aware item timing: when an enemy spikes, move defensive picks earlier, using data plus the
simulator" (2026-12-10). This is the real-data half: the owner archive (1,267 Mayhem games, all ten players,
34,425 legendary and boots purchases), per-minute damage taken by type from Riot's timelines.

Method (spikes.py, variants.py): a purchase of an item that defends against damage type X (magic resist or armor)
against matched other purchases (same class, slot, minute +-1, team gold lead +-1,500, deaths in the 5 minutes before,
another game). Outcomes over the next 5 minutes: own deaths, X share of damage taken, team gold lead change. Counter
timing effect = that gap when the enemy has spiked minus the same gap when it hasn't (difference-in-differences,
game-clustered bootstrap, 95% intervals). Placebo = the 5 minutes before the purchase.

Spike definitions: `items2@180` = 2+ enemy legendaries dealing X finished in the last 3 minutes (vs none);
`held` = enemy X-damage legendaries held now over the archive's median at that minute, top vs bottom third (what the
app can see); `threat` = enemy X damage to champions per minute over the last 3 minutes, top vs bottom third (not
visible in game: the ceiling).

| Trigger | Own deaths next 5 min (DiD) | Placebo | Gold lead change |
|---|---|---|---|
| Armor after physical `held` | -0.10 [-0.20, -0.01] | +0.10 [0.00, +0.20] | -12 [-246, +233] |
| Armor after physical `threat` | -0.16 [-0.27, -0.05] | +0.03 [-0.06, +0.13] | +91 [-149, +332] |
| MR after magic `held` | +0.07 [-0.03, +0.18] | -0.05 [-0.15, +0.06] | -194 [-403, +33] |
| MR after magic `threat` | -0.07 [-0.17, +0.04] | +0.06 [-0.05, +0.16] | +43 [-173, +262] |

Reading: buying armor when the enemy's physical damage is ahead saves you about 0.1-0.16 deaths over the next five
minutes beyond what armor does anyway. At Nico's win model's weight for a kill (about 0.6 win points per kill at
minute 12) that is under 0.1 win points, and the team's gold lead doesn't move. Magic resist after a magic spike shows
nothing beyond its usual effect. So no separate timing rule: the live enemy state goes into the simulator's situation
gain inside the one item score, and these numbers are its real-data check (armor vs physical = the small positive
control, MR vs magic = the null).

Run: `python3 extract.py <DeepARAM-PC>/archive <owner puuid> compact.json.gz` (owner PC), then
`python3 spikes.py compact.json.gz spikes.json` and `python3 variants.py spikes-rows.json.gz variants.json`.
The duo half (duo.py) and its outputs stay private (project files), since they describe the owner's teammates.
