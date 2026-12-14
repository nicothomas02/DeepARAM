"""How far to shrink each champion's results and contribution toward average (site PLAY_PRIOR in lib/my-stats.ts):
k = game-to-game variance / variance of true champion means (champions with 8+ games). Then the split-half check
from balance_eq.py for a few k pairs (all within noise; data-derived k is slightly more reliable and keeps one or two
good games on a rarely played champion from ranking it near the top)."""
import io, contextlib, collections, numpy as np, sys
with contextlib.redirect_stdout(io.StringIO()):
    import balance as B
cols=[0,1,3]
Rn = B.Rm[:, cols] / B.Rm[:, cols].sum(1, keepdims=True) * len(cols)
con = B.Zm[:, cols] * Rn; res = B.Zm[:, [6, 7]] * [1, -1]
win = B.win
for name, X in [("takedowns",res[:,0]),("-deaths",res[:,1]),("dmg",con[:,0]),("taken",con[:,1]),("heal",con[:,2]),("res mean",res.mean(1)),("con mean",con.mean(1)),("win",win)]:
    within=[];means=[];ns=[]
    for c,ii in B.by.items():
        v=X[ii]
        if len(ii)>=2: within.append((np.var(v,ddof=1),len(ii)))
        means.append(v.mean()); ns.append(len(ii))
    s2=sum(v*(n-1) for v,n in within)/sum(n-1 for v,n in within)
    means=np.array(means);ns=np.array(ns)
    w=ns>=8
    tau2=max(np.var(means[w])-np.mean(s2/ns[w]),1e-6)
    print(f"{name:10s} within sd {np.sqrt(s2):.2f} between sd {np.sqrt(tau2):.2f} k={s2/tau2:.1f}")

src = open("balance_eq.py").read()
src = src.replace('def run(cols, gbonus=0.0, label="", reps=300, today=False):', 'def run(cols, gbonus=0.0, label="", reps=300, today=False, kr=4, kc=4):')
src = src.replace("res[bb[x]].sum(0) / (len(bb[x]) + 4)", "res[bb[x]].sum(0) / (len(bb[x]) + kr)").replace("con[bb[x]].sum(0) / (len(bb[x]) + 4)", "con[bb[x]].sum(0) / (len(bb[x]) + kc)")
exec(src[:src.index("run([0], today=True")])
for kr, kc in [(4, 4), (6, 13), (8, 8), (10, 20)]:
    run([0, 1, 3], label=f"balanced kr={kr} kc={kc}", kr=kr, kc=kc)
