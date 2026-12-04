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
  stacked +25%; Data Dragon lists 0). 12 of 42 crit champions' paths pass 100%, by 11-26%. Every crit item in the path
  competes (Nico 2026-11-28: "compare all crit items before making decision"): each one swapped for each non-crit
  option, simulator, weighted by how often players hold 0 / 1 / 2+ crit augments; the best swap per champion:
  - No swap gains (keep every crit item): Tristana, Tryndamere, Gangplank, Lucian, Xayah (Navori -3.3%: its cooldown
    passive keeps it on Xayah).
  - Gains only with a crit augment, a real overcap case: Caitlyn's Hexoptics C44 -> Axiom Arc (-0.5% with none, +7.2%
    with one; +3.9% expected).
  - Gains even with no crit augment, so the simulator prefers another item regardless of overcap and real builds pick
    the crit item: Sivir (Navori), Akshan and Jhin (Rapid Firecannon), Senna (Statikk Shiv), Nilah (Collector),
    Twitch (Fiendhunter Bolts).
  Verdict: no website path change; Caitlyn's is the one candidate (simulator only).

## Anvils and other non-item crit (Nico's live recordings, 60 games, 2026-11-10 to 11-27)

Live client championStats.critChance minus held items' crit, last snapshot, joined to each game's augments:
- No crit augment (48 games): mean 3.3% extra crit once a stacked Yun Tal is taken out. Of 43 clean games (not capped,
  no Yun Tal, no kit crit like Yasuo/Senna), 41 had exactly 0; Miss Fortune +33% (a +8% then a +25% step, fits anvil
  crit shards) and Singed +43%.
- With a crit augment (12 games): mean 35% extra (ex Yun Tal); one-off steps are almost always +25%.
- Yun Tal Wildarrows' passive stacks +25% crit that Data Dragon doesn't list.
So anvils add crit rarely (about 3% on average); augment crit dominates. Owner games only, small sample, estimated.

## Burst and time alive (2026-11-29)

Nico asked whether items count for more than damage (range, burst, move speed). overcap_table.py now needs a swap to
gain 2%+ mean DPS and keep the simulator's short-fight DPS (burst) and time alive within 1%; range and move speed still
aren't valued (no kiting in the simulator). 93 of 121 crit items keep. Caitlyn's Hexoptics C44 -> Axiom Arc fails
(and the simulator assumes her R lands, where tanks can block it), so her card and in-game path keep Hexoptics.

## Sell order past 100% crit (2026-12-04)

Nico: "for crit champs could we add a small indicator that shows priority of their crit items (to know which to sell
if overcapped)". `crit_sell_order.py` -> web/src/data/crit-sell-order.json (lib/crit-sell.ts): for the 44 champions
whose card or another build style holds 2+ crit items (site crit tags; Yasuo and Yone left out), each crit item they
may hold is swapped, with It's Critical, for each of the champion's usual non-crit later picks; a swap's value is its
change in mean DPS and burst plus time alive, 600 fights x 2 seeds. It's measured in the default fight mix and in full
5v5 fights (mixed team, five tanks, five mages); an item's sell value is the LOWER of the two averages, so it sells early
only if the swap pays in both. Highest first.
- Why the lower of the two: Nico 12-04, on Runaan's Hurricane: "it gives an effect that stats alone can't replace". Its
  bolts are worth little in a skirmish and a lot in a teamfight; the mix alone sold it first, 5v5 alone kept it last.
- Keep last: Lord Dominik's on 29 of 44, Runaan's on 8 (of the 9 champions who hold it; Aphelios second to last),
  Infinity Edge on 6. Sell first: Hexoptics C44 13, The Collector 13.
- Against a tanky team (the engine's "Vs high health" trigger), its proven items (Lord Dominik's) move to the back in
  the desktop app and overlay: Nico's "LDR first if Giant Slayer is needed". Simulator 5-tank column and the archive
  (hp_counter_test.py) agree.
- Checked against Nico's order (LDR if Giant Slayer is needed > Runaan's > IE > LDR if Terminus can replace > Yun Tal):
  - Runaan's high and Yun Tal sold before IE/LDR/Runaan's: the simulator agrees on Zeri, Jinx, Twitch, Sivir, Tristana;
    not on Yunara, who keeps Yun Tal 2nd (selling it costs about 12 in both settings).
  - "IE over LDR when Terminus can replace LDR": the simulator disagrees on all 14 champions tested (selling LDR for
    Terminus loses more than selling IE, even vs five mages; e.g. Zeri -22 vs -9 in the mix). Not encoded.
- Not counted: the simulator lands every basic attack, so a skillshot attack (Zeri's Burst Fire) never misses and
  Runaan's homing bolts get no credit for consistency. Range isn't valued (no kiting). Estimated.
- Shown as a small number on crit items: site build card (and the crit picker's path), desktop app (owned items once
  live crit is 100%+), in-game overlay ("Sell X" when past 100% with every item slot full).
