"""Augment x item WIN shift from the archive (all ten players of each game): how much more an item is worth to holders
of an augment than to the same champion's other players, in win points:
  delta(A, I) = sum_c w_c * ([WR(I, A) - WR(no I, A)] - [WR(I, no A) - WR(no I, no A)]) / sum_c w_c
within champion c, w_c = 1 / var_c. Empirical-Bayes shrink toward 0 with tau^2 = var(delta) - mean(se^2) over pairs.
`fold` keeps games with game % 2 == fold (the other fold scores the replay: cross-fitting), or all.
   python3 aug_win_shift.py PLAYERS out.json [fold]
"""
import json, sys, math
from collections import defaultdict

MIN_CELL = int(sys.argv[4]) if len(sys.argv) > 4 else 5
players = json.load(open(sys.argv[1]))
fold = int(sys.argv[3]) if len(sys.argv) > 3 else None
rows = [r for r in players if r.get("items_in_order") and (fold is None or r["game"] % 2 == fold)]
by_champ = defaultdict(list)
for r in rows: by_champ[r["champion_id"]].append(r)

cells = defaultdict(lambda: [0.0, 0.0])  # (A, I) -> [sum w*d, sum w]
for c, rs in by_champ.items():
    items = defaultdict(set); augs = defaultdict(set)
    for j, r in enumerate(rs):
        for i in set(x % 10000 for x in r["items_in_order"]): items[i].add(j)
        for a in set(r["augments"]): augs[a].add(j)
    allj = set(range(len(rs)))
    for a, H in augs.items():
        if len(H) < 5: continue
        N = allj - H
        for i, B in items.items():
            g = [H & B, H - B, N & B, N - B]
            if min(len(x) for x in g) < MIN_CELL: continue
            wr = [sum(rs[j]["win"] for j in x) / len(x) for x in g]
            d = (wr[0] - wr[1]) - (wr[2] - wr[3])
            var = sum(max(p * (1 - p), 0.1) / len(x) for p, x in zip(wr, g))
            cells[(a, i)][0] += d / var; cells[(a, i)][1] += 1 / var
est = {k: (s / w, math.sqrt(1 / w)) for k, (s, w) in cells.items() if w > 0}
ds = [d for d, _ in est.values()]; ses = [se for _, se in est.values()]
m = sum(ds) / len(ds)
tau2 = max(1e-6, sum((d - m) ** 2 for d in ds) / len(ds) - sum(se * se for se in ses) / len(ses))
out = {"about": __doc__.split("\n")[0], "fold": fold, "tau": round(100 * math.sqrt(tau2), 2), "pairs": {}}
for (a, i), (d, se) in est.items():
    s = tau2 / (tau2 + se * se)
    out["pairs"].setdefault(str(a), {})[str(i)] = [round(100 * d * s, 2), round(100 * se * math.sqrt(s), 2), round(100 * d, 1), round(100 * se, 1)]
json.dump(out, open(sys.argv[2], "w"))
print("pairs", len(est), "tau pts", out["tau"], "mean raw", round(100 * m, 2))
