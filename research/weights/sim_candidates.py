#!/usr/bin/env python3
"""Re-check sim_sweep.py's candidates on fresh seeds and together (research/weights, 2026-11-30).
archive_check.py runs the simulator with seed 7; simseed.sh swaps in $SEED. Aggregates only.
    python3 research/weights/sim_candidates.py PLAYERS DAMAGE [--out sim_candidates.json]
"""
import argparse, json, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.join(HERE, "..", "..", "simulator")
ap = argparse.ArgumentParser(); ap.add_argument("players"); ap.add_argument("damage")
ap.add_argument("--out", default=os.path.join(HERE, "sim_candidates.json")); A = ap.parse_args()
base = json.load(open(f"{SIM}/data/mayhem_rules.json"))
CONF = {
 "base": {},
 "dodge.5625": {"dodge_chance": 0.5625},
 "react.375": {"reaction_time": 0.375},
 "react.5": {"reaction_time": 0.5},
 "dodge+react": {"dodge_chance": 0.5625, "reaction_time": 0.375},
 "all4": {"dodge_chance": 0.5625, "reaction_time": 0.375, "aim_lead": 0.75, "min_cooldown": 1.125},
}
res = {}
for seed in ("11", "23", "7"):
    for name, ch in CONF.items():
        r = json.loads(json.dumps(base)); r["model"].update(ch)
        t = tempfile.NamedTemporaryFile("w", suffix=".json", dir=f"{SIM}/data", delete=False); json.dump(r, t); t.close()
        out = subprocess.run([sys.executable, f"{SIM}/tools/archive_check.py", A.players, A.damage, "--rules", t.name, "--sim", os.path.join(HERE, "simseed.sh")],
              capture_output=True, text=True, cwd=SIM, env={**os.environ, "SEED": seed})
        os.unlink(t.name)
        s = json.loads(out.stdout.splitlines()[0])
        res[f"{seed} {name}"] = v = {"mae": s["share"]["mae_points"], "champion_mae": s["share"]["champion_mae_points"],
            "spearman": s["share"]["champion_spearman"], "split_mae": s["type"]["split_mae_points"]}
        print(seed, name, v, flush=True)
        json.dump(res, open(A.out, "w"), indent=1)
