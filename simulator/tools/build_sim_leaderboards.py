#!/usr/bin/env python3
"""Write viewer/replay-data/leaderboards.json: the Simulator's leaderboards (damage, damage taken, damage
mitigated, healing, shielding, heals and shields for allies, crowd control), one row per champion.

Fairness. Each champion fights with the build its players use most (its most-played full build and its four
most-picked augments, tools/real_builds.py), not the Simulator's own best build: a build search finds builds
that lean on whatever the model gets wrong (on patch 16.23 its best builds ranked champions 0.45 against their
real damage share, the real builds 0.66, and the best builds underrated mages and assassins by up to 18
percentile points). Every fight is the default Mayhem teamfight: enemy teams drawn by Mayhem pick rate, fights
of the usual length that end when you fall, enemies at their usual range and build, so damage over several
targets, range and being fought back all count. A training dummy (tools/build_dummy_dps.py) leaves those out
and ranked the real builds 0.59.

Each leaderboard is checked against real games where a real number exists (damage: the champion's real damage
share; damage taken and mitigated: the real share of damage taken), with 95% intervals from resampling the
champions, and the file keeps how far each role sits above or below its real place, so the page can say what
is left.

    python3 tools/build_sim_leaderboards.py [--trials 300] [--out viewer/replay-data/leaderboards.json]
"""
import argparse
import concurrent.futures as cf
import csv
import json
import os
import random
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIM = HERE.parent
sys.path.insert(0, str(HERE))
from real_builds import R, load as load_ids, rank, real_build, spearman  # noqa: E402

# Summary fields shown, by the name the leaderboard uses.
METRICS = {
    "dps": "mean_dps",
    "damage_taken": "damage_taken",
    "damage_mitigated": "damage_mitigated",
    "healing": "healing",
    "shielding": "shielding",
    "ally_heal_shield": "heal_shield_out",
    "cc_seconds": "cc_hard_seconds",
    "time_alive": "time_alive",
}
BOOT = 2000


def run(c, by_id, aug_by_id, trials, seed):
    b = real_build(c, by_id, aug_by_id)
    if not b:
        return None
    items, augs = b
    args = [str(SIM / "mayhem_sim"), "--champ", c["id"], "--items", ",".join(items), "--json", "--trials", str(trials),
            "--threads", "1", "--seed", str(seed)]
    if augs:
        args += ["--augs", ",".join(augs)]
    out = subprocess.run(args, capture_output=True, text=True, check=True, cwd=SIM)
    s = json.loads(out.stdout)["builds"][0]["summary"]
    row = {"champion": c["id"], "role": c.get("role"), "items": items, "augments": augs}
    row.update({k: round(float(s.get(v) or 0), 2) for k, v in METRICS.items()})
    return row


def check(xs, ys, seed=1):
    """Spearman rank correlation with a 95% bootstrap interval (champions resampled)."""
    rng, n, vals = random.Random(seed), len(xs), []
    for _ in range(BOOT):
        idx = [rng.randrange(n) for _ in range(n)]
        vals.append(spearman([xs[i] for i in idx], [ys[i] for i in idx]))
    vals.sort()
    return {"rho": round(spearman(xs, ys), 3), "n": n, "ci95": [round(vals[int(0.025 * BOOT)], 3), round(vals[int(0.975 * BOOT) - 1], 3)]}


def role_bias(rows, sim, real):
    """Mean (simulated percentile - real percentile) per role: above 0, the role ranks higher than in real games."""
    ps, pr = rank(sim), rank(real)
    n = max(1, len(rows) - 1)
    out = {}
    for r, a, b in zip(rows, ps, pr):
        out.setdefault(r["role"], []).append((a - b) / n)
    return {k: {"bias": round(sum(v) / len(v), 3), "n": len(v)} for k, v in sorted(out.items())}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=300)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", type=Path, default=SIM / "viewer" / "replay-data" / "leaderboards.json")
    a = ap.parse_args()
    champs = json.load(open(SIM / "data" / "champions.json"))["champions"]
    by_id, aug_by_id = load_ids()
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
        rows = [r for r in ex.map(lambda c: run(c, by_id, aug_by_id, a.trials, a.seed), champs) if r]
    rows.sort(key=lambda r: (-r["dps"], r["champion"]))

    # Real numbers to check against: damage share (champions.json cn) and share of damage taken (CN table).
    share = {c["id"]: (c.get("cn") or {}).get("damage_share") for c in champs}
    cid = {c["id"]: str(c["champion_id"]) for c in champs}
    tank = {r["champion_id"]: float(r["avg_tank_ratio"]) for r in csv.DictReader(open(f"{R}/data/cn/champions.csv")) if r.get("avg_tank_ratio")}
    dmg = [r for r in rows if share.get(r["champion"])]
    tk = [r for r in rows if cid[r["champion"]] in tank]
    real_dmg = [share[r["champion"]] for r in dmg]
    real_tank = [tank[cid[r["champion"]]] for r in tk]
    checks = {
        "dps": {**check([r["dps"] for r in dmg], real_dmg), "against": "damage_share",
                "role_bias": role_bias(dmg, [r["dps"] for r in dmg], real_dmg)},
        "damage_taken": {**check([r["damage_taken"] for r in tk], real_tank), "against": "damage_taken_share"},
        "damage_mitigated": {**check([r["damage_mitigated"] for r in tk], real_tank), "against": "damage_taken_share"},
    }
    patch = None
    try:
        patch = list(csv.DictReader(open(f"{R}/data/cn/history/patches.csv")))[-1]["patch"]
    except (OSError, KeyError, IndexError):
        pass
    a.out.write_text(json.dumps({"scenario": "teamfight", "builds": "most_played", "trials": a.trials, "seed": a.seed,
                                 "patch": patch, "checks": checks, "champions": rows}, separators=(",", ":")) + "\n")
    print(f"{len(rows)} champions -> {a.out}; damage vs real {checks['dps']['rho']} {checks['dps']['ci95']}, "
          f"taken {checks['damage_taken']['rho']}, mitigated {checks['damage_mitigated']['rho']}")


if __name__ == "__main__":
    main()
