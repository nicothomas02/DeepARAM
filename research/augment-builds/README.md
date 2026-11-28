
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

Nico chose Nashor's Tooth for Aurora with Ethereal Weapon. Simulator mean DPS (400 fights, seed 1), Nashor's first:

| build | 2 items | 3 items | 5 items |
|---|---|---|---|
| Nashor's + Lich Bane (+ Rabadon's, Shadowflame, Void Staff), Ethereal | 223 | 332 | 590 |
| Nashor's + Dusk and Dawn (same), Ethereal | 209 | 310 | 559 |

The simulator leaves out Dusk and Dawn's second on-hit (items.json note). Counted by hand it still trails: per
Spellblade proc Lich Bane adds 45% AP, Dusk and Dawn 10% AP plus one more Nashor's on-hit (15 + 15% AP), and Lich
Bane has 100 AP to its 60. Dusk and Dawn doesn't stack her passive faster either: Spirit Abjuration stacks come from
her basic attacks and abilities, and the wiki notes other on-hit applications (Guinsoo's Rageblade) don't add stacks,
so the repeat on-hit on the same attack shouldn't. Dusk and Dawn's edge is 300 health and the Spellblade heal.

## Sylas crit without crit augments (2026-11-28)

AramHex 16.23 (532,002 Sylas games, champion 48.5%): Rite of Ruin 7.6% of games, 52.3%, 11% of its buyers accounted for
by augments (Jeweled Gauntlet); Infinity Edge 5.0%, 30%; Essence Reaver 4.1%, 52.3%, 10%. Crit six-item builds: Rite of
Ruin, Endless Hunger, Infinity Edge, Void Staff, Essence Reaver, Death's Dance 50.4% +- 1.4 (5,107 games); with
Gluttonous Greaves in place of Endless Hunger 57.2% +- 1.9 (2,554). AP builds 47.0-53.6%. So most crit Sylas players
take no crit augment and still win at or above his average (correlation only). Mayhem's crit modifiers back it: base
crit damage 200% and crit past 100% turns into Adaptive Force (simulator/data/mayhem_rules.json). The simulator puts
the crit build 7% behind AP at three items and 19% at five, but it compares across roles (unreliable, Death's Dance
has no effect there).
