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
