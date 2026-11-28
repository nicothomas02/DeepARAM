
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
