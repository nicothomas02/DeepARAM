# Synergy scan (2026-12-22)

Nico: "proactively/automatically look for possible things you haven't considered, like the True Damage headliner giving
stat conversion augments more value". The automatic part is `data/cn/synergy_leads.py` (every pair refresh). Here:

| Script | Question |
|---|---|
| `pair_policy.py` | Would the app pick better cards with real pair results than with its hand pair rules? Learns on one patch, scored on the next |
| `residual.py` | Which pair lifts are left after build style (holders moving to the same items) is taken out |
| `anvil_proxy.py` | Headliners leave no mark in match data. Stats! / Stats on Stats! / Stats on Stats on Stats! hand out the same anvils True Damage drops, Donation the same gold Debonair and Space Groove pay: which augments gain next to them |
| `pentakill_marker.py` | Pentakill is marked (augment 3176 on every player): which augments change value in those games |
| `item_lifts.py` | Which items win more or less than usual next to an augment |
| `confront.py` | Own augment vs enemy augment. The station lists only pairs at -2 or worse, so it can't rank matchups |

Raw tables: `augment_pairs.py --raw`, `augment_items.py --raw` (copies in the project files, research/augment-ideas-2026-12-21).

Trap: the Bread augments look +8 to +9 in Pentakill games, but they turn up there 20 times less often than any other
augment (0.2% of their games against 3.7%), so they aren't offered normally and the few holders are a special case. Check
how often a pair occurs before trusting its lift.
