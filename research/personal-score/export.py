"""Write web/src/data/personal-play.json: the play-score model My Stats uses (lib/play-score.ts).
Fit on the other players in Nico's archived games (never his own rows): win ~ public expectation (offset) + each
per-minute stat minus that champion+build's usual (shrunk K games toward the build's usual). Builds come from items
(the biggest of AP / attack / defence item stats, 1,500+ gold items). Only aggregates and weights are written."""
import collections, json, os
import numpy as np
os.environ.setdefault("SITE", "1"); os.environ.setdefault("NOBUILD", "1"); os.environ.setdefault("MODE", "sitenb")
from load_all import load, item_family, PUB
STATS = ["m_dmg", "s_tank", "m_heal", "m_kp", "m_dth"]
K = 10
rows = [r for r in load() if not r["me"] and r["style"] != "none"]
sty = collections.defaultdict(lambda: np.zeros(6)); cs = collections.defaultdict(lambda: np.zeros(6))
for r in rows:
    v = np.array([1.0] + [r[s] for s in STATS]); sty[r["style"]] += v; cs[(r["champ"], r["style"])] += v
def base(r):
    v = np.array([1.0] + [r[s] for s in STATS]); s = sty[r["style"]] - v; c = cs[(r["champ"], r["style"])] - v
    return (c[1:] + K * s[1:] / s[0]) / (c[0] + K)
X = np.array([[r[s] for s in STATS] - base(r) for r in rows]); y = np.array([r["win"] for r in rows], float)
def logreg(X, y, off, ridge):
    X1 = np.c_[np.ones(len(X)), X]; b = np.zeros(X1.shape[1]); R = ridge * np.eye(len(b)); R[0, 0] = 1e-6
    for _ in range(60):
        p = 1 / (1 + np.exp(-(off + X1 @ b))); H = X1.T @ (X1 * (p * (1 - p))[:, None]) + R
        b += np.linalg.solve(H, X1.T @ (y - p) - R @ b)
    return b
E = np.array([[r["pub"], r["comp"]] for r in rows]); be = logreg(E, y, np.zeros(len(y)), 1e-6)
off = be[0] + E @ be[1:]
b = logreg(X, y, off, 1.0)
fam = item_family()
out = {
    "note": "My Stats play score (lib/play-score.ts): per-minute stats vs the champion+build's usual, weighted by how "
            "much each moved wins beyond champion and team strength. research/personal-score/export.py.",
    "stats": ["damage", "taken", "heal", "takedowns", "deaths"],
    "weights": [round(float(w), 4) for w in b[1:]],
    "k": K,
    "items": {str(i): ["ap", "ad", "tank"][int(np.argmax(f))] for i, f in sorted(fam.items())},
    "builds": {s: [round(float(x), 4) for x in v[1:] / v[0]] for s, v in sorted(sty.items())},
    "champions": {},
}
for (c, s), v in sorted(cs.items()):
    out["champions"].setdefault(str(c), {})[s] = [int(v[0])] + [round(float(x), 4) for x in v[1:] / v[0]]
json.dump(out, open(f"{PUB}/web/src/data/personal-play.json", "w"), separators=(",", ":"))
print("weights", dict(zip(out["stats"], out["weights"])), "champions", len(out["champions"]), "items", len(out["items"]))
