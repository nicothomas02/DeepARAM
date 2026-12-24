"""Late-buy check on today's real leads (rare.py's, on real_lead.build() AramHex 16.23+16.24): within champion, lead of
legendaries in 5%+ of its games regressed on their buy slot (item-buy-slot.json, the champion's own where listed).
Also by slot pairs. python3 slope.py (from the repo root)"""
import json, math, sys, os, glob
sys.path.insert(0, 'research/calibration'); import real_lead
lead = real_lead.build()
slots = json.load(open('web/src/data/item-buy-slot.json'))
ids = {str(v): k.lower() for k, v in json.load(open('web/src/data/champion-ids.json')).items()}
dd = json.load(open(sorted(glob.glob('web/public/assets/dd/*/data/en_US/item.json'))[-1]))['data']
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
games, champ = {}, {}
for p in lead['patch'].split('+'):
    for cid, v in json.load(open(f'data/aramhex/patches/{p}/items.json')).items():
        champ[cid] = champ.get(cid, 0) + v['all'][0]
        for i, (n, _) in v['items'].items(): games.setdefault(cid, {}); games[cid][int(i) % 10000] = games[cid].get(int(i) % 10000, 0) + n
def slot(cid, i):
    s = (slots['champions'].get(ids.get(cid, '')) or {}).get(str(i))
    return s if s is not None else slots['items'].get(str(i))
xs, ys = [], []
for cid, L in lead['champions'].items():
    pts = [(slot(cid, int(i)), l) for i, (l, se) in L.items() if legend(int(i)) and slot(cid, int(i)) and champ.get(cid) and games.get(cid, {}).get(int(i), 0) / champ[cid] >= 0.05]
    if len(pts) < 3: continue
    mx = sum(p[0] for p in pts) / len(pts); my = sum(p[1] for p in pts) / len(pts)
    for s, l in pts: xs.append(s - mx); ys.append(l - my)
slope = sum(x * y for x, y in zip(xs, ys)) / sum(x * x for x in xs)
res = sum((y - slope * x) ** 2 for x, y in zip(xs, ys)) / (len(xs) - 2)
se = math.sqrt(res / sum(x * x for x in xs))
print(json.dumps(dict(patch=lead['patch'], slope=round(slope, 3), se=round(se, 3), n=len(xs))))
