#!/usr/bin/env python3
"""One-at-a-time sweep of the simulator's hand-set model numbers against the archived games (research/weights).

Nico 2026-11-30: fit every weight and threshold to real matches. Each model number below is set by hand in
simulator/data/mayhem_rules.json; this moves one at a time (0.5x, 0.75x, 1.25x, 1.5x; chances capped at 1) and
scores the simulator against the 1,244 archived Mayhem games (simulator/tools/archive_check.py): per-player team
share error (mae_points), per-champion share error (champion_mae_points) and damage-type split error
(split_mae_points). A value is a candidate only when it improves the champion error AND doesn't worsen the other two;
candidates are then checked together before anything ships (the simulator thread owns shipping).

    python3 research/weights/sim_sweep.py PLAYERS DAMAGE [--out sim_sweep.json]
Aggregates only.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.join(HERE, "..", "..", "simulator")
PARAMS = ["dodge_chance", "reaction_time", "aim_lead", "focus_ramp", "surge_share", "surge_gap", "enemy_hit_chance",
          "enemy_ability_share", "in_range_damage_boost", "extra_hit_weight", "stasis_hp", "min_cooldown"]
CHANCES = {"dodge_chance", "enemy_hit_chance", "enemy_ability_share", "surge_share", "stasis_hp", "extra_hit_weight"}
ap = argparse.ArgumentParser()
ap.add_argument("players")
ap.add_argument("damage")
ap.add_argument("--out", default=os.path.join(HERE, "sim_sweep.json"))
A = ap.parse_args()
base_rules = json.load(open(os.path.join(SIM, "data", "mayhem_rules.json")))


def score(rules=None):
    args = [sys.executable, os.path.join(SIM, "tools", "archive_check.py"), A.players, A.damage]
    tmp = None
    if rules is not None:
        tmp = tempfile.NamedTemporaryFile("w", suffix=".json", dir=os.path.join(SIM, "data"), delete=False)
        json.dump(rules, tmp)
        tmp.close()
        args += ["--rules", tmp.name]
    out = subprocess.run(args, capture_output=True, text=True, cwd=SIM)
    if tmp:
        os.unlink(tmp.name)
    s = json.loads(out.stdout.splitlines()[0])
    return {"mae": s["share"]["mae_points"], "champion_mae": s["share"]["champion_mae_points"],
            "champion_spearman": s["share"]["champion_spearman"], "split_mae": s["type"]["split_mae_points"]}


res = {"base": score(), "params": {}}
print("base", res["base"], flush=True)
for p in PARAMS:
    x0 = base_rules["model"][p]
    rows = {}
    for f in (0.5, 0.75, 1.25, 1.5):
        x = x0 * f
        if p in CHANCES:
            x = min(1.0, x)
        if x == x0 or str(round(x, 4)) in rows:
            continue
        r = json.loads(json.dumps(base_rules))
        r["model"][p] = round(x, 4)
        rows[str(round(x, 4))] = sc = score(r)
        b = res["base"]
        sc["candidate"] = sc["champion_mae"] < b["champion_mae"] and sc["mae"] <= b["mae"] and sc["split_mae"] <= b["split_mae"]
        print(p, round(x, 4), sc, flush=True)
    res["params"][p] = {"now": x0, "tried": rows}
    json.dump(res, open(A.out, "w"), indent=1)
print("wrote", A.out)
