# Crit past 100% (2026-11-28)

Nico: "allow overcapping if it's worth it (not strictly against it if passive and stats are better)", and for the
website: "for each champ how much average crit they have beyond items (augments, anvils, etc) and whether it should
influence build we show". Mayhem turns crit past 100% into 0.75 Adaptive Force per 1%, so overcap isn't all lost.

- `augment_crit.py` -> `augment_crit.json`: average crit from augments per champion (AramHex 16.23, augment picks over
  the champion's games, ~4 augments per game; crit per augment from simulator/data/augments.json). Marksmen 16-26%
  (Lucian 26.1, Graves 23.2, Jinx 22.8, Zeri 16.6), fighters/assassins 4-14%. 37-58% of a marksman's games hold no crit
  augment. Anvil crit shards aren't in AramHex.
- `overcap_table.py` -> web/src/data/crit-overcap.json: in game (It's Critical), crit item vs its best non-crit swap.
  The engine's crit cap (critOvercapWorth) swaps only on a gain.
- `site_overcap.py` -> `site_overcap.json`: website card paths with average augment crit (Yun Tal counted at its
  stacked +25%; Data Dragon lists 0). 12 of 42 crit champions' paths
  pass 100% at their 4th crit item, by 11-26%. Simulator, weighted by how often they hold 0 / 1 / 2+ crit augments:
  keeping the crit item wins for 7 (Caitlyn LDR -13.1% if swapped, Lucian -15.0, Gangplank -11.9, Twitch -8.6,
  Tristana -5.7, Tryndamere -4.3, Xayah -3.3). The other 5 (Akshan, Jhin, Senna, Nilah, Sivir) gain from the swap even with
  no crit augment, so that's the simulator preferring another item, not overcap, and real builds pick the crit item.
  Verdict: average augment crit doesn't change the website path.

## Anvils and other non-item crit (Nico's live recordings, 60 games, 2026-11-10 to 11-27)

Live client championStats.critChance minus held items' crit, last snapshot, joined to each game's augments:
- No crit augment (48 games): mean 3.3% extra crit once a stacked Yun Tal is taken out. Of 43 clean games (not capped,
  no Yun Tal, no kit crit like Yasuo/Senna), 41 had exactly 0; Miss Fortune +33% (a +8% then a +25% step, fits anvil
  crit shards) and Singed +43%.
- With a crit augment (12 games): mean 35% extra (ex Yun Tal); one-off steps are almost always +25%.
- Yun Tal Wildarrows' passive stacks +25% crit that Data Dragon doesn't list.
So anvils add crit rarely (about 3% on average); augment crit dominates. Owner games only, small sample, estimated.
