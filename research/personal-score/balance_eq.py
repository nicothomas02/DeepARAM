"""Fully balanced champion score: every sub-part (win rate; takedowns, deaths; damage, taken, healing[, mitigated, CC]
leaning to the champion's role) is a champion-level average shrunk by games (+4), standardized across Nico's champions,
then parts get equal thirds: win rate / results / contribution. Compared with today's shipped blend."""
import io, contextlib, collections, numpy as np
with contextlib.redirect_stdout(io.StringIO()):
    import balance as B
def run(cols, gbonus=0.0, label="", reps=300, today=False):
    Rn = B.Rm[:, cols] / B.Rm[:, cols].sum(1, keepdims=True) * len(cols)
    con = B.Zm[:, cols] * Rn; res = B.Zm[:, [6, 7]] * [1, -1]
    play_now = B.Zm[:, B.SITE5] @ B.W["site"]
    def sc(idx):
        bb = collections.defaultdict(list)
        for i in idx: bb[B.champ[i]].append(i)
        cl = [x for x in B.big if x in bb]; zz = lambda v: (v - v.mean(0)) / v.std(0)
        A = zz(np.array([(B.win[bb[x]].sum() + 10 * B.mw) / (len(bb[x]) + 10) for x in cl]))
        if today:
            P = zz(np.array([play_now[bb[x]].sum() / (len(bb[x]) + 4) for x in cl]))
            parts = np.c_[A, 2 * P]
        else:
            Rr = zz(np.array([res[bb[x]].sum(0) / (len(bb[x]) + 4) for x in cl])).mean(1)
            Cc = zz(np.array([con[bb[x]].sum(0) / (len(bb[x]) + 4) for x in cl])).mean(1)
            G = zz(np.log([len(bb[x]) for x in cl]))
            parts = np.c_[A, zz(Rr), zz(Cc), gbonus * G]
        return {x: (parts[i].sum(), B.resid[bb[x]].mean(), len(bb[x]), parts[i]) for i, x in enumerate(cl)}
    rel, pre = [], []
    for _ in range(reps):
        h1, h2 = [], []
        for x in B.big:
            ii = B.rng.permutation(B.by[x]); h = len(ii) // 2; h1 += list(ii[:h]); h2 += list(ii[h:])
        s1, s2 = sc(h1), sc(h2); w = [min(s1[x][2], s2[x][2]) for x in B.big]
        rel.append(B.wcorr([s1[x][0] for x in B.big], [s2[x][0] for x in B.big], w))
        pre.append(B.wcorr([s1[x][0] for x in B.big], [s2[x][1] for x in B.big], w))
    full = sc(range(len(B.win))); d = B.dominance(np.array([full[x][3] for x in B.big]))
    print(f"{label:52s} reliability {np.mean(rel):+.2f}  predicts {np.mean(pre):+.3f} ({np.percentile(pre, 5):+.2f}..{np.percentile(pre, 95):+.2f})  shares " + " / ".join(f"{v:.0%}" for v in d))
    return full
run([0], today=True, label="today: WR + 2x fitted play (WR / play)")
run([0, 1, 3], label="balanced, site stats (WR / results / contribution)")
run([0, 1, 3], 0.5, label="balanced, site stats + games bonus 0.5")
f = run([0, 1, 2, 3, 5], label="balanced + mitigated + CC (needs new saved stats)")
