"""Three-part blends for Nico's champion DeepScore: win rate (A), results (takedowns/deaths, fitted), contribution
(role-weighted damage, taken+mitigated, healing, CC vs the champion's usual), plus a games-played bonus check.
Reuses balance.py's per-game parts (import runs it)."""
import io, contextlib, numpy as np
with contextlib.redirect_stdout(io.StringIO()):
    import balance as B
Zm, Rm, W = B.Zm, B.Rm, B.W
res = B.Zm[:, [6, 7]] @ B.W["all"][[6, 7]]
con = (Zm[:, [0, 1, 2, 3, 5]] * Rm[:, [0, 1, 2, 3, 5]]).sum(1)
def run(a, r, c, g=0.0, reps=300):
    import collections, math
    rel, pre = [], []
    def sc(idx):
        bb = collections.defaultdict(list)
        for i in idx: bb[B.champ[i]].append(i)
        cl = [x for x in B.big if x in bb]
        A = np.array([(B.win[bb[x]].sum() + 10 * B.mw) / (len(bb[x]) + 10) for x in cl])
        Rr = np.array([res[bb[x]].sum() / (len(bb[x]) + 4) for x in cl]); Cc = np.array([con[bb[x]].sum() / (len(bb[x]) + 4) for x in cl])
        G = np.log([len(bb[x]) for x in cl]); zz = lambda v: (v - v.mean()) / v.std()
        parts = np.c_[a * zz(A), r * zz(Rr), c * zz(Cc), g * zz(G)]
        return {x: (parts[i].sum(), B.resid[bb[x]].mean(), len(bb[x]), parts[i]) for i, x in enumerate(cl)}
    for _ in range(reps):
        h1, h2 = [], []
        for x in B.big:
            ii = B.rng.permutation(B.by[x]); h = len(ii) // 2; h1 += list(ii[:h]); h2 += list(ii[h:])
        s1, s2 = sc(h1), sc(h2); w = [min(s1[x][2], s2[x][2]) for x in B.big]
        rel.append(B.wcorr([s1[x][0] for x in B.big], [s2[x][0] for x in B.big], w))
        pre.append(B.wcorr([s1[x][0] for x in B.big], [s2[x][1] for x in B.big], w))
    full = sc(range(len(B.win))); parts = np.array([full[x][3] for x in B.big]); d = B.dominance(parts)
    print(f"WR {a} results {r} contribution {c} games {g}: reliability {np.mean(rel):+.2f}, predicts {np.mean(pre):+.3f} "
          f"({np.percentile(pre, 5):+.2f}..{np.percentile(pre, 95):+.2f}); share WR {d[0]:.0%} results {d[1]:.0%} contribution {d[2]:.0%} games {d[3]:.0%}")
for args in [(1, 2, 0), (1, 1, 0), (1, 1, 1), (1, 1, 0.5), (2, 2, 1), (1, 1, 0.5, 0.5), (1, 1, 0, 0.5), (1, 0, 1)]:
    run(*args)
# within results: deaths vs takedowns share; within contribution: each stat's share
pc = np.array([(Zm[B.by[x]][:, [0, 1, 2, 3, 5]] * Rm[B.by[x]][:, [0, 1, 2, 3, 5]]).mean(0) for x in B.big])
print("contribution parts:", dict(zip(["damage", "taken", "mitigated", "healing", "CC"], [f"{v:.0%}" for v in B.dominance(pc)])))
pr = np.array([(Zm[B.by[x]][:, [6, 7]] * B.W["all"][[6, 7]]).mean(0) for x in B.big])
print("results parts:", dict(zip(["takedowns", "deaths"], [f"{v:.0%}" for v in B.dominance(pr)])))
print("\nrole weights normalised per champion (each champion's contribution = weighted average leaning to its role):")
for cols, lab in [([0, 1, 2, 3, 5], "damage, taken, mitigated, healing, CC"), ([0, 1, 3], "damage, taken, healing (site has these today)"), ([0, 1, 2, 3, 5, 6], "x")][:2]:
    Rn = Rm[:, cols] / Rm[:, cols].sum(1, keepdims=True) * len(cols)
    con = (Zm[:, cols] * Rn).sum(1)
    globals()["con"] = con
    print(" ", lab)
    for args in [(1, 1, 1), (1, 1, 1, 0.5), (1, 1, 0.5)]:
        print("   ", end=""); run(*args)
    pc = np.array([(Zm[B.by[x]][:, cols] * Rn[B.by[x]]).mean(0) for x in B.big])
    print("    contribution parts:", ", ".join(f"{B.LAB[c]} {v:.0%}" for c, v in zip(cols, B.dominance(pc))))
