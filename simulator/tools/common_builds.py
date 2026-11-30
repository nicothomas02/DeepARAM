#!/usr/bin/env python3
"""Precomputed Simulator results for every champion's most-played real builds (Nico 2026-11-29: precompute common
builds on idle compute), so the apps and pages can show them without running the simulator, above all during a game.

For each champion: its TOP most-played full builds (data/cn/builds, public AramHex data), each with the champion's
four most-picked modeled augments (tools/real_builds.py), simulated in Realistic and in Simple (realistic=0) mode.
Builds with fewer than four items the simulator models are left out. Pick rates are kept; win rates are not.

    python3 simulator/tools/common_builds.py [--top 5] [--trials 300] [--out viewer/replay-data/common-builds.json]
"""
import argparse
import concurrent.futures as cf
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
ROOT = os.path.dirname(SIM)
sys.path.insert(0, HERE)
from real_builds import load  # noqa: E402

KEEP = ("mean_dps", "ci95", "single_target_dps", "time_alive", "survival_rate", "damage_per_fight", "damage_taken_per_s",
        "healing", "shielding", "cc_seconds")
MODES = {"realistic": [], "simple": ["--set", "realistic=0"]}


def run(job):
    champ, items, augs, trials, extra = job
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--json", "--trials", str(trials), "--threads", "1",
           "--seed", "7", "--items", ",".join(items)] + (["--augs", ",".join(augs)] if augs else []) + extra
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM, timeout=300)
    try:
        s = json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError):
        return None
    return {k: s[k] for k in KEEP if k in s}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--top", type=int, default=5)
    ap.add_argument("--trials", type=int, default=300)
    ap.add_argument("--out", default=os.path.join(SIM, "viewer", "replay-data", "common-builds.json"))
    a = ap.parse_args()
    by_id, aug_by_id = load()
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    jobs, meta = [], []
    for c in champs:
        f = os.path.join(ROOT, "data", "cn", "builds", f"{c['champion_id']}.json")
        if not os.path.exists(f):
            continue
        b = json.load(open(f))
        augs = [aug_by_id[x["id"]] for x in sorted(b["augments"]["all"], key=lambda x: -x["pick_rate"])
                if x["id"] in aug_by_id][:4]
        n = 0
        for fb in b["items"].get("full_builds", []):
            items = [by_id[i] for i in fb["items"] if i in by_id]
            if len(items) < 4:
                continue
            for mode, extra in MODES.items():
                jobs.append((c["id"], items, augs, a.trials, extra))
                meta.append((c["id"], tuple(items), tuple(augs), fb.get("pick_rate"), mode))
            n += 1
            if n >= a.top:
                break
    with cf.ProcessPoolExecutor(os.cpu_count()) as ex:
        results = list(ex.map(run, jobs, chunksize=8))
    out = {}
    for (champ, items, augs, pick, mode), res in zip(meta, results):
        builds = out.setdefault(champ, [])
        row = next((x for x in builds if x["items"] == list(items)), None)
        if row is None:
            row = {"items": list(items), "augments": list(augs), "pick_rate": pick}
            builds.append(row)
        row[mode] = res
    failed = sum(1 for r in results if r is None)
    with open(a.out, "w") as f:
        json.dump({"trials": a.trials, "top": a.top, "champions": out}, f, separators=(",", ":"))
        f.write("\n")
    print(json.dumps({"champions": len(out), "builds": sum(len(v) for v in out.values()), "failed_runs": failed}))
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
