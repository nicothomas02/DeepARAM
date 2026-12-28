# Synergy scan (2026-12-22)

Nico: "proactively/automatically look for possible things you haven't considered, like the True Damage headliner giving
stat conversion augments more value". The automatic part is `data/cn/synergy_leads.py` (every pair refresh). Here:

| Script | Question |
|---|---|
| `pair_policy.py` | Does the app pick better cards with real pair results (`data/cn/pair_points.py`, live since 2026-12-22) than with its hand pair rules? Learns on one patch, scored on the next: +0.075 +- 0.011 points a screen, better on 173 of 173 champions, another card on 7.2% of screens |
| `pair_average.py` | Does a pair's result on other champions hold on a champion with too few games of it? Yes, one to one (see below) |
| `residual.py` | Which pair lifts are left after build style (holders moving to the same items) is taken out |
| `anvil_proxy.py` | Headliners leave no mark in match data. Stats! / Stats on Stats! / Stats on Stats on Stats! hand out the same anvils True Damage drops, Donation the same gold Debonair and Space Groove pay: which augments gain next to them |
| `pentakill_marker.py` | Pentakill is marked (augment 3176 on every player). Its table measures PICK TIMING, not Pentakill (see the trap below) |
| `close_call_swaps.mjs`, `close_call_test.py` | Does the engine pick better items with `augmentCloseCall` (an augment's real item results settle close calls)? See below |
| `item_lifts.py` | Which items win more or less than usual next to an augment |
| `confront.py` | Own augment vs enemy augment. The station lists only pairs at -2 or worse, so it can't rank matchups |

Raw tables: `augment_pairs.py --raw`, `augment_items.py --raw` (copies in the project files, research/augment-ideas-2026-12-21).

Trap: a pair table seems to keep only a player's first four augment entries. In Pentakill games the marker and an Empower
use two of them, so "3176 + X" only sees X taken in the first two rounds. The gap to X's usual result follows X's own
early-against-late lift (slope 0.96, R2 0.79 over 190 augments), and how often X shows up follows its early share (slope
0.99, R2 0.97). With Haste's -2.3 there is timing (-2.2 predicted), not a Pentakill effect, and so is the Bread
augments' +8. Ordinary pairs barely move (95% within 0.3 points, no sign flips above 1 point), but pairs with an Empower
(3170-3176) move up to 2.4: `NOT_PICKS` leaves them out.

## Pairs a champion has too few games of (2026-12-27)

Nico: Don't Blink was the top card on Ekko while holding Heavy Is The Crown, "which made damage bonus almost never proc".
Don't Blink pays 1% damage per 10 move speed over the target; Heavy Is The Crown takes move speed away in combat. Real games
show it (-4.0 +- 0.5 on 16.23, -2.1 +- 0.6 on 16.24), but only on the champions with 300+ games of the two. Ekko had fewer, so
the pair wasn't in his file and read as no effect. Every pair had this gap unless a hand rule named it.

Now such a champion gets the pair's average over champions, pulled toward zero by its noise, with the previous patch counted
in. `pair_average.py`, the average of the other champions on 16.23 against the champion's own result on 16.24:

| | Champion pairs | Slope | Said -1 or worse | Real |
|---|---|---|---|---|
| Own games 300 to 400 | 38,018 | 0.96 +- 0.02 | -1.58 | -1.51 +- 0.06 |
| No result of its own on 16.23 | 12,811 | 1.12 +- 0.02 | -1.51 | -1.44 +- 0.07 |

In Nico's 509 logged rounds with something held, 45 had a card with a clear average (1+ point) the app couldn't see, and 18
get another top card.

Same question for items: not the same gap. `augment-item-points.json` already falls back to all champions' row. Of the
swaps the engine still leaves out (one better holder item for one planned item, chosen on 16.23), most of the gain on 16.24
is there without the augment too (+3.3 with it, +1.8 without), so it is late items looking better. Nothing changed there.

## Close item calls with an augment (2026-12-23, rule `augmentCloseCall`)

Nico on Tooth Fairy and survival items: "Sounds right, typically leaning to burst in build doesn't change much". Held up
on two patches, but by item stat it isn't "survival": lifesteal, armor, magic resist and crit gain, health, lethality and
burn lose. The rule is general: no augment or item is named.

Held-out: points from 16.23 only, the engine's own swaps scored on 16.24 (win rate with the augment on that champion, new
item minus planned item).

| | Swaps scored | Gain | Better |
|---|---|---|---|
| All | 232 | +2.94 [2.45, 3.46] | 91% |
| Champions left out of the points | 174 | +2.93 [2.38, 3.52] | 90% |
| Same items without the augment (control) | 232 | +0.59 | |

By augment: 35 pass (gain past two standard errors), 9 unclear, 0 fail. 184 more swaps had too few games on 16.24 to
score, mostly augments under 3% of a champion's games; the left-out-champions row is the evidence for those. Swaps where
holders don't build the new item more than usual gain as much (+3.8, 63 swaps), so it isn't holders following a trend.
With both patches pooled, 521 of 18,079 champion and augment plans change (3.5% of held augments, weighted by games).

Limits: items are the ones held at game end and win rates are correlations. The same bias on both patches would repeat
too; buying within one slot of each other is the guard against late items looking better.

**Item ids fixed (2026-12-23).** Hubris and Sword of Blossoming Dawn were keyed by Mayhem's ids (126697, 124011) in the
points file, so the rule never saw them. With base ids, on the 12-23 stats: 248 swaps scored, +2.73 [2.25, 3.20], better in
92%, control +0.38. The 18 swaps with either item are all better (15 to Sword of Blossoming Dawn, +2.4; 3 away from Hubris,
+3.6). 548 of 18,080 plans change, up from 524. Rite of Ruin still has no rows, on
purpose: only 4 champions build it in 2% or more of games without the augment, so there's no usual win rate to compare with.

**A champion's own results first (2026-12-24).** Half of what an augment does to an item is the champion's own (sd 0.63
points beside 0.63 pooled) and it repeats on the next patch (correlation 0.41 at 1-3k item games, 0.67 at 3-10k, 0.87 at
10-100k), but the points were one row for all champions. The file now also has `champions`: the champion's own result pulled
toward the pooled one by how few games it has, kept where that moves it more than a point. The engine reads it first.
The points also come from lists asked for at 50,000 games (`--ask-games 50000`), not only 3% of a champion's games.

Held-out as above (points from 16.23, swaps scored on 16.24):

| Points | Swaps scored | Gain | Better | Augments that pass / unclear / fail |
|---|---|---|---|---|
| Pooled, lists as before | 277 | +2.05 [1.61, 2.49] | 86% | 35 / 12 / 2 |
| Pooled, more lists | 345 | +1.98 [1.53, 2.49] | 86% | 54 / 18 / 2 |
| Champion's own first, lists as before | 341 | +2.14 [1.79, 2.49] | 84% | 47 / 13 / 1 |
| Champion's own first, more lists (now) | 463 | +2.24 [1.87, 2.62] | 87% | 88 / 17 / 3 |

Control, the same items without the augment: 0.0. Where a champion has no list of its own, borrowing from champions with
overlapping builds did no better than the pooled row (2,212 rare pairs), so it isn't done. The simulator's own estimate of
how an augment moves an item explains about 2% of the real effect and adds nothing to any of these.

## Boots with an augment (2026-12-24, rule `augmentBoots`)

`augmentCloseCall` never looked at boots. The same test between boots, with `close_call_swaps.mjs ... augmentBoots <leads>`
(points and leads from 16.23, the engine's own swaps scored on 16.24):

| Rule | Swaps scored | Gain | Better |
|---|---|---|---|
| Final | 97 | +2.21 [1.77, 2.59] | 94% |
| Same swaps without the augment (control) | 97 | 0.00 | |

By augment: 23 pass, 14 unclear, 0 fail. With both patches pooled, 133 of 21,004 champion and augment plans change, on 45
champions; half of them trade Mercury's Treads and Plated Steelcaps.

**Trap: boots results mix every way a champion is built.** Without a gate the gain looked larger, because it was another
build's: Malphite, Diana and Nunu buy Mercury's Treads when a tank augment turns them into tanks (swaps the gate throws
out: +5.7), Ashe's Ionian Boots come from her caster build and Karma's Gluttonous Greaves from her AP build while the plan
is enchanter. AP champions' style shares don't show a tank build, so the gate also reads the kind of all legendary buys
(`kinds`) and the second-largest build. Rows pooled over champions carry the same mix, so only Mercury's Treads against
Plated Steelcaps reads them.

**Recorded games can't settle it.** 11,047 first boots buys in recorded games, matched on champion, the rest of the build,
gold lead, minute, items and deaths: a listed point is worth +0.0 +- 1.4 real points, which fits both nothing and the full
gain. The finished rule's own cases are only 80 buys (+4 +- 21). What they do rule out is that buyers of the favoured pair
simply had better other items: those explain -0.1 +- 0.1 of each point. So the case rests on the held-out patch.

## One test for items and boots (2026-12-25)

`augmentBoots` (never on main) is folded into `augmentCloseCall`: same formula, one pass, one bar. At the old bars (items 1, boots 0) the
merged pass gives the same plan in all 31,448 plans compared. Points and leads from 16.23, the engine's own swaps scored on
16.24 with one augment held (`close_call_swaps.mjs`, all 173 champions):

| Bar past twice the error | Plans changed | Item swaps | Gain | Better | Boots swaps | Gain | Better |
|---|---|---|---|---|---|---|---|
| Before (items 1, boots 0) | 4% | 570 | +2.28 [1.89, 2.68] | 86% | 98 | +2.21 [1.80, 2.58] | 94% |
| 0 | 19% | 3,504 | +1.06 [0.85, 1.26] | 74% | 98 | +2.21 | 94% |
| **0.5** | 8% | 1,398 | +1.73 [1.46, 2.02] | 81% | 44 | +2.58 [2.08, 3.28] | 100% |

What 0.5 costs: 54 boots swaps that were ahead by 1.3 points on average. Recorded games can't settle the bar: where 0.5 and
the old bars plan different items, 268 buys, -1.0 +- 6.5 for the 0.5 item.

Two flaws the wider bar exposed, both older than it: holding a part of the planned item blocked a swap even when the new
item is built from the same part, so buying that part undid the swap; and an item swapped into the core vanished when
`holderItems` pushed it out of the core (34 of 39,098 plans had five items before, 0 now).
