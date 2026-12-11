"""rolePairs on vs off over the archive replay (paths.ts OFF=rolePairs): paths and Next that change, which pairs,
and real games: players whose next buy matched the rule's next vs the old next, within champion x k (h2h)."""
import json, sys, glob, math
from collections import Counter, defaultdict
on_g, off_g, arch, dd_path, card_old, card_new = sys.argv[1:7]
dd = json.load(open(dd_path))['data']; nm = lambda i: dd.get(str(i), {}).get('name', str(i))
def load(g):
    out = {}
    for f in glob.glob(g):
        for l in open(f):
            r = json.loads(l); out[(r['game'], r['cid'], r['k'])] = r
    return out
on, off = load(on_g), load(off_g)
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
A = {(r['game'], r['champion_id']): r for r in json.load(open(arch))}
pc = nc = 0; champs = set(); swaps = Counter(); cells = defaultdict(lambda: [[], []])
for key, a in on.items():
    b = off.get(key)
    if not b: continue
    if a['path'] != b['path']:
        pc += 1; champs.add(a['champ'])
        for x, y in zip(b['path'], a['path']):
            if x != y: swaps[(a['champ'], x, y)] += 1
    ow = set(a['owned'])
    na = next((i for i in a['path'] if i not in ow), None); nb = next((i for i in b['path'] if i not in ow), None)
    if na != nb and na is not None and nb is not None:
        nc += 1
        row = A.get((a['game'], a['cid']))
        items = [i % 10000 for i in (row.get('items_in_order') or []) if legend(i % 10000)] if row else []
        if len(items) > a['k']:
            real = items[a['k']]
            if real == na: cells[(a['champ'], a['k'])][0].append(int(row['win']))
            elif real == nb: cells[(a['champ'], a['k'])][1].append(int(row['win']))
n = len(on)
print(f'paths changed: {pc} of {n} moments ({100*pc/n:.1f}%), {len(champs)} champions; Next changed: {nc} ({100*nc/n:.1f}%)')
print('top swaps (champion: old -> new, moments):')
for (c, x, y), m in swaps.most_common(25): print(f'  {c}: {nm(x)} -> {nm(y)} ({m})')
num = den = var = 0.; na_ = nb_ = 0
for (c, k), (x, y) in cells.items():
    if not x or not y: continue
    w = len(x) * len(y) / (len(x) + len(y)); d = sum(x) / len(x) - sum(y) / len(y)
    num += w * d; den += w; var += w * w * (.25 / len(x) + .25 / len(y)); na_ += len(x); nb_ += len(y)
if den: print(f'real games, bought the new Next vs the old Next: {100*num/den:+.1f} +- {100*math.sqrt(var)/den:.1f} pts ({na_} vs {nb_} buyers)')
co, cn = json.load(open(card_old)), json.load(open(card_new))
print('site cards that change:')
for a in sorted(cn):
    if co.get(a) != cn.get(a): print(f'  {a}: {[nm(i) for i in co.get(a, [])]} -> {[nm(i) for i in cn[a]]}')
