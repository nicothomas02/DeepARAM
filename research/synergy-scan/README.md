# Synergy scan (2026-12-22)

Nico: "proactively/automatically look for possible things you haven't considered, like the True Damage headliner giving
stat conversion augments more value". The automatic part is `data/cn/synergy_leads.py` (every pair refresh). Here:

| Script | Question |
|---|---|
| `pair_policy.py` | Does the app pick better cards with real pair results (`data/cn/pair_points.py`, live since 2026-12-22) than with its hand pair rules? Learns on one patch, scored on the next: +0.075 +- 0.011 points a screen, better on 173 of 173 champions, another card on 7.2% of screens |
| `residual.py` | Which pair lifts are left after build style (holders moving to the same items) is taken out |
| `anvil_proxy.py` | Headliners leave no mark in match data. Stats! / Stats on Stats! / Stats on Stats on Stats! hand out the same anvils True Damage drops, Donation the same gold Debonair and Space Groove pay: which augments gain next to them |
| `pentakill_marker.py` | Pentakill is marked (augment 3176 on every player). Its table measures PICK TIMING, not Pentakill (see the trap below) |
| `item_lifts.py` | Which items win more or less than usual next to an augment |
| `confront.py` | Own augment vs enemy augment. The station lists only pairs at -2 or worse, so it can't rank matchups |

Raw tables: `augment_pairs.py --raw`, `augment_items.py --raw` (copies in the project files, research/augment-ideas-2026-12-21).

Trap: a pair table seems to keep only a player's first four augment entries. In Pentakill games the marker and an Empower
use two of them, so "3176 + X" only sees X taken in the first two rounds. The gap to X's usual result follows X's own
early-against-late lift (slope 0.96, R2 0.79 over 190 augments), and how often X shows up follows its early share (slope
0.99, R2 0.97). With Haste's -2.3 there is timing (-2.2 predicted), not a Pentakill effect, and so is the Bread
augments' +8. Ordinary pairs barely move (95% within 0.3 points, no sign flips above 1 point), but pairs with an Empower
(3170-3176) move up to 2.4: `NOT_PICKS` leaves them out.
