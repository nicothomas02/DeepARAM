#!/usr/bin/env python3
"""A typical ally for the simulator's ally gain (Nico 2026-11-30: count what enchanters, Ardent, Flowing Water,
Mandate and team buffs give allies). Allies aren't simulated, so a buff you give them is sized with an average
ally: its damage per second and what one more point of each stat adds to it.

Every champion's most-played real build (tools/real_builds.py) is simulated as is and with a stat added (--set
bonus_ad / bonus_ap / bonus_as / bonus_ah / bonus_onhit); the gain per point is averaged over champions weighted by
how often each is played (101.qq.com pick rate, data/cn/champions.json). Prints the "ally_reference" block for
simulator/data/mayhem_rules.json (model section), or writes it there with --write.

    python3 simulator/tools/ally_reference.py [--trials 2000] [--write]
"""
import argparse
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
R = os.path.dirname(SIM)
sys.path.insert(0, HERE)
from real_builds import load, real_build  # noqa: E402

# Big enough steps that the change stands out of a fight's noise; the gain per point is the change over the step.
STEPS = {"ad": ("bonus_ad", 60), "ap": ("bonus_ap", 80), "as": ("bonus_as", 0.4), "ah": ("bonus_ah", 40),
         "onhit": ("bonus_onhit", 50)}


def dps(champ, items, augs, trials, setting=None):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--json", "--trials", str(trials),
           "--threads", "1", "--seed", "7"]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    if setting:
        cmd += ["--set", setting]
    for _ in range(2):  # once more if a data file was being rewritten
        r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
        try:
            return json.loads(r.stdout)["builds"][0]["summary"]["mean_dps"]
        except (ValueError, KeyError, IndexError):
            pass
    raise RuntimeError(f"{champ}: {r.stderr.strip()[:200]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=2000)
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args()
    by_id, aug_by_id = load()
    pick = {c["champion_id"]: c.get("pick_rate") or 0 for c in json.load(open(os.path.join(R, "data", "cn", "champions.json")))["champions"]}
    jobs = []
    for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]:
        b = real_build(c, by_id, aug_by_id)
        if b and pick.get(c["champion_id"], 0) > 0:
            jobs.append((c["id"], b[0], b[1], pick[c["champion_id"]]))

    def run(j):
        base = dps(j[0], j[1], j[2], a.trials)
        return j, base, {k: (dps(j[0], j[1], j[2], a.trials, f"{key}={step}") - base) / step for k, (key, step) in STEPS.items()}

    with ThreadPoolExecutor(os.cpu_count()) as ex:
        rows = list(ex.map(run, jobs))
    w = sum(j[3] for j, _, _ in rows)
    ref = {"dps": sum(j[3] * b for j, b, _ in rows) / w}
    for k in STEPS:
        ref[f"per_{k}"] = sum(j[3] * g[k] for j, _, g in rows) / w
    ref = {k: round(v, 4) for k, v in ref.items()}
    ref["champions"] = len(rows)
    print(json.dumps(ref, indent=1))
    if a.write:
        p = os.path.join(SIM, "data", "mayhem_rules.json")
        rules = json.load(open(p))
        block = rules["model"].setdefault("ally_reference", {})
        block.update({k: v for k, v in ref.items() if k != "champions"})
        json.dump(rules, open(p, "w"), indent=2, ensure_ascii=False)
        open(p, "a").write("\n")


if __name__ == "__main__":
    main()
