"""Does a personal DeepScore that weighs in-game stats (fit to each build) measure Nico's champions better than wins?
1. Stat model, fit on the other 9 players of every archived game (never Nico): win ~ public expectation (offset)
   + each stat's share of the team's total minus the champion+build baseline, with weights that scale with how big
   that stat usually is for the champion+build (a tank build's taken-damage share counts more where tanks soak).
2. For each of Nico's games: perf = the stat part of that model (logit points, team strength left out),
   resid = win - public expectation.
3. Per-champion scores: A wins (today's), B wins beyond team+champion expectation, C stats, D = B + C.
   Judged by split-half reliability and by predicting the other half's wins beyond expectation."""
import collections, math, sys
import numpy as np
import os
from load_all import load, STATS as BASE
MODE = os.environ.get("MODE", "")
STATS = [m + s for m in MODE.split(",") for s in BASE if s not in os.environ.get("DROP", "").split(",")]
if os.environ.get("SITE"): STATS = ["m_dmg", "s_tank", "m_heal", "m_kp", "m_dth"]

rng = np.random.default_rng(7)
rows = load()
others = [r for r in rows if not r["me"]]
mine = [r for r in rows if r["me"]]

# baselines per champion+build (others only), shrunk toward the build's mean; leave-one-out for others' own rows
K = 10
sty = collections.defaultdict(lambda: np.zeros(len(STATS) + 1))
cs = collections.defaultdict(lambda: np.zeros(len(STATS) + 1))
for r in others:
    v = np.array([1.0] + [r[s] for s in STATS])
    sty[r["style"]] += v; cs[(r["champ"], r["style"])] += v
def base(r, loo):
    s = sty[r["style"]].copy(); c = cs[(r["champ"], r["style"])].copy()
    if loo:
        v = np.array([1.0] + [r[x] for x in STATS]); s -= v; c -= v
    sm = s[1:] / max(1, s[0])
    return (c[1:] + K * sm) / (c[0] + K)
def feats(r, loo):
    b = base(r, loo); d = np.array([r[s] for s in STATS]) - b
    if os.environ.get("NOBUILD"): return d
    return np.r_[d, d * b * 5]  # stat deviation, and deviation scaled by how large that stat is for the champion+build

def logreg(X, y, off, iters=60, ridge=1.0):
    X1 = np.c_[np.ones(len(X)), X]; b = np.zeros(X1.shape[1])
    R = ridge * np.eye(len(b)); R[0, 0] = 1e-6
    for _ in range(iters):
        p = 1 / (1 + np.exp(-(off + X1 @ b)))
        H = X1.T @ (X1 * (p * (1 - p))[:, None]) + R
        b += np.linalg.solve(H, X1.T @ (y - p) - R @ b)
    return b

# public expectation: logistic on champion + comp, fit on others
Xo = np.array([[r["pub"], r["comp"]] for r in others]); yo = np.array([r["win"] for r in others], float)
be = logreg(Xo, yo, np.zeros(len(yo)), ridge=1e-6)
expect = lambda r: be[0] + be[1] * r["pub"] + be[2] * r["comp"]
off_o = np.array([expect(r) for r in others])
F_o = np.array([feats(r, True) for r in others])

def auc(s, y):
    o = np.argsort(s); rk = np.empty(len(s)); rk[o] = np.arange(len(s))
    pos = y == 1; return (rk[pos].sum() - pos.sum() * (pos.sum() - 1) / 2) / (pos.sum() * (~pos).sum())
def ll(p, y): return -np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))

# game-grouped 5-fold CV on others: how much do the stats add beyond the public expectation?
games = np.array([r["game"] for r in others]); ug = np.unique(games); rng.shuffle(ug)
fold = {g: i % 5 for i, g in enumerate(ug)}; fo = np.array([fold[g] for g in games])
P0, P1 = np.zeros(len(yo)), np.zeros(len(yo))
for k in range(5):
    tr, te = fo != k, fo == k
    b = logreg(F_o[tr], yo[tr], off_o[tr]); P1[te] = 1 / (1 + np.exp(-(off_o[te] + np.c_[np.ones(te.sum()), F_o[te]] @ b)))
    b0 = logreg(np.zeros((tr.sum(), 0)), yo[tr], off_o[tr]); P0[te] = 1 / (1 + np.exp(-(off_o[te] + b0[0])))
print(f"others: {len(others)} rows. held-out AUC expectation only {auc(P0, yo):.3f}, + stats {auc(P1, yo):.3f}; "
      f"logloss {ll(P0, yo):.4f} -> {ll(P1, yo):.4f}")
beta = logreg(F_o, yo, off_o)
names = STATS + [s + "*base" for s in STATS]
print("weights:", ", ".join(f"{n} {w:+.2f}" for n, w in zip(names, beta[1:])))

# Nico's games
perf = np.array([np.r_[0.0, feats(r, False)] @ beta for r in mine])  # stat part only, no intercept/offset
pexp = np.array([1 / (1 + math.exp(-(expect(r) + beta[0]))) for r in mine])
win = np.array([r["win"] for r in mine], float); resid = win - pexp
champ = np.array([r["champ"] for r in mine])
print(f"Nico: {len(mine)} games, win {win.mean():.3f}, expected {pexp.mean():.3f}, mean perf {perf.mean():+.3f} logit; "
      f"corr(perf, win) {np.corrcoef(perf, win)[0, 1]:.3f}, corr(perf, resid) {np.corrcoef(perf, resid)[0, 1]:.3f}")

mean_w = win.mean()
def scores(idx):
    out = {}
    by = collections.defaultdict(list)
    for i in idx: by[champ[i]].append(i)
    for c, ii in by.items():
        n = len(ii); ii = np.array(ii)
        out[c] = dict(n=n, A=(win[ii].sum() + 10 * mean_w) / (n + 10), B=resid[ii].sum() / (n + 10),
                      C=perf[ii].sum() / (n + 4), R=resid[ii].mean())
    return out
def wcorr(x, y, w):
    x, y, w = map(np.asarray, (x, y, w)); mx, my = np.average(x, weights=w), np.average(y, weights=w)
    return np.average((x - mx) * (y - my), weights=w) / math.sqrt(np.average((x - mx) ** 2, weights=w) * np.average((y - my) ** 2, weights=w))

# split halves, random within each champion, 300 reps
keys = ["A", "B", "C", "D", "E", "F"]
rel = collections.defaultdict(list); pred = collections.defaultdict(list)
by = collections.defaultdict(list)
for i, c in enumerate(champ): by[c].append(i)
big = [c for c, ii in by.items() if len(ii) >= 8]
for rep in range(300):
    h1, h2 = [], []
    for c in big:
        ii = rng.permutation(by[c]); h = len(ii) // 2; h1 += list(ii[:h]); h2 += list(ii[h:])
    s1, s2 = scores(h1), scores(h2)
    # D: B and C on one scale (each standardized across champions in half 1)
    for s in (s1, s2):
        bs = np.array([s[c]["B"] for c in big]); cs_ = np.array([s[c]["C"] for c in big])
        as_ = np.array([s[c]["A"] for c in big])
        for c in big:
            s[c]["D"] = (s[c]["B"] - bs.mean()) / bs.std() + (s[c]["C"] - cs_.mean()) / cs_.std()
            s[c]["E"] = (s[c]["A"] - as_.mean()) / as_.std() + (s[c]["C"] - cs_.mean()) / cs_.std()
            s[c]["F"] = (s[c]["A"] - as_.mean()) / as_.std() + 2 * (s[c]["C"] - cs_.mean()) / cs_.std()
    w = [min(s1[c]["n"], s2[c]["n"]) for c in big]
    for k in keys:
        rel[k].append(wcorr([s1[c][k] for c in big], [s2[c][k] for c in big], w))
        pred[k].append(wcorr([s1[c][k] for c in big], [s2[c]["R"] for c in big], w))
print(f"{len(big)} champions with 8+ games, random halves x300 (mean, 90% range):")
dif = np.array(pred["C"]) - np.array(pred["A"])
print(f"  C minus A (paired): {dif.mean():+.3f} (90% {np.percentile(dif, 5):+.2f}..{np.percentile(dif, 95):+.2f}), C better in {np.mean(dif > 0):.0%} of splits")
for k, lab in zip(keys, ["A wins (today)", "B wins beyond expectation", "C in-game stats", "D B + C", "E A + C", "F A + 2C"]):
    r_, p_ = np.array(rel[k]), np.array(pred[k])
    print(f"  {lab:28s} reliability {r_.mean():+.3f} ({np.percentile(r_, 5):+.2f}..{np.percentile(r_, 95):+.2f})   "
          f"predicts other half's wins beyond expectation {p_.mean():+.3f} ({np.percentile(p_, 5):+.2f}..{np.percentile(p_, 95):+.2f})")

# time split: first half of Nico's games -> second half
order = np.argsort([r["t"] for r in mine]); h = len(order) // 2
s1, s2 = scores(order[:h]), scores(order[h:])
both = [c for c in s1 if c in s2 and s1[c]["n"] >= 4 and s2[c]["n"] >= 4]
for s in (s1, s2):
    bs = np.array([s[c]["B"] for c in both]); cs_ = np.array([s[c]["C"] for c in both])
    as_ = np.array([s[c]["A"] for c in both])
    for c in both:
        s[c]["D"] = (s[c]["B"] - bs.mean()) / bs.std() + (s[c]["C"] - cs_.mean()) / cs_.std()
        s[c]["E"] = (s[c]["A"] - as_.mean()) / as_.std() + (s[c]["C"] - cs_.mean()) / cs_.std()
        s[c]["F"] = (s[c]["A"] - as_.mean()) / as_.std() + 2 * (s[c]["C"] - cs_.mean()) / cs_.std()
w = [min(s1[c]["n"], s2[c]["n"]) for c in both]
print(f"time split, {len(both)} champions with 4+ games in each half:")
for k in keys:
    print(f"  {k}: reliability {wcorr([s1[c][k] for c in both], [s2[c][k] for c in both], w):+.3f}  "
          f"predicts later wins beyond expectation {wcorr([s1[c][k] for c in both], [s2[c]['R'] for c in both], w):+.3f}")
np.save(f"/tmp/ps_perf{MODE}.npy", np.c_[champ, perf, win, pexp])
