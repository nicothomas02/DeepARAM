#!/usr/bin/env python3
"""Where the simulator and real games disagree, for items and augments (Nico 2026-11-29: "If real games differ
from simulator, look more into it. See if there's other places where they disagree").

Pairs, as in research/item-purpose/fit_purpose.py: each champion's real build (simulator/tools/real_builds.py)
and its most held Legendary items (items held at game end, 300+ AramHex games) or most picked augments the
simulator models (300+ games). For each pair the simulator runs the real build with and without the item or
augment and records the change in damage per fight and time alive; the role's fitted score from the item pages
(web/src/data/item-purpose.json weights over the same results, z-scored within the champion) gives the sim value.

Real value: the pair's win-rate lift over the champion's (shrunk by 400 games). Correlated, not causal.

Gap for an item or augment: over the champions that hold it, the mean of (real rank - simulated rank) within
the champion, as a share of the champion's list (+ = the simulator rates it higher than real games do). Listed
with 4+ champions, largest first, with the same gap for damage alone and time alive alone so the cause can be
read (a survival effect, a damage effect, or both).

    python3 research/deep-review/sim-vs-real/gaps.py items|augments [--trials 600] [--out gaps-items.json]
Writes only aggregates (public AramHex data and simulator output).
"""
import argparse
import json
import os
import statistics as st
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from real_builds import load, real_build  # noqa: E402

MIN_GAMES, PRIOR, PER_CHAMP, MIN_CHAMPS = 300, 400, 10, 4
RESULTS = ["damage", "alive", "taken", "mitigated", "healing", "shielding", "heal_shield_out", "cc"]


def sim(champ, items, augs, trials):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--trials", str(trials),
           "--seed", "7", "--threads", "1", "--json"]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try:
        s = json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError):
        return None
    return {"damage": s["damage_per_fight"], "alive": s["time_alive"], "taken": s["damage_taken"],
            "mitigated": s["damage_mitigated"], "healing": s["healing"], "shielding": s["shielding"],
            "heal_shield_out": s["heal_shield_out"], "cc": s["cc_seconds"]}


def ranks(v):
    """Rank 0 = largest, ties averaged, scaled to 0..1 over the list."""
    order = sorted(range(len(v)), key=lambda i: -v[i])
    r = [0.0] * len(v)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 / max(1, len(v) - 1)
        i = j + 1
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["items", "augments"])
    ap.add_argument("--trials", type=int, default=600)
    ap.add_argument("--out")
    a = ap.parse_args()
    by_id, aug_by_id = load()
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    augments = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    real_items = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
    real = real_items if a.kind == "items" else json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "augments.json")))
    site = json.load(open(os.path.join(R, "web", "src", "data", "item-purpose.json")))
    weights = {role: r["weights"] for role, r in site["roles"].items()}

    jobs = []
    for c in champs:
        rb = real_build(c, by_id, aug_by_id)
        rr, ra = real.get(str(c["champion_id"])), real_items.get(str(c["champion_id"]))
        if not rb or not rr or not ra or c["role"] not in weights:
            continue
        base_items, augs = rb
        games, wins = ra["all"]
        wr = wins / games
        table = rr["items"] if a.kind == "items" else rr
        cands = []
        for xid, (g, w) in table.items():
            if g < MIN_GAMES:
                continue
            if a.kind == "items":
                k = by_id.get(int(xid))
                if not k or items[k].get("slot") != "legendary":
                    continue
            else:
                k = aug_by_id.get(int(xid))
                if not k or k not in augments:
                    continue
            cands.append((g, k, int(xid), (w / g - wr) * g / (g + PRIOR)))
        cands = sorted(cands, reverse=True)[:PER_CHAMP]
        if len(cands) < 5:
            continue
        for g, k, xid, lift in cands:
            if a.kind == "items":
                rest = [i for i in base_items if i != k]
                boots = [i for i in rest if items[i].get("slot") == "boots"][:1]
                base = boots + [i for i in rest if items[i].get("slot") != "boots"][:4]
                jobs.append((c["id"], c["role"], k, xid, lift, g, base, augs, base + [k], augs))
            else:
                rest = [x for x in augs if x != k][:3]
                jobs.append((c["id"], c["role"], k, xid, lift, g, base_items, rest, base_items, rest + [k]))

    def run(j):
        cid, role, k, xid, lift, g, bi, ba, fi, fa = j
        b, f = sim(cid, bi, ba, a.trials), sim(cid, fi, fa, a.trials)
        return None if not b or not f else (cid, role, k, xid, lift, g, {m: f[m] - b[m] for m in RESULTS})

    with ThreadPoolExecutor(os.cpu_count()) as ex:
        rows = [r for r in ex.map(run, jobs) if r]

    by_champ = defaultdict(list)
    for r in rows:
        by_champ[r[0]].append(r)
    per = defaultdict(lambda: {"score": [], "damage": [], "alive": [], "champs": [], "lift": [], "name": None})
    for cid, rs in by_champ.items():
        if len(rs) < 5:
            continue
        w = weights[rs[0][1]]
        cols = {}
        for m in RESULTS:
            v = [r[6][m] for r in rs]
            mu, sd = st.mean(v), st.pstdev(v)
            cols[m] = [(x - mu) / sd if sd > 0 else 0.0 for x in v]
        score = [sum(w[m] * cols[m][i] for m in RESULTS) for i in range(len(rs))]
        real_r = ranks([r[4] for r in rs])
        for key, vals in (("score", score), ("damage", [r[6]["damage"] for r in rs]), ("alive", [r[6]["alive"] for r in rs])):
            sr = ranks(vals)
            for i, r in enumerate(rs):
                per[r[2]][key].append(real_r[i] - sr[i])
        for r in rs:
            per[r[2]]["champs"].append(cid)
            per[r[2]]["lift"].append(r[4])
            per[r[2]]["name"] = r[2]
    out = []
    for k, p in per.items():
        n = len(p["champs"])
        if n < MIN_CHAMPS:
            continue
        out.append({"key": k, "champions": n, "gap": round(st.mean(p["score"]), 3),
                    "gap_damage": round(st.mean(p["damage"]), 3), "gap_alive": round(st.mean(p["alive"]), 3),
                    "real_lift_points": round(100 * st.mean(p["lift"]), 2),
                    "share_sim_higher": round(sum(1 for x in p["score"] if x > 0) / n, 2)})
    out.sort(key=lambda o: -abs(o["gap"]) * min(o["champions"], 20) ** 0.5)
    report = {"kind": a.kind, "patch": patch, "trials": a.trials, "pairs": len(rows),
              "note": "gap = mean over champions of (real rank - sim rank) as a share of the list; + = the simulator rates it higher",
              "gaps": out}
    print(f"{a.kind} {patch}: {len(rows)} pairs, {len(out)} with {MIN_CHAMPS}+ champions")
    print(f"{'key':28} {'n':>3} {'gap':>6} {'dmg':>6} {'alive':>6} {'real':>6} {'sim>':>5}")
    for o in out[:40]:
        print(f"{o['key']:28} {o['champions']:>3} {o['gap']:>+6.2f} {o['gap_damage']:>+6.2f} {o['gap_alive']:>+6.2f} "
              f"{o['real_lift_points']:>+6.2f} {o['share_sim_higher']:>5.2f}")
    if a.out:
        with open(a.out, "w") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
