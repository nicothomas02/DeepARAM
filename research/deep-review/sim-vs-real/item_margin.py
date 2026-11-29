#!/usr/bin/env python3
"""How big must a simulator item gain be before real games agree with it? (rules audit row 1, Nico 2026-11-29: the
fixed 2% MARGIN in research/breakpoints is hand-set.)

Pairs as gaps.py items: each champion's real build (4 items + boots, simulator/tools/real_builds.py) plus one of its 10
most held Legendary items (300+ AramHex games). The simulator scores each completed build in five-enemy fights at level
16 with the role's fitted item-purpose weights; for two items x, y of one champion the simulator gap is upgrade_timing's
rel (weighted relative change of build+x over build+y, in %). Real: the holders' win-rate gap, with its standard error.
Correlated, not causal: holders differ in more than the item.

For pairs whose real gap is clear (2+ SE), reports the share the simulator orders the same way, by the size of the
simulator gap. The margin is the smallest simulator gap from which agreement is clearly above a coin flip.
    python3 research/deep-review/sim-vs-real/item_margin.py [--trials 400] [--out item-margin.json]
Aggregates only (public AramHex data and simulator output).
"""
import argparse, json, math, os, subprocess, sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gaps  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--trials", type=int, default=400)
ap.add_argument("--out", default=os.path.join(HERE, "item-margin.json"))
a = ap.parse_args()
R, SIM = gaps.R, gaps.SIM
METRIC = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
          "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds"}
by_id, aug_by_id = gaps.load()
items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
real = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
weights = {role: r["weights"] for role, r in json.load(open(os.path.join(R, "web", "src", "data", "item-purpose.json")))["roles"].items()}


def sim(champ, build, augs):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(build), "--trials", str(a.trials),
           "--seed", "7", "--threads", "1", "--json", "--set", "level=16,enemy_level=16,team_size=5"]
    if augs: cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try: return json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError): return None


def rel(w, p, q):
    """upgrade_timing.rel: weighted relative change of build p over build q, in %."""
    ms = [m for m, wt in w.items() if wt and q.get(METRIC[m], 0) > 0]
    den = sum(abs(w[m]) for m in ms)
    return 100 * sum(w[m] * (p[METRIC[m]] / q[METRIC[m]] - 1) for m in ms) / den if den else 0.0


jobs = []
for c in champs:
    rb = gaps.real_build(c, by_id, aug_by_id)
    ra = real.get(str(c["champion_id"]))
    if not rb or not ra or c["role"] not in weights: continue
    base_items, augs = rb
    cands = []
    for xid, (g, w) in ra["items"].items():
        k = by_id.get(int(xid))
        if g < gaps.MIN_GAMES or not k or items[k].get("slot") != "legendary": continue
        p = w / g
        cands.append((g, k, p, math.sqrt(p * (1 - p) / g)))
    cands = sorted(cands, reverse=True)[:gaps.PER_CHAMP]
    if len(cands) < 5: continue
    for g, k, p, se in cands:
        rest = [i for i in base_items if i != k]
        boots = [i for i in rest if items[i].get("slot") == "boots"][:1]
        base = boots + [i for i in rest if items[i].get("slot") != "boots"][:4]
        if k in base: continue
        jobs.append((c["id"], c["role"], k, p, se, base + [k], augs))


def run(j):
    s = sim(j[0], j[5], j[6])
    return None if not s else j[:5] + (s,)


with ThreadPoolExecutor(os.cpu_count()) as ex:
    rows = [r for r in ex.map(run, jobs) if r]
by = defaultdict(list)
for r in rows: by[r[0]].append(r)
EDGES = [0, 0.5, 1, 2, 3, 4, 6, 10, 1e9]
bins = defaultdict(lambda: [0, 0])
for cid, rs in by.items():
    w = weights[rs[0][1]]
    for i in range(len(rs)):
        for j in range(i + 1, len(rs)):
            z = abs(rs[i][3] - rs[j][3]) / math.sqrt(rs[i][4] ** 2 + rs[j][4] ** 2)
            if z < 2: continue
            g = rel(w, rs[i][5], rs[j][5])
            if g == 0: continue
            same = (g > 0) == (rs[i][3] > rs[j][3])
            b = next(f"{lo:g}-{hi:g}" if hi < 1e9 else f"{lo:g}+" for lo, hi in zip(EDGES, EDGES[1:]) if lo <= abs(g) < hi)
            bins[b][0] += same; bins[b][1] += 1
out = {"patch": patch, "trials": a.trials, "builds": len(rows), "champions": len(by), "agree_by_sim_gap": {}}
for lo, hi in zip(EDGES, EDGES[1:]):
    b = f"{lo:g}-{hi:g}" if hi < 1e9 else f"{lo:g}+"
    s, n = bins[b]
    if n: out["agree_by_sim_gap"][b] = {"share": round(s / n, 3), "pairs": n, "low95": round(s / n - 1.96 * math.sqrt(.25 / n), 3)}
out["note"] = "pairs of one champion's items with a clear real gap (2+ SE); share the simulator orders the same way, by simulator gap in %"
json.dump(out, open(a.out, "w"), indent=1)
print(json.dumps(out, indent=1))
