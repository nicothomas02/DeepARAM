"""Game-level held-out test (same format as research/personal-lean/champ_select.py): before each of Nico's games, score
his champion from EARLIER games only (A wins shrunk, C in-game stats shrunk, F A + 2C), then logistic win ~ public
expectation (offset) + score, fit on games 200..half, logloss on the second half. Champion bootstrap for the gain CI.
Reads /tmp/ps_perf<MODE>.npy written by score_test.py (columns champ, perf, win, pexp; time order = load order)."""
import os, collections, numpy as np
from load_all import load
MODE = os.environ.get("MODE", "m_")
A = np.load(f"/tmp/ps_perf{MODE}.npy"); champ, perf, win, pexp = A[:, 0].astype(int), A[:, 1], A[:, 2], A[:, 3]
n = len(win); half = n // 2
seen = collections.defaultdict(lambda: [0, 0.0, 0.0]); tot = [0, 0.0]
F = np.zeros((n, 3))
for i in range(n):
    g, w, p = seen[champ[i]]; mw = tot[1] / tot[0] if tot[0] else 0.5
    F[i] = [(w + 10 * mw) / (g + 10) - mw, p / (g + 4), 0]
    seen[champ[i]][0] += 1; seen[champ[i]][1] += win[i]; seen[champ[i]][2] += perf[i]; tot[0] += 1; tot[1] += win[i]
F[:, 2] = F[:, 0] / F[200:half, 0].std() + 2 * F[:, 1] / F[200:half, 1].std()
off = np.log(pexp / (1 - pexp))
def fit(X, y, o):
    X1 = np.c_[np.ones(len(X)), X]; b = np.zeros(X1.shape[1])
    for _ in range(50):
        p = 1 / (1 + np.exp(-(o + X1 @ b))); H = X1.T @ (X1 * (p * (1 - p))[:, None]) + 1e-6 * np.eye(len(b))
        b += np.linalg.solve(H, X1.T @ (y - p))
    return b
def ll(b, X, y, o):
    p = 1 / (1 + np.exp(-(o + np.c_[np.ones(len(X)), X] @ b))); return -(y * np.log(p) + (1 - y) * np.log(1 - p))
tr, te = slice(200, half), slice(half, n)
b0 = fit(np.zeros((half - 200, 0)), win[tr], off[tr]); base = ll(b0, np.zeros((n - half, 0)), win[te], off[te])
rng = np.random.default_rng(3); ct = champ[te]; uc = np.unique(ct)
res = {}
for j, lab in enumerate(["A wins (today)", "C in-game stats", "F A + 2C"]):
    b = fit(F[tr, j:j + 1], win[tr], off[tr]); l = ll(b, F[te, j:j + 1], win[te], off[te]); res[lab] = base - l
    boots = []
    for _ in range(1000):
        pick = rng.choice(uc, len(uc)); idx = np.concatenate([np.where(ct == c)[0] for c in pick])
        boots.append((base[idx] - l[idx]).mean() * 1000)
    print(f"{lab:18s} coef {b[1]:+.2f}  held-out logloss gain x1000 {(base - l).mean() * 1000:+.1f} "
          f"(95% {np.percentile(boots, 2.5):+.1f}..{np.percentile(boots, 97.5):+.1f})")
d = res["C in-game stats"] - res["A wins (today)"]; boots = []
for _ in range(1000):
    pick = rng.choice(uc, len(uc)); idx = np.concatenate([np.where(ct == c)[0] for c in pick]); boots.append(d[idx].mean() * 1000)
print(f"C minus A: {d.mean() * 1000:+.1f} (95% {np.percentile(boots, 2.5):+.1f}..{np.percentile(boots, 97.5):+.1f})")
