# Backtest: the 16.23 PBE build against what shipped

Run 2026-11-28 with `simulator/tools/pbe_preview.py --live-data L --pbe-data P`, where L = the simulator's live
16.22 data (commit f3c45c8a), P = the last 16.23 PBE build it saw (commit 0ce95800, data as of 2026-11-14), and,
as the answer key, the same run with P = live 16.23 as shipped (commit 8a5849d5). Today's simulator and builds data.

| What the preview predicted from PBE | Shipped 16.23 | Match |
|---|---|---|
| Best build changes: Nunu & Willump, Rammus | Nunu & Willump, Rammus (plus none else) | 2 of 2, no false alarms |
| Change alone for the 18 touched champions | same 18 | mean miss 0.06% DPS, worst 0.21% |
| Pen/shred breakpoint rows: 20 re-run, 7 change the engine | the same 20 rows | 20 of 20 identical |
| Mayhem modifier champions (Brand, Ekko, Gwen, Hecarim, Jax, Lux, Sivir, Yasuo, Yone, Zaahen, Ziggs) | 11 changed, e.g. Jax -2.9%, Sivir +1.5%, Yone -1.7% DPS | 0 of 11: not on PBE |
| Breakpoint changes from those modifiers | Hecarim Black Cleaver, Jax Terminus, Sivir Terminus | missed (same cause) |

So everything the PBE build carried shipped and the preview called it exactly; the misses are all server-side Mayhem
modifiers, which only appear in the Mayhem patch notes and the wiki on patch day. Re-running the preview once those
notes are in (patch-day.yml adds them) closes that gap on the day.

Flags it raised then: four returning augments with no simulator effect (Fortified, Mystic Guard, Slime Time,
Steadfaster Presence: game data only on day 1), and three removed augments still in augment-item-shift.json (Pat On
The Back, Shark Tempest, Surge Field: data rows that simply go quiet).
