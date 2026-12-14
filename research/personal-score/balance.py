"""Nico 2026-12-11: personal champion DeepScore shouldn't overweight anything; balance performance vs other players
on the champion, in-game contribution (damage, tanking, ally healing, CC), games played and win rate.
Per game every stat is a z-score against that champion+build's usual (others only, shrunk K toward the build), so all
stats share one unit. Compares stat weightings and win-rate/play blends on held-out per-game AUC in other players,
split-half reliability of Nico's champion scores, prediction of the other half's wins beyond expectation, and how much
of the champion score each part explains (dominance share = cov(part, total) / var(total), sums to 100%)."""
import collections, math, os, numpy as np
from load_all import load
rng = np.random.default_rng(11)
S = ["m_dmg", "s_tank", "m_mit", "m_heal", "units", "m_cc", "m_kp", "m_dth"]
LAB = ["damage", "taken", "mitigated", "healing", "units healed", "CC", "takedowns", "deaths"]
rows = [r for r in load() if r["style"] != "none"]
oth = [r for r in rows if not r["me"]]; mine = [r for r in rows if r["me"]]
K = 10
sty = collections.defaultdict(lambda: np.zeros(1 + 2 * len(S))); cs = collections.defaultdict(lambda: np.zeros(1 + 2 * len(S)))
for r in oth:
    v = np.array([r[s] for s in S]); sty[r["style"]] += np.r_[1, v, v * v]; cs[(r["champ"], r["style"])] += np.r_[1, v, v * v]
def z(r, loo):
    v = np.array([r[s] for s in S]); a = sty[r["style"]].copy(); c = cs[(r["champ"], r["style"])].copy()
    if loo: a -= np.r_[1, v, v * v]; c -= np.r_[1, v, v * v]
    n = len(S); m = a[1:1 + n] / a[0]; m2 = a[1 + n:] / a[0]
    b = (c[1:1 + n] + K * m) / (c[0] + K)
    if os.environ.get("CHAMPSD"):  # spread of that champion+build, shrunk toward the build's
        sd = np.sqrt(np.maximum((c[1 + n:] + K * m2) / (c[0] + K) - b * b, 1e-9))
    else:
        sd = np.sqrt(np.maximum(m2 - m * m, 1e-9))
    return (v - b) / sd
# champion's usual share of its team's total per stat (role emphasis), from load_all team shares
share = collections.defaultdict(lambda: np.zeros(6)); shn = collections.Counter()
for r in oth:
    share[r["champ"]] += [r["dmg"], r["tank"], r["heal"], r["cc"], r["kp"], r["dth"]]; shn[r["champ"]] += 1
def role(c):  # weight multipliers per stat in S: damage, taken, mitigated (tank share), healing, units (heal share), CC
    s = (share[c] + 5 * 0.2) / (shn[c] + 5) / 0.2
    return np.array([s[0], s[1], s[1], s[2], s[2], s[3], 1, 1])
Zo = np.array([z(r, True) for r in oth]); Zm = np.array([z(r, False) for r in mine])
Ro = np.array([role(r["champ"]) for r in oth]); Rm = np.array([role(r["champ"]) for r in mine])
y = np.array([r["win"] for r in oth], float)
def logreg(X, y, off, ridge=1.0, it=60):
    X1 = np.c_[np.ones(len(X)), X]; b = np.zeros(X1.shape[1]); R = ridge * np.eye(len(b)); R[0, 0] = 1e-6
    for _ in range(it):
        p = 1 / (1 + np.exp(-(off + X1 @ b))); H = X1.T @ (X1 * (p * (1 - p))[:, None]) + R
        b += np.linalg.solve(H, X1.T @ (y - p) - R @ b)
    return b
E = np.array([[r["pub"], r["comp"]] for r in oth]); be = logreg(E, y, np.zeros(len(y)), 1e-6)
off = be[0] + E @ be[1:]
offm = be[0] + np.array([[r["pub"], r["comp"]] for r in mine]) @ be[1:]
def auc(s, y):
    o = np.argsort(s); rk = np.empty(len(s)); rk[o] = np.arange(len(s)); pos = y == 1
    return (rk[pos].sum() - pos.sum() * (pos.sum() - 1) / 2) / (pos.sum() * (~pos).sum())
g = np.array([r["game"] for r in oth]); ug = np.unique(g); rng.shuffle(ug); fd = {x: i % 5 for i, x in enumerate(ug)}
fo = np.array([fd[x] for x in g])

def cap(w, c):
    w = w.copy()
    for _ in range(50):
        t = np.abs(w).sum(); over = np.abs(w) > c * t
        if not over.any(): break
        w[over] = np.sign(w[over]) * c * (t - np.abs(w[over]).sum()) / (1 - c * over.sum()) if c * over.sum() < 1 else np.sign(w[over])
    return w
SIGN = np.array([1, 1, 1, 1, 1, 1, 1, -1.0])
SITE5 = [0, 1, 3, 6, 7]
def weighting(name, Z, R, w_fit):
    if name == "now (fitted, 5 stats)": return Z[:, SITE5] @ w_fit["site"]
    if name == "fitted, 8 stats": return Z @ w_fit["all"]
    if name == "fitted, capped 25%": return Z @ cap(w_fit["all"], 0.25)
    if name == "equal": return Z @ SIGN
    if name == "equal, role-weighted": return (Z * R) @ SIGN
    if name == "results only (takedowns, deaths)": return Z[:, [6, 7]] @ np.array([1, -1.0])
    if name == "contribution only (role-weighted)": return (Z[:, :6] * R[:, :6]).sum(1)
NAMES = ["now (fitted, 5 stats)", "fitted, 8 stats", "fitted, capped 25%", "equal", "equal, role-weighted",
         "results only (takedowns, deaths)", "contribution only (role-weighted)"]
def fitw(idx):
    return {"site": logreg(Zo[idx][:, SITE5], y[idx], off[idx])[1:], "all": logreg(Zo[idx], y[idx], off[idx])[1:]}
W = fitw(np.arange(len(y)))
print("fitted weights per 1 SD (all 8):", ", ".join(f"{l} {w:+.3f}" for l, w in zip(LAB, W["all"])))
print("fitted, capped 25%:            ", ", ".join(f"{l} {w:+.3f}" for l, w in zip(LAB, cap(W["all"], 0.25))))
print("now, 5 stats per 1 SD:          ", ", ".join(f"{LAB[i]} {w:+.3f}" for i, w in zip(SITE5, W["site"])))
# held-out AUC in others (each weighting's single scale fitted in-fold)
P = {}
for n in NAMES:
    pr = np.zeros(len(y))
    for k in range(5):
        tr, te = fo != k, fo == k; wf = fitw(np.where(tr)[0])
        s_tr = weighting(n, Zo[tr], Ro[tr], wf); s_te = weighting(n, Zo[te], Ro[te], wf)
        b = logreg(s_tr[:, None], y[tr], off[tr], 1e-6); pr[te] = off[te] + b[0] + b[1] * s_te
    P[n] = auc(pr, y)
P0 = auc(off, y)
# Nico's champion scores
win = np.array([r["win"] for r in mine], float); pexp = 1 / (1 + np.exp(-offm)); resid = win - pexp
champ = np.array([r["champ"] for r in mine]); by = collections.defaultdict(list)
for i, c in enumerate(champ): by[c].append(i)
big = [c for c, ii in by.items() if len(ii) >= 8]
mw = win.mean()
def champ_scores(idx, play, a, b):
    out = {}; bb = collections.defaultdict(list)
    for i in idx: bb[champ[i]].append(i)
    A = {c: (win[ii].sum() + 10 * mw) / (len(ii) + 10) for c, ii in bb.items()}
    C = {c: play[ii].sum() / (len(ii) + 4) for c, ii in bb.items()}
    R = {c: resid[ii].mean() for c, ii in bb.items()}
    cl = [c for c in big if c in bb]; av = np.array([A[c] for c in cl]); cv = np.array([C[c] for c in cl])
    for c in cl:
        out[c] = (a * (A[c] - av.mean()) / av.std() + b * (C[c] - cv.mean()) / max(cv.std(), 1e-9), R[c], len(bb[c]))
    return out
def wcorr(x, y, w):
    x, y, w = map(np.asarray, (x, y, w)); mx, my = np.average(x, weights=w), np.average(y, weights=w)
    return np.average((x - mx) * (y - my), weights=w) / math.sqrt(np.average((x - mx) ** 2, weights=w) * np.average((y - my) ** 2, weights=w))
def evaluate(play, a, b, reps=300):
    rel, pre = [], []
    for _ in range(reps):
        h1, h2 = [], []
        for c in big:
            ii = rng.permutation(by[c]); h = len(ii) // 2; h1 += list(ii[:h]); h2 += list(ii[h:])
        s1, s2 = champ_scores(h1, play, a, b), champ_scores(h2, play, a, b)
        w = [min(s1[c][2], s2[c][2]) for c in big]
        rel.append(wcorr([s1[c][0] for c in big], [s2[c][0] for c in big], w))
        pre.append(wcorr([s1[c][0] for c in big], [s2[c][1] for c in big], w))
    return np.mean(rel), np.mean(pre), np.percentile(pre, 5), np.percentile(pre, 95)
def dominance(parts):  # parts: champion x k matrix of contributions; share of total variance each explains
    tot = parts.sum(1); v = tot.var()
    return [np.cov(parts[:, j], tot, bias=True)[0, 1] / v for j in range(parts.shape[1])]
print(f"\nothers: {len(y)} rows, held-out AUC expectation only {P0:.3f}")
print(f"{'stat weighting':36s} AUC    | Nico play only: reliability, predicts other half (90%)  | biggest stat share")
for n in NAMES:
    play = weighting(n, Zm, Rm, W)
    rel, pre, lo, hi = evaluate(play, 0, 1)
    # stat dominance within the champion play mean
    if n == "now (fitted, 5 stats)": parts_g = Zm[:, SITE5] * W["site"]; lab = [LAB[i] for i in SITE5]
    elif n == "fitted, 8 stats": parts_g = Zm * W["all"]; lab = LAB
    elif n == "fitted, capped 25%": parts_g = Zm * cap(W["all"], 0.25); lab = LAB
    elif n == "equal": parts_g = Zm * SIGN; lab = LAB
    elif n == "equal, role-weighted": parts_g = Zm * Rm * SIGN; lab = LAB
    elif n.startswith("results"): parts_g = Zm[:, [6, 7]] * [1, -1]; lab = ["takedowns", "deaths"]
    else: parts_g = Zm[:, :6] * Rm[:, :6]; lab = LAB[:6]
    pc = np.array([parts_g[by[c]].mean(0) for c in big]); d = dominance(pc)
    top = sorted(zip(lab, d), key=lambda t: -abs(t[1]))
    print(f"{n:36s} {P[n]:.3f}  | {rel:+.2f}, {pre:+.3f} ({lo:+.2f}..{hi:+.2f})  | " + ", ".join(f"{l} {s:.0%}" for l, s in top[:4]))
    np.save(f"/tmp/bal/play_{NAMES.index(n)}.npy", play)
print("\nblend of win rate (A) and play (C), play = 'equal, role-weighted' and 'now':")
for pn in ["now (fitted, 5 stats)", "equal, role-weighted", "fitted, capped 25%"]:
    play = weighting(pn, Zm, Rm, W)
    for a, b in [(1, 0), (2, 1), (1, 1), (1, 2), (0, 1)]:
        rel, pre, lo, hi = evaluate(play, a, b)
        sc = champ_scores(list(range(len(win))), play, 1, 0); sp = champ_scores(list(range(len(win))), play, 0, 1)
        parts = np.array([[a * sc[c][0], b * sp[c][0]] for c in big]); d = dominance(parts)
        print(f"  {pn:24s} A:C {a}:{b}  reliability {rel:+.2f}  predicts {pre:+.3f} ({lo:+.2f}..{hi:+.2f})  share WR {d[0]:.0%} play {d[1]:.0%}")
np.save("/tmp/bal/meta.npy", np.c_[champ, win, pexp])
