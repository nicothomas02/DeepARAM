"""Per-champion role substitutes from data (Nico 12-10: items bought in the same slot that players rarely buy
together, e.g. Stormrazor / Yun Tal first on Zeri, Blackfire / Luden's first on Ahri).

Pair (A, B) on champion c is a substitute when, in 101's listed six-item builds for c (weighted by pick rate),
both items are common (each in >= MIN_SHARE of the weight) but they share a build far less than independence
predicts: lift = P(A and B) / (P(A) P(B)) <= MAX_LIFT. The owner archive's purchase order (items_in_order, all 10
players) gives each item's median slot on that champion where it has >= 8 buyers.

    python3 subs.py data/cn/builds archive-players.json web/src/data/item-substitutes.json out.json
"""
import json, os, sys
from collections import defaultdict
bdir, arch, glob_path, out = sys.argv[1:5]
MIN_SHARE, MAX_LIFT = 0.08, 0.25
BOOTS = {1001, 3006, 3009, 3020, 3047, 3111, 3117, 3158, 3005, 3010, 3013, 2422, 3008}
glob = {tuple(sorted(p[:2])) for p in json.load(open(glob_path))['pairs']}
slots = defaultdict(lambda: defaultdict(list))
for r in json.load(open(arch)):
    leg = [i % 10000 for i in (r.get('items_in_order') or []) if i % 10000 not in BOOTS]
    for k, i in enumerate(leg): slots[r['champion_id']][i].append(k + 1)
res = {}
for f in sorted(os.listdir(bdir)):
    d = json.load(open(os.path.join(bdir, f)))
    fb = d.get('items', {}).get('full_builds') or []
    W = sum(b['pick_rate'] for b in fb)
    if W <= 0: continue
    p = defaultdict(float); pp = defaultdict(float)
    for b in fb:
        its = sorted({i % 10000 for i in b['items'] if i % 10000 not in BOOTS})
        for i in its: p[i] += b['pick_rate'] / W
        for x in range(len(its)):
            for y in range(x + 1, len(its)): pp[(its[x], its[y])] += b['pick_rate'] / W
    common = [i for i in p if p[i] >= MIN_SHARE]
    pairs = []
    for x in range(len(common)):
        for y in range(x + 1, len(common)):
            a, b = sorted((common[x], common[y]))
            lift = pp.get((a, b), 0) / (p[a] * p[b])
            if lift <= MAX_LIFT:
                med = lambda i: (sorted(slots[d['id']][i])[len(slots[d['id']][i]) // 2] if len(slots[d['id']][i]) >= 8 else None)
                pairs.append(dict(a=a, b=b, pa=round(p[a], 3), pb=round(p[b], 3), lift=round(lift, 2),
                                  slot_a=med(a), slot_b=med(b), global_pair=(a, b) in glob))
    if pairs: res[d['id']] = dict(name=d.get('name'), pairs=pairs)
json.dump(res, open(out, 'w'), indent=1)
n = sum(len(v['pairs']) for v in res.values())
print(f'{n} substitute pairs on {len(res)} champions; {sum(x["global_pair"] for v in res.values() for x in v["pairs"])} already in the global list')
for cid in ('103', '221', 103, 221):
    if cid in res: print(res[cid]['name'], res[cid]['pairs'])
