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
- `site_overcap.py` -> `site_overcap.json`: website card paths with average augment crit. 11 of 42 crit champions' paths
  pass 100% at their 4th crit item, by 11-26%. Simulator, weighted by how often they hold 0 / 1 / 2+ crit augments:
  keeping the crit item wins for 7 (Caitlyn LDR -13.1% if swapped, Lucian -15.0, Gangplank -11.9, Twitch -8.6,
  Tristana -5.7, Tryndamere -4.3, Xayah -3.3). The other 4 (Akshan, Jhin, Senna, Nilah) gain from the swap even with
  no crit augment, so that's the simulator preferring another item, not overcap, and real builds pick the crit item.
  Verdict: average augment crit doesn't change the website path.
