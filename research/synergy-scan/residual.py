#!/usr/bin/env python3
"""Pair lifts that are left once build style is taken out: which two augments feed each other, not just "both are tank
augments". Per champion the pair lift is fitted with one effect per augment (some augments do better in any pair) plus
the overlap of the two augments' item shifts (how much their holders move toward the same build); what is left is
pooled over champions and must agree on both patches.

    python3 research/synergy-scan/residual.py pairs_old pairs_new items_new old new out.json
"""
import collections, json, math, os, sys
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import lifts, load, pool

po, pn, it, vo, vn, dest = sys.argv[1:7]
items = load(it)["champions"]
vec = {}
for cid, c in items.items():
    base = {r[0]: r[1] for r in c["base"]}
    for a, rows in c["augments"].items():
        d = {r[0]: r[1] - base.get(r[0], 0) for r in rows}
        for i, s in base.items():
            if i not in d: d[i] = -s if s < 0.04 else 0.0
        vec[(cid, int(a))] = d
def overlap(cid, a, b):
    x, y = vec.get((cid, a)), vec.get((cid, b))
    return None if not x or not y else sum(v * y.get(i, 0) for i, v in x.items())

def residuals(raw, v):
    tab = lifts(load(raw), load(os.path.join(ROOT, f"data/cn/augment_perf/{v}.json")), 500)
    by = collections.defaultdict(list)
    for (a, b), cs in tab.items():
        for cid, (l, var, n) in cs.items(): by[cid].append((a, b, l, var, n))
    out, betas = collections.defaultdict(dict), []
    for cid, rows in by.items():
        ids = sorted({x for r in rows for x in r[:2]}); pos = {x: i for i, x in enumerate(ids)}
        if len(rows) < 2 * len(ids): continue
        ov = [overlap(cid, a, b) for a, b, *_ in rows]
        X = np.zeros((len(rows), len(ids) + 2)); y = np.array([r[2] for r in rows])
        w = np.array([1 / math.sqrt(r[3] + 1.0) for r in rows])
        for i, (a, b, *_r) in enumerate(rows):
            X[i, pos[a]] = X[i, pos[b]] = 1
            X[i, -2] = ov[i] or 0; X[i, -1] = ov[i] is None
        P = np.diag([0.7] * len(ids) + [1e-3, 1e-3])  # light ridge on the augment effects
        beta = np.linalg.solve((X * w[:, None] ** 2).T @ X + P, (X * w[:, None] ** 2).T @ y)
        betas.append(beta[-2]); r = y - X @ beta
        for (a, b, l, var, n), e, o in zip(rows, r, ov): out[(a, b)][cid] = (float(e), var, n, l)
    print(v, "median style slope", round(float(np.median(betas)), 2), "points per unit overlap; positive on", sum(b > 0 for b in betas), "of", len(betas))
    return out

A, B = residuals(po, vo), residuals(pn, vn)
rules = {}
for r in load(os.path.join(ROOT, "data/estimates/augment_synergy.json"))["champions"].values():
    for p in r: rules[(min(p["a"], p["b"]), max(p["a"], p["b"]))] = p.get("points") or 9
res = []
for k in set(A) & set(B):
    a, b = [x[:3] for x in A[k].values()], [x[:3] for x in B[k].values()]
    if min(len(a), len(b)) < 4: continue
    (m0, s0, _), (m1, s1, _) = pool(a), pool(b)
    w0, w1 = s0 ** -2, s1 ** -2
    top = sorted(((x[0], c, x[2], x[3]) for c, x in B[k].items()), reverse=True)
    raw = sum(x[3] / x[1] for x in B[k].values()) / sum(1 / x[1] for x in B[k].values())
    res.append({"a": k[0], "b": k[1], "resid": (m0 * w0 + m1 * w1) / (w0 + w1), "se": (w0 + w1) ** -0.5, "old": m0, "new": m1, "raw": raw,
                "champs": len(b), "games": sum(x[2] for x in b), "rule": rules.get(k), "top": [[c, e, n, l] for e, c, n, l in top[:5]], "bottom": [[c, e, n, l] for e, c, n, l in top[-3:]]})
o, n = np.array([r["old"] for r in res]), np.array([r["new"] for r in res])
print(len(res), "pairs, residual patch correlation", round(float(np.corrcoef(o, n)[0, 1]), 2))
json.dump(res, open(dest, "w"))
