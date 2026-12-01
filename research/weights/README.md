# Fitting engine and simulator numbers to real games (2026-11-30)

Nico asked to fit every hand-set weight and threshold to real match outcomes. Correlational throughout (house rule);
aggregates only. Archive = 1,244 Mayhem games (archive-players/-teams/-damage exports).

| Script | What it tests | Result |
|---|---|---|
| `rule_ablation.ts` | Each engine rule off, default champion-page cards (via `rule-audit/dump-cards.ts`, `OFF=`) | Only mustCore moves cards; fair test shows no difference |
| `ingame_fair.ts` + `ingame_boot.py` | Replays 37,596 archive states (after finished item 1-4, with the augments held then): do players whose next item matches the plan win more, with each rule on vs off | Followers +1.15 pp (95% CI -0.2 to 2.5). Turning off any tested rule moves that by -0.06 to +0.35 pp, every CI crosses 0 (`ingame_boot.json`). No rule change justified at this sample size; rerun as the archive grows |
| `sim_sweep.py` | Each simulator model number in `simulator/data/mayhem_rules.json` at 0.5-1.5x, scored by `simulator/tools/archive_check.py` | Candidates: dodge_chance lower, reaction_time higher (aim_lead, min_cooldown +0.01 only) |
| `sim_candidates.py` (+ `simseed.sh`) | Candidates on seeds 11, 23, 7 and together | Skillshots landing more often helps on every seed: reaction_time 0.5 gives champion share error 2.42-2.44 -> 2.34-2.38, rank correlation .71-.72 -> .74-.75, share error 5.84 -> 5.71, type split 11.09 -> 10.95. Dodge and reaction time are one lever; change one. Shipping belongs to the simulator thread |

Simulator results -> real win-rate gaps are calibrated once, in `simulator/tools/calibration.py` (simulator thread);
engine rules that compare raw simulator gaps should read its predicted gap once it lands.
