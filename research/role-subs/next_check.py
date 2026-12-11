"""States where the engine's next legendary is a same-role substitute of an item already owned (flag.py pairs):
did players who bought that substitute next win more or less than players who bought something else next?
Within champion x k cells (h2h like rule-audit/next_order.py)."""
import json, sys, glob, math
from collections import defaultdict
flags = json.load(open(sys.argv[1])); arch = json.load(open(sys.argv[2])); dd = json.load(open(sys.argv[4]))['data']
subs = {tuple(map(int, k.split('-'))) for k in flags['subs']}
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
real = {(r['game'], r['champion_id']): [i % 10000 for i in r['items_in_order'] if legend(i % 10000)] for r in arch if r.get('items_in_order')}
cells = defaultdict(lambda: [[], []]); n = 0
for f in glob.glob(sys.argv[3]):
    for l in open(f):
        r = json.loads(l)
        if r['k'] == 0: continue
        ow = set(r['owned']); nx = next((i for i in r['path'] if i not in ow), None)
        if nx is None or not any(tuple(sorted((nx, o))) in subs for o in ow): continue
        items = real.get((r['game'], r['cid']))
        if not items or len(items) <= r['k']: continue
        n += 1
        won = next(x['win'] for x in arch if x['game'] == r['game'] and x['champion_id'] == r['cid']) if False else None
        cells[(r['champ'], r['k'])][0 if items[r['k']] == nx else 1].append((r['game'], r['cid']))
win = {(r['game'], r['champion_id']): int(r['win']) for r in arch}
num = den = var = 0.
for (c, k), (follow, other) in cells.items():
    if not follow or not other: continue
    a = [win[x] for x in follow]; b = [win[x] for x in other]
    w = len(a) * len(b) / (len(a) + len(b)); d = sum(a) / len(a) - sum(b) / len(b)
    num += w * d; den += w; var += w * w * (.25 / len(a) + .25 / len(b))
print(f'{n} states where the engine next is a same-role substitute of an owned item')
print(f'players who followed it vs bought something else next: {100*num/den:+.1f} +- {100*math.sqrt(var)/den:.1f} pts')
