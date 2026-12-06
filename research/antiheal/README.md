# Who should build anti-heal and Serpent's Fang (research, 2026-11-28)

Two champion rankings meant to settle "who on our team builds it" arguments. Research only: nothing on the
site or apps uses them yet. Report (Claude Doc): https://claude.ai/artifact/U11Sr6CwxGg59YoQTWWBrg

## Result
- `rankings.json`: 148 champions with 40+ archive games. `antiheal` and `fang_ad` are 0-100 percentiles;
  read them in 20-point tiers (bootstrap noise about 11 points for anti-heal, 6 for Fang).
- Anti-heal top: Hecarim, Karthus, Sivir, Maokai, Nami, Rumble. Bottom: Renata Glasc, Karma, Zilean, Rengar, Fiora.
- Serpent's Fang (AD champions): melee carriers lead (Hecarim, Sion, Talon, Xin Zhao, Wukong) because Shield
  Reaver is 50% melee / 35% ranged (item bin 6695: ShieldShred/ShieldWounds 50, *Range 35, DebuffDuration 3).

## Method
- Measure (`real.py`): for every enemy death in 1,268 archive games (all ten players), which champions appear in
  the victim's death recap (`victimDamageReceived`, type OTHER). Reach = share of enemy deaths a champion
  damaged. Split-half agreement 0.70 (0.83 for the full set). Weighting deaths by the victim's healing ranks
  almost the same (0.90) but is noisier, so it is not used.
- Item numbers (16.23 item bin): Morello, Mortal Reminder, Chempunk Chainsword, Thornmail all 40% Wounds for 3 s.
  Thornmail only triggers when an enemy auto-attacks you, so tank scores fit it less.
- `item` = the Grievous Wounds item that champion's players buy most (public 16.23 build counts); no win rates used.
- Simulator side check (`run_sim.py`, `analyze.py`): each kit with its most-played real build, no augments,
  five unkillable enemies for 15 s, Wounds uptime counted from replay traces. Agreement with real reach is only
  0.24 because the engine books a damage-over-time spell (Rumble Q, Malzahar E) as one damage event, so it is
  kept as a column and left out of the score.

## Rerun
```sh
make -C simulator mayhem_sim
export AH_WORK=/tmp/antiheal AH_ARCHIVE=<DeepARAM-PC archive folder with games/ and timelines/>
python3 research/antiheal/run_sim.py && python3 research/antiheal/analyze.py
python3 research/antiheal/real.py && python3 research/antiheal/rank.py
```
The archive (games + timelines) lives on the XPS in DeepARAM-PC/archive; it is private and not in this repo.

## Follow-ups (2026-11-28)
- Items and augments (`lift_collect.py`, `lift.py` -> `lift.json`): within-champion reach with vs without each
  final item / augment, relative to the median item or augment (correlation, not proof). Top: Unending Despair
  +4.1, Heartsteel +3.2, Liandry's +2.2, Thornmail +2.2 points of reach; Typhoon +2.5, Tank Engine +2.4,
  Magic Missile +1.4. Tiers are about 2 points of reach apart.
- Ranged poke vs Fang's 35% cut: ranged AD reach 0.666 vs melee 0.635 (needs +43% to break even). Simulator with
  enemies hitting back (`run_sim_live.py`, `analyze_live.py` -> `fang_live_sim.json`): ranged 0.83 vs melee 0.93
  enemies wounded at once over 18 s. Poke does not make up the gap.

## Healing calibration (2026-11-29, `calibrate_healing.py`)
Enemy team healing per minute against its five champions' average, 2,482 team-games. Teams that bought anti-heal
faced MORE healing (0 buyers 0.91, 1 buyer 1.01, 3 buyers 1.17 of expected): players buy it against heavy healers,
so the raw comparison can't measure the item. Among games with one buyer, a top-tier buyer (70+) left 0.978 of
expected healing against 1.039 for a weak one (under 40): about 6% less, the expected direction, but the slope's
95% interval crosses zero (-0.145 to +0.039 per 0.10 reach), so it does not change the scores. Shields can't be
checked: the saved games carry no shield totals.

## Site (`export_site.py` -> web/src/data/build-who.json)
Tier List > Champions > Best pick: the best-placed teammate for anti-heal (with the item their players buy) and for
Serpent's Fang (AD only), plus the top 10 and bottom 10 of each. Scores stay hidden.

## Serpent's Fang: does melee really apply it more? (2026-11-30, `fang_apply.py`)
Shield Reaver triggers on any damage to an enemy champion, abilities included (wiki), and its strength follows the
holder's attack type at the moment of the hit: 50% melee, 35% ranged. A melee champion's ranged ability (Kha'Zix W)
still cuts 50%.
- Melee AD champions are in the death recap of 0.635 of enemy deaths, ranged ones 0.666: ranged reach only 5% more,
  far from the 43% they would need (50/35). The best ranged reach (Sivir 0.731) is below the 0.91 that would match
  the median melee champion. Melee champions are not more dependent on basic attacks: 35.5% of their hits on
  dying enemies were abilities only (Kha'Zix 54%), against 32.9% for ranged.
- Form switchers now count each hit in the form it was dealt (spell names in the recap; Kayle ranged from level 6):
  Gnar is in melee form for 30% of his hits, Jayce 62%, Nidalee 33%, Elise 34%, Kayle 12%. Gnar drops from 90 to
  41 on the Fang list and Jayce from 70 to 43; the rest moves by noise.
- Draw Your Sword (ranged champion becomes melee): reach unchanged in those games (0.665 vs 0.667 for the same
  champions, 169 games), so a ranged champion that took it is a top Fang user (Jhin, Lucian, Varus 98, Samira 100,
  Caitlyn 69). It is a per-game pick, so the ranking leaves it out and the site says it in the note.
- OK Boomerang: no extra reach for AD champions (-0.9 points, within noise); its damage is not named in the recap,
  so the data can't show whether it triggers Shield Reaver. Typhoon +2.1, Scopier Weapons +1.3.
- Simulator with enemies hitting back agrees on the group (melee 0.93 vs ranged 0.86 enemies hit at once) but not
  per champion (rank agreement 0.04 with real reach), so it stays out of the score.
- Not measurable: whether the hit landed on a shielded enemy (the saved games carry no shield totals).

## Heal profile (2026-12-06, used by the engine)
`heal_profile.py` -> `web/src/data/heal-profile.json`: each champion's median healing per minute (totalHeal, heals on
allies included) in the owner archive, and the cut for "heals a lot" (80th percentile of champions). The engine's
kitHealers rule counts an enemy at or above the cut as a healer even with no sustain item (Nico 2026-12-06: Sylas W and
Illaoi healed a lot with no healing augments, and the Morgana build never offered anti-heal).
