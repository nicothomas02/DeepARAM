"""Minimum own-players pick rate sweep (Nico 2026-12-11 "If games indicate they are higher maybe raise minimum pick
rate? Seem very situational"). For every card slot swap (card item f -> replacement l on champion c), the replacement's
share of the champion's games (data/cn/builds) and a held-out check in the owner archive (games the swaps never saw):
players of c who ended with l and not f vs with f and not l. Pooled within swap (weight n_l n_f / (n_l + n_f)).
    python3 min_pick_sweep.py <repo> <archive dir> <old swaps json>
"""
import json, gzip, os, sys, math
from collections import defaultdict
R, A, OLD = sys.argv[1:4]
sw = json.load(open(os.path.join(R, 'web/src/data/card-slot-swaps.json')))['champions']
old = json.load(open(OLD))['champions']
owner = json.load(open(os.path.join(A, 'meta.json'))).get('puuid') or json.load(open(os.path.join(A, 'meta.json'))).get('owner_puuid')
def pick(c, i):
    p = os.path.join(R, f'data/cn/builds/{c}.json')
    if not os.path.exists(p): return None
    b = json.load(open(p)); best = None
    for r in b.get('items', {}).get('other', []) or []:
        if len(r['items']) == 1 and r['items'][0] % 10000 == i % 10000: best = max(best or 0, r['pick_rate'])
    return best
rows = defaultdict(list)
for fn in os.listdir(os.path.join(A, 'games')):
    try:
        with (gzip.open if fn.endswith('.gz') else open)(os.path.join(A, 'games', fn)) as f: g = json.load(f)
    except Exception: continue
    ids = {pi['participantId']: (pi.get('player') or {}).get('puuid') for pi in g.get('participantIdentities', [])}
    for p in g['participants']:
        st = p.get('stats', {}); pu = ids.get(p['participantId'])
        rows[p['championId']].append((pu == owner and owner is not None, bool(st.get('win')), {st.get(f'item{k}', 0) % 10000 for k in range(7)}))
out = []
for c, m in sw.items():
    for f, l in m.items():
        f, l = int(f), int(l)
        new = str(l) != str(old.get(c, {}).get(str(f), ''))
        pr = pick(c, l)
        for excl in (False, True):
            L = [w for o, w, it in rows.get(int(c), []) if l % 10000 in it and f % 10000 not in it and not (excl and o)]
            F = [w for o, w, it in rows.get(int(c), []) if f % 10000 in it and l % 10000 not in it and not (excl and o)]
            if excl: out[-1]['noowner'] = (len(L), sum(L), len(F), sum(F))
            else: out.append(dict(c=c, f=f, l=l, new=new, pick=pr, all=(len(L), sum(L), len(F), sum(F))))
def pooled(sel, key):
    num = den = var = 0; nl = nf = 0
    for r in sel:
        a, wa, b, wb = r[key]
        if not a or not b: continue
        pa, pb = wa / a, wb / b; w = a * b / (a + b)
        num += w * (pa - pb); den += w
        pp = (wa + wb) / (a + b); var += w * w * pp * (1 - pp) * (1 / a + 1 / b); nl += a; nf += b
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), nl, nf) if den else None
print('swaps', len(out), 'new in #1208', sum(r['new'] for r in out), 'missing pick', sum(r['pick'] is None for r in out))
bands = [(0, .01), (.01, .02), (.02, .03), (.03, .05), (.05, 1.1)]
for key in ('all', 'noowner'):
    print(f'\n== {key} (pooled pts, SE, swap buyers, card buyers)')
    for lo, hi in bands:
        s = [r for r in out if r['pick'] is not None and lo <= r['pick'] < hi]
        print(f'pick {lo:.0%}-{hi:.0%}: swaps {len(s)} (new {sum(r["new"] for r in s)})  all {pooled(s, key)}  new only {pooled([r for r in s if r["new"]], key)}')
    for t in (.005, .01, .02, .03, .05):
        k = [r for r in out if r['pick'] is not None and r['pick'] >= t]; d = [r for r in out if r['pick'] is not None and r['pick'] < t]
        print(f'floor {t:.1%}: keep {len(k)} (new {sum(r["new"] for r in k)}) held-out {pooled(k, key)} | dropped {len(d)} held-out {pooled(d, key)}')
json.dump(out, open('/tmp/sweep/min-pick-sweep.json', 'w'))
