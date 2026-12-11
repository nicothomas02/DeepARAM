"""Nico 2026-12-11: "list zeri's highest win rate items and look for explanations". Zeri's legendaries (AramHex
16.22+16.23, 0.5%+ of her games): pick rate, real lead (item-real-lead), augment-driven share and the points those
players carry (augment_free.json), median buy slot (item-buy-slot), and how marksman buyers in the owner archive differ
from their champion's usual game (circumstances.py rows: z 2.5+), plus the augment they lean on most.
    python3 zeri_items.py <archive dir> <dd item.json> <dd champion.json> <judged> <swap log> <item-real-lead.json>
"""
import runpy, sys, os, json, math
here = os.path.dirname(os.path.abspath(__file__)); R = os.path.abspath(os.path.join(here, '..', '..'))
LEAD = sys.argv[6]
sys.argv = [os.path.join(here, 'circumstances.py')] + sys.argv[1:6] + ['/tmp/_circ_zeri.json']
G = runpy.run_path(sys.argv[0])
lead = json.load(open(LEAD)); row = lead['champions'][lead['keys']['zeri']]
af = json.load(open(os.path.join(R, 'data/estimates/augment_free.json')))['champions'].get('221', {}).get('hold', {})
gslot = {int(k): v for k, v in json.load(open(os.path.join(R, 'web/src/data/item-buy-slot.json')))['items'].items()}
games = {}; tot = 0
for p in ('16.22', '16.23'):
    it = json.load(open(os.path.join(R, 'data/aramhex/patches', p, 'items.json')))['221']
    tot += it['all'][0]
    for i, (g, w) in it['items'].items(): games[int(i) % 10000] = games.get(int(i) % 10000, 0) + g
LBL = dict(emag='enemy magic', amag='ally magic', etank='enemy tanks', emark='enemy marksmen', len='game min', gold='gold lead k at buy')
out = []
for i, g in games.items():
    if not G['legend'](i) or g / tot < 0.005 or str(i) not in row: continue
    l, se = row[str(i)]; a = af.get(str(i), [0, 0])
    p = G['profile'](i, 'Marksman')
    diffs = []
    for k in ('emag', 'emark', 'etank', 'len', 'amag', 'gold'):
        m, s = p[k]
        if k == 'gold':
            continue
        if s and not math.isnan(s) and abs(m / s) >= 2.5: diffs.append(f"{LBL[k]} {m:+.2f}")
    aug = p['augs'][0] if p['augs'] else None
    out.append(dict(item=G['iname'](i), id=i, pick=round(100 * g / tot, 1), lead=l, se=se, free=round(l - a[1], 1), aug_share=a[0], slot=gslot.get(i),
                    n=p['n'], diffs=diffs, aug=(aug[0], aug[4]) if aug else None))
out.sort(key=lambda o: -o['lead'])
json.dump(out, open(os.path.join(here, 'zeri-items.json'), 'w'), indent=1)
for o in out:
    print(f"{o['item']:26s} pick {o['pick']:5.1f}%  lead {o['lead']:+.1f}  augment-free {o['free']:+.1f} (aug share {o['aug_share']:.2f})  slot {o['slot']}  archive marksmen {o['n']}: {', '.join(o['diffs']) or '-'}  top augment lean {o['aug']}")
