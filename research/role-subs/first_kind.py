"""First-item pattern (Nico 12-10: marksmen first item = AD + crit + attack speed, mages = mana + AP): per champion,
the stat kind of players' first legendary (archive, all 10 players) vs the site card's and engine's first item.
Flags a card whose first item's kind is under 10% of the champion's players' first items (>= 30 players)."""
import json, sys, glob
from collections import Counter, defaultdict
arch, card_path, paths_glob, dd_path, ids_path = sys.argv[1:6]
dd = json.load(open(dd_path))['data']; ids = json.load(open(ids_path))
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
def kind(i):
    st = dd.get(str(i), {}).get('stats', {}); k = []
    if 'FlatMagicDamageMod' in st: k.append('AP')
    if 'FlatMPPoolMod' in st: k.append('mana')
    if 'FlatCritChanceMod' in st: k.append('crit')
    if 'PercentAttackSpeedMod' in st: k.append('AS')
    if 'FlatPhysicalDamageMod' in st: k.append('AD')
    if not k: k.append('tank')
    return '+'.join(k)
first = defaultdict(Counter)
for r in json.load(open(arch)):
    leg = [i % 10000 for i in (r.get('items_in_order') or []) if legend(i % 10000)]
    if leg: first[r['champion_id']][kind(leg[0])] += 1
card = json.load(open(card_path)); flags = []
for a, path in card.items():
    c = first.get(ids.get(a)); n = sum(c.values()) if c else 0
    if not path or n < 30: continue
    k = kind(path[0]); share = c[k] / n
    if share < 0.10: flags.append((a, dd[str(path[0])]['name'], k, round(share, 2), c.most_common(1)[0][0], round(c.most_common(1)[0][1] / n, 2), n))
print(f'site cards whose first item kind is rare among the champion\'s players: {len(flags)}')
for f in sorted(flags, key=lambda x: x[3]): print(' ', f)
# in game: engine's first planned legendary (k = 0) kind share
low = Counter(); tot = Counter()
for f in glob.glob(paths_glob):
    for l in open(f):
        r = json.loads(l)
        if r['k'] != 0 or not r['path']: continue
        c = first.get(r['cid']); n = sum(c.values()) if c else 0
        if n < 30: continue
        tot[r['champ']] += 1
        if c[kind(r['path'][0])] / n < 0.10: low[(r['champ'], dd[str(r['path'][0])]['name'])] += 1
print(f'in game, first planned item of a rare kind: {sum(low.values())} of {sum(tot.values())} starts; top', low.most_common(12))
