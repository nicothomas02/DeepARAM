#!/usr/bin/env python3
"""Can the simulator break near-ties between augments? (Nico 2026-11-29: "Try this fix and see if simulator can assist
in decision".) Same pairs as gaps.py augments (each champion's 10 most picked augments the simulator models, 300+
AramHex games, the real build with and without the augment, role score from item-purpose.json weights). For every
two augments of one champion, does the simulator order them the way their real win-rate lifts do?

Reports the share of pairs ordered the same way, overall and by how far apart the real lifts are in standard errors
(a pair inside the noise band can't be judged by real games, so agreement there is only measured on pairs whose
real gap is clear). If the simulator agrees well on clear pairs, it is evidence it could break the unclear ones.
    python3 research/deep-review/sim-vs-real/aug_agree.py [--trials 300] [--out aug-agree.json]
Aggregates only (public AramHex data and simulator output).
"""
import argparse, json, math, os, statistics as st, sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gaps  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--trials", type=int, default=300)
ap.add_argument("--out", default=os.path.join(HERE, "aug-agree.json"))
a = ap.parse_args()
R, SIM = gaps.R, gaps.SIM
by_id, aug_by_id = gaps.load()
augments = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
real_items = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
real = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "augments.json")))
weights = {role: r["weights"] for role, r in json.load(open(os.path.join(R, "web", "src", "data", "item-purpose.json")))["roles"].items()}
jobs = []
for c in champs:
    rb = gaps.real_build(c, by_id, aug_by_id)
    rr, ra = real.get(str(c["champion_id"])), real_items.get(str(c["champion_id"]))
    if not rb or not rr or not ra or c["role"] not in weights: continue
    base_items, augs = rb
    g0, w0 = ra["all"]; wr = w0 / g0
    cands = []
    for xid, (g, w) in rr.items():
        k = aug_by_id.get(int(xid))
        if g < gaps.MIN_GAMES or not k or k not in augments or "effects" not in augments[k] and "stats" not in augments[k]: continue
        p = w / g
        cands.append((g, k, int(xid), p - wr, math.sqrt(p * (1 - p) / g)))
    cands = sorted(cands, reverse=True)[:gaps.PER_CHAMP]
    if len(cands) < 5: continue
    for g, k, xid, lift, se in cands:
        rest = [x for x in augs if x != k][:3]
        jobs.append((c["id"], c["role"], k, lift, se, g, base_items, rest, rest + [k]))

def run(j):
    cid, role, k, lift, se, g, bi, ba, fa = j
    b, f = gaps.sim(cid, bi, ba, a.trials), gaps.sim(cid, bi, fa, a.trials)
    return None if not b or not f else (cid, role, k, lift, se, g, {m: f[m] - b[m] for m in gaps.RESULTS})

with ThreadPoolExecutor(os.cpu_count()) as ex:
    rows = [r for r in ex.map(run, jobs) if r]
by = defaultdict(list)
for r in rows: by[r[0]].append(r)
bins = defaultdict(lambda: [0, 0])
for cid, rs in by.items():
    if len(rs) < 5: continue
    w = weights[rs[0][1]]
    cols = {}
    for m in gaps.RESULTS:
        v = [r[6][m] for r in rs]; mu, sd = st.mean(v), st.pstdev(v)
        cols[m] = [(x - mu) / sd if sd > 0 else 0.0 for x in v]
    score = [sum(w[m] * cols[m][i] for m in gaps.RESULTS) for i in range(len(rs))]
    for i in range(len(rs)):
        for j in range(i + 1, len(rs)):
            if score[i] == score[j]: continue
            z = abs(rs[i][3] - rs[j][3]) / math.sqrt(rs[i][4] ** 2 + rs[j][4] ** 2)
            b = "<1" if z < 1 else "1-1.96" if z < 1.96 else "1.96-3" if z < 3 else "3+"
            same = (score[i] > score[j]) == (rs[i][3] > rs[j][3])
            bins[b][0] += same; bins[b][1] += 1
            bins["all"][0] += same; bins["all"][1] += 1
out = {"patch": patch, "trials": a.trials, "pairs": len(rows), "champions": len(by),
       "agree": {b: {"share": round(s / n, 3), "pairs": n} for b, (s, n) in sorted(bins.items())},
       "note": "share of two-augment pairs of one champion the simulator orders like their real win-rate lifts, by the real gap in standard errors"}
json.dump(out, open(a.out, "w"), indent=1)
print(json.dumps(out, indent=1))
