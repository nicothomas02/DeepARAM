# Item timing from reasons (2026-11-27)
Nico: find the reason behind an order, back it with math, check it against data.

- Archive (owner games, all players; scripts in /mnt/project-files/research/item-timing/, private input): % pen items
  are bought ~1 slot later than other items (mean slot 3.9 vs 2.9); within the same slot, earlier vs more enemy resist
  (z +1.7 to +5.9) and, for Void Staff / Lord Dominik's, with more own damage (z +3.0 / +3.4). Rabadon's only follows
  own AP (z +10), as a multiplier on AP should.
- Simulator (`pen_breakpoints.py`, fixed dummy at the archive's typical level/health/resists for each decision):
  vs the core's planned damage item of the same type, a pen item as 2nd legendary loses (median -2.5%, wins 61 of 189)
  and as 3rd is even (-0.2%, wins 81 of 164). Magic pen wins as 2nd item from about 70 enemy MR (median champion; typical
  MR at that decision is 44, 54 at the 3rd, 64 at the 4th). Armor pen results don't separate (often "wins" from 20 armor),
  so they aren't used.
- Check: on 2nd-item decisions where enemy MR was at or above the champion's simulated breakpoint, players took magic pen
  0.07% of the time (2 of 2,848) vs 0.19% below. Nobody acts on it, so the archive can't confirm the gate.

## 2026-11-28 rerun: Bloodletter's and armor items

Same method, adding Bloodletter's Curse (MR shred) and Black Cleaver (armor shred) next to the armor pen items
(Lord Dominik's, Mortal Reminder, Serylda's, Terminus). 365 champion-item pairs. A breakpoint is kept only when it is
clear: the planned 2nd item is the same damage type, the pen item loses at the typical resist (44 MR / 53 armor at the
2nd-item decision) and wins at some resist above it.

| Item | Pairs | Clear breakpoint | Median resist | Wins already at typical | Never wins (to 250) | Planned 2nd is another type |
|---|---|---|---|---|---|---|
| Void Staff | 83 | 36 | 70 MR | 20 | 2 | 25 |
| Cryptbloom | 76 | 39 | 120 MR | 16 | 2 | 19 |
| Bloodletter's Curse | 36 | 2 | 130 MR | 6 | 23 | 5 |
| Lord Dominik's | 44 | 9 | 100 armor | 12 | 3 | 20 |
| Mortal Reminder | 55 | 8 | 80 armor | 14 | 21 | 12 |
| Serylda's | 23 | 5 | 110 armor | 7 | 6 | 5 |
| Terminus | 28 | 7 | 100 armor | 5 | 5 | 10 |
| Black Cleaver | 20 | 4 | 180 armor | 7 | 8 | 1 |

"Wins already at typical" is a stat-package effect (the pen item simply out-damages the planned item), not a resist
breakpoint, so it isn't shipped. Bloodletter's barely ever pays as a 2nd item: its shred needs stacks, and the dummy
fight at level 6 rarely gets there. Estimated: players almost never buy these 2nd, so the archive can't confirm them.

## 2026-11-28: every slot, not only 2nd

Nico: "Pen wouldn't just be 2nd, it could also be 1st or 3rd depending on situation". The run now compares the pen
or shred item with the planned item at the 1st, 2nd, 3rd and 4th decision (the 4th planned item is the champion's
most built other item of that damage type) and sweeps the resist at each. Clear slot breakpoints
(1st/2nd/3rd/4th): Void Staff 43/36/23/19, Cryptbloom 38/39/23/0, Bloodletter's 0/2/0/3, Lord Dominik's 11/9/3/2,
Mortal Reminder 10/8/7/2, Serylda's 8/5/9/2, Terminus 10/8/3/2, Black Cleaver 5/5/2/1 (132 champions). The engine
(penSecond) projects this game's resist at each slot from how tanky the enemy is now and moves the item to the slot
that wins: earlier vs a tanky team, later vs a squishy one.

Note: the team-average resist real games reach is narrow (5th-95th percentile at the 2nd decision: MR 37-56, armor
42-72), so most of these fire only against unusually tanky teams.

## 5th and 6th (2026-11-28)

Extended to all six buys (Nico: "What about 5th and 6th?"). Archive states: 5th decision level 16, 3,331 health,
118 armor, 73 MR; 6th: level 17, 3,725, 133, 82. The planned 4th to 6th items are the champion's most built other items
of the same damage type. Clear slot breakpoints (1st to 6th): Void Staff 43/36/23/19/14/4, Cryptbloom 38/39/23/6/9/2,
Bloodletter's 0/2/0/3/1/1, Lord Dominik's 11/9/3/3/3/0, Mortal Reminder 10/8/7/4/4/1, Serylda's 8/5/9/5/1/0,
Terminus 10/8/3/4/2/0, Black Cleaver 5/5/2/1/1/0. Not shipped: dropping a pen item out of the build when it loses at
every slot, since what replaces it would be a different build call, not a timing one.

## %-health items by enemy health (2026-11-30): not shipped

Nico: "Bork is another item to look at health breakpoints"; he chose "Liandry's now, BotRK later" (the simulator
over-rates BotRK holders by about 2.5 points of team damage in real games, simulator/tools/archive_check.py).
The same method was run for Liandry's Torment against the dummy's health (400 to 7,000) at each decision, also when it
is in the core (compared with the core's other items in order). 91 champions, clear slot breakpoints per slot
(1st to 6th): 34/44/41/47/30/20. Typical health at those decisions is 621/1,321/2,068/2,758/3,331/3,725.

It isn't shipped. Moving Liandry's earlier than the data's slot needs the enemy team at 1.5x the usual health or
more on every champion checked (Heimerdinger and Morgana 1.51x; most 2x to 10x). The tanky-team cut is 1.10x (about
the top 16% of games), so it would almost never fire. The other direction (later against a team that isn't tanky)
moved Rumble's and Udyr's first-item Liandry's to 5th or 6th, even against five tanks. The cause is that the
1st-decision dummy is level 1 with 621 health, where %-health damage is weakest. That contradicts what the
champions' own players buy, so it was dropped too. The existing breakpoints rule still lights Liandry's and BotRK as
options against a team with 10%+ more health than usual. Sweep log (private project files):
research/item-timing/liandry_health_sweep_2026-11-30.log.
