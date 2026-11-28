
## Augment-free base path (2026-11-28, tested, not shipped)

Nico: "determine their core build to start ignoring augments (which can then change depending on augments)".
augment_driven.py estimates the share of a champion's buyers of an item that augment holders account for
(AramHex 16.23 augment picks x pooled archive item shifts, z >= 3), written to web/src/data/augment-driven.json.
Trial: the card's six-item build pick skipped builds holding an item at or above a threshold (must-haves kept),
live card paths dumped before/after and scored with research/build-path/card_fair.py (fair test, plus an
augment-aware version that counts the items a player's own augments pull in as on the path).

| threshold | paths changed | fair test (pp, SE) | augment-aware (pp, SE) |
|---|---|---|---|
| 0.8 | 10 | -0.3 +- 0.4 | -0.4 +- 0.3 |
| 0.5 | 25 | -0.9 +- 0.5 | -1.1 +- 0.4 |

Worse at both cuts, and several swaps fail the sanity rule (Blitzcrank's and Gnar's AP builds turn into tank and AD
builds because Stormsurge reads as "Upgrade Stormsurge-driven"). The pooled shift assumes an augment moves every
champion alike; it over-attributes items that champions build anyway. Not shipped; would need per-champion shifts
(about 70 archived players per champion is too thin today).

## Aurora with Ethereal Weapon: Lich Bane or Dusk and Dawn beside Nashor's (2026-11-28)

Nico chose Nashor's Tooth for Aurora with Ethereal Weapon. Simulator (rebuilt from current source; the checked-in
binary was stale and gave higher numbers, same order), 800 fights, seed 1, Nashor's first, with Ethereal Weapon. The
"+heal" rows add Dusk and Dawn's Spellblade heal (10% AP + 3% bonus health) and its second on-hit, which the
simulator leaves out (scratch build, not committed):

| build | 3 items: mean DPS / time alive / damage per fight | 5 items |
|---|---|---|
| Nashor's + Lich Bane (+ Rabadon's, Shadowflame, Void Staff) | 250 / 8.2 s / 2,056 | 445 / 10.6 s / 4,697 |
| Nashor's + Dusk and Dawn (same) | 225 / 8.5 s / 1,898 | 403 / 10.8 s / 4,368 |
| Nashor's + Dusk and Dawn, +heal | 230 / 8.7 s / 2,006 | 415 / 11.4 s / 4,737 |
| card (Blackfire, Shadowflame, Rabadon's, Stormsurge, Void Staff), no gain from Ethereal | 220 | 382 / 9.8 s / 3,742 |

With its heal Dusk and Dawn keeps Aurora alive 0.85 s longer at five items (+8%) and matches Lich Bane's damage per
fight (+0.9%), at 7% less damage per second; at three items Lich Bane is ahead on both. Dusk and Dawn doesn't stack
her passive faster: Spirit Abjuration stacks come from her basic attacks and abilities, and the wiki notes other
on-hit applications (Guinsoo's Rageblade) don't add stacks.

## Sylas crit without crit augments (2026-11-28)

AramHex 16.23 (532,002 Sylas games, champion 48.5%): Rite of Ruin 7.6% of games, 52.3%, 11% of its buyers accounted for
by augments (Jeweled Gauntlet); Infinity Edge 5.0%, 30%; Essence Reaver 4.1%, 52.3%, 10%. Crit six-item builds: Rite of
Ruin, Endless Hunger, Infinity Edge, Void Staff, Essence Reaver, Death's Dance 50.4% +- 1.4 (5,107 games); with
Gluttonous Greaves in place of Endless Hunger 57.2% +- 1.9 (2,554). AP builds 47.0-53.6%. So most crit Sylas players
take no crit augment and still win at or above his average (correlation only). Mayhem's crit modifiers back it: base
crit damage 200% and crit past 100% turns into Adaptive Force (simulator/data/mayhem_rules.json). The simulator puts
the crit build 8% behind AP at three items and 19% at five, but it compares across roles (unreliable, Death's Dance
has no effect there).
