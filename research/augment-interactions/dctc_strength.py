"""Don't Change the Channel strength per champion, for the engine's shieldAugments rule (Nico 2026-12-06: "Make sure
serpents fang also considers don't change the channel along with effectiveness on champ using it (asol extremely powerful
with q not ending)").

Input: dctc-shield-by-champ.json (simulator: the augment's shield per fight on each pool champion's usual build, five-enemy
fight, seeds 7-10, from /tmp/rc/dctc.py's run) and AramHex (the augment's win rate vs the champion's average).
A champion's channel shield is strong when the simulator gives it 1,000+ shield per fight AND real games don't lean
against it (win vs the champion's average >= 0): the simulator alone overrates some (Xerath 1,406 per fight, real -2.7).
    python3 research/augment-interactions/dctc_strength.py [--in file]
Writes web/src/data/dctc-strength.json.
"""
import json, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
a = sys.argv
src = a[a.index("--in") + 1] if "--in" in a else "/mnt/project-files/research/augment-interactions/dctc-shield-by-champ.json"
CUT, REAL = 1000, 0.0
rows = json.load(open(src))
champs = {r["champ"]: {"shield_per_fight": r["shield_per_fight"], "real_win_vs_avg": (r["aramhex"] or [None, None])[1],
                       "games": (r["aramhex"] or [None, None, None])[2]} for r in rows}
strong = sorted(c for c, v in champs.items() if v["shield_per_fight"] >= CUT and v["real_win_vs_avg"] is not None and v["real_win_vs_avg"] >= REAL)
out = {"note": "Don't Change the Channel: simulator shield per fight (usual build, 5 enemies, seeds 7-10) and AramHex win vs the "
               "champion's average. strong = 1,000+ shield per fight and real games not leaning against (>= 0 pts). "
               "research/augment-interactions/dctc_strength.py",
       "cut_shield": CUT, "strong": strong, "champions": champs}
json.dump(out, open(os.path.join(ROOT, "web/src/data/dctc-strength.json"), "w"), indent=1)
print(strong)
