#!/usr/bin/env python3
"""Bootstrap (resampling whole games) of ingame_fair.ts's per-state vectors: for each rule turned off, the change in the
followers-minus-others win-rate gap (pp, champion x k cells, same weighting as ingame_fair.ts) with a 95% interval.
    python3 research/weights/ingame_boot.py VEC.json [--n 1000]
"""
import argparse, json, random
from collections import defaultdict
ap = argparse.ArgumentParser(); ap.add_argument("vec"); ap.add_argument("--n", type=int, default=1000); A = ap.parse_args()
V = json.load(open(A.vec))
cell, game, win = V["cell"], V["game"], V["win"]
names = [k for k in V if k not in ("cell", "game", "win")]
by_game = defaultdict(list)
for i, g in enumerate(game): by_game[g].append(i)
games = list(by_game)

def gap(f, idx):
    c = defaultdict(lambda: [0, 0, 0, 0])  # others n, wins; followers n, wins
    for i in idx:
        t = c[cell[i]]; j = 2 if f[i] else 0; t[j] += 1; t[j + 1] += win[i]
    num = den = 0.0
    for a, aw, b, bw in c.values():
        if a and b:
            w = a * b / (a + b); num += w * (bw / b - aw / a); den += w
    return 100 * num / (den or 1)

allidx = list(range(len(cell)))
point = {n: gap(V[n], allidx) for n in names}
rnd = random.Random(7); boots = defaultdict(list)
for _ in range(A.n):
    idx = [i for g in (rnd.choice(games) for _ in games) for i in by_game[g]]
    b0 = gap(V["all_on"], idx)
    for n in names:
        if n != "all_on": boots[n].append(gap(V[n], idx) - b0)
out = {"all_on_pp": round(point["all_on"], 2), "games": len(games), "states": len(cell), "rules_off": {}}
for n in names:
    if n == "all_on": continue
    d = sorted(boots[n]); lo, hi = d[int(.025 * len(d))], d[int(.975 * len(d)) - 1]
    out["rules_off"][n] = {"delta_pp": round(point[n] - point["all_on"], 2), "ci95": [round(lo, 2), round(hi, 2)], "clear": lo > 0 or hi < 0}
print(json.dumps(out, indent=1))
