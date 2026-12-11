"""When does each item pay off? After a legendary completion, how the buyer's team's held-out win chance (fit.py
M2, which already counts gold spent) moves over the next 1..4 minutes beyond what the model expected.
A calibrated chance has no drift on average, so a positive curve = the team did better than its state predicted
after this purchase. Split-half by game checks whether per-item curves repeat (else it's noise).

    python3 item_payoff.py <deeparam-pc/archive> model-oof.npy
"""
import gzip, json, os, sys, random, numpy as np
from collections import defaultdict
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'analysis'))
arch, oof = sys.argv[1:3]
src = open(os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'analysis', 'timeline_signals.py')).read()
LEG = eval(src.split('LEGENDARY = ')[1].split('\n')[0])
D = np.load(oof)
P = {(int(g), int(s), int(t)): p2 for g, t, w, p0, p2, dur, s in D}
recs = []  # (game, item, slot, minute, d1..d4)
for f in sorted(os.listdir(os.path.join(arch, 'timelines'))):
    gid = int(f.split('.')[0])
    if (gid, 100, 60) not in P: continue
    t = json.load(gzip.open(os.path.join(arch, 'timelines', f))); t = t.get('info', t)
    team = {i: (100 if i <= 5 else 200) for i in range(1, 11)}
    slot = defaultdict(int)
    for fr in t['frames']:
        for e in fr['events']:
            if e['type'] != 'ITEM_PURCHASED' or e['itemId'] % 10000 not in LEG: continue
            pid = e['participantId']; slot[pid] += 1
            s = team[pid]; t0 = (e['timestamp'] // 30000 + 1) * 30
            if (gid, s, t0) not in P: continue
            d = [P.get((gid, s, t0 + 60 * k)) for k in (1, 2, 3, 4)]
            if d[0] is None: continue
            recs.append((gid, e['itemId'] % 10000, slot[pid], t0 / 60, [None if x is None else x - P[(gid, s, t0)] for x in d]))
print('completions', len(recs))
for k in range(4):
    v = [r[4][k] for r in recs if r[4][k] is not None]
    print(f'all items, +{k+1} min: mean {100*np.mean(v):+.2f} pts (n {len(v)})')
def curves(rs):
    c = defaultdict(lambda: [[] for _ in range(4)])
    for g, it, sl, m, d in rs:
        for k in range(4):
            if d[k] is not None: c[it][k].append(d[k])
    return c
games = sorted({r[0] for r in recs}); cor = []
for seed in range(10):
    h = set(random.Random(seed).sample(games, len(games) // 2))
    a, b = curves([r for r in recs if r[0] in h]), curves([r for r in recs if r[0] not in h])
    for k in (1, 3):
        it = [i for i in a if len(a[i][k]) >= 40 and len(b[i][k]) >= 40]
        x = [np.mean(a[i][k]) for i in it]; y = [np.mean(b[i][k]) for i in it]
        cor.append((k + 1, len(it), np.corrcoef(x, y)[0, 1]))
for k in (2, 4):
    cs = [c for kk, n, c in cor if kk == k]
    print(f'split-half repeat of per-item payoff at +{k} min: r {np.mean(cs):+.2f} (sd {np.std(cs):.2f}, {cor[0][1] if k==2 else cor[1][1]} items with 40+ buys per half)')
# slot timing: does the same item pay off more early vs late (pooled)?
for sl in (1, 2, 3, 4, 5):
    v = [r[4][2] for r in recs if r[2] == sl and r[4][2] is not None]
    if v: print(f'slot {sl}: +3 min mean {100*np.mean(v):+.2f} pts (n {len(v)}, se {100*np.std(v)/np.sqrt(len(v)):.2f})')
dd = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'web', 'public', 'assets', 'dd', '16.23.1', 'data', 'en_US', 'item.json')))['data']
c = curves(recs)
rank = sorted(((np.mean(v[1]), i, len(v[1])) for i, v in c.items() if len(v[1]) >= 150), reverse=True)
nm = lambda i: dd.get(str(i), {}).get('name', i)
print('top +2 min:', [(nm(i), round(100 * m, 1)) for m, i, n in rank[:6]])
print('bottom +2 min:', [(nm(i), round(100 * m, 1)) for m, i, n in rank[-6:]])
