"""Engine before/after (before_after_swaps.ts on two checkouts) per added swap: states where the engine's next legendary
was the card item before and the replacement after; players who really bought the replacement vs the card item there,
pooled within champion x k (before_after.py's h2h). Also every differing state attributed to its champion.
    python3 ba_by_swap.py before.jsonl after.jsonl candidates.csv out.json"""
import json, sys, csv, math
from collections import defaultdict
def h2h(pairs):
    cells = defaultdict(lambda: {'a': [], 'b': []})
    for cell, g, w in pairs: cells[cell][g].append(1 if w else 0)
    num = den = var = 0.0; na = nb = 0
    for c in cells.values():
        a, b = c['a'], c['b']
        if not a or not b: continue
        w = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
        num += w * (ma - mb); den += w; p = (sum(a) + sum(b)) / (len(a) + len(b))
        var += w * w * p * (1 - p) * (1 / len(a) + 1 / len(b)); na += len(a); nb += len(b)
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), na, nb) if den else None
A = [json.loads(l) for l in open(sys.argv[1])]; B = [json.loads(l) for l in open(sys.argv[2])]
sv = [r for r in csv.DictReader(open(sys.argv[3])) if r['fate'] == 'SURVIVES']
out = {}
allp = []
for r in sv:
    c, f, l = int(r['cid']), int(r['f']), int(r['l'])
    pairs = []
    n_states = 0
    for a, b in zip(A, B):
        if a['c'] != c or a['next'] == b['next']: continue
        if a['next'] == f and b['next'] == l:
            n_states += 1
            if b['real'] == l: pairs.append(((c, b['k']), 'a', b['win']))
            elif b['real'] == f: pairs.append(((c, b['k']), 'b', b['win']))
    # also: any state where after says l (and before didn't): l buyers vs before's pick buyers
    wide = []
    for a, b in zip(A, B):
        if a['c'] != c or a['next'] == b['next'] or b['next'] != l: continue
        if b['real'] == l: wide.append(((c, b['k']), 'a', b['win']))
        elif b['real'] == a['next']: wide.append(((c, b['k']), 'b', b['win']))
    allp += wide
    out[f"{r['champion']}: {r['card_item']} -> {r['replacement']}"] = dict(states=n_states, exact=h2h(pairs), wide=h2h(wide))
json.dump(out, open(sys.argv[4], 'w'), indent=1)
print('pooled (after says the replacement, buyers of it vs of the old pick):', h2h(allp))
for k, v in out.items():
    if v['wide'] and v['wide'][0] + 2 * v['wide'][1] < 0: print('CLEARLY NEGATIVE', k, v)
