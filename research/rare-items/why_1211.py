"""Nico 2026-12-11: "For the cases where augments aren't driving item, what could be causing this? What are the pick
rates?" For each card swap in research/card-slots/slot-swaps-rare-log.json: pick rates of the new and the card item
(AramHex 16.23, all brackets), and how its buyers differ from the card item's in the owner archive (circumstances.py rows, same role; z 2.5+).
    python3 why_1211.py <archive dir> <dd item.json> <dd champion.json> <judged> <swap log> > why-1211.txt
"""
import runpy, sys, os, json, math
here = os.path.dirname(os.path.abspath(__file__)); R = os.path.abspath(os.path.join(here, '..', '..'))
log = json.load(open(sys.argv[5]))
sys.argv = [os.path.join(here, 'circumstances.py')] + sys.argv[1:6] + ['/tmp/_circ_why.json']
G = runpy.run_path(sys.argv[0])
ids = json.load(open(os.path.join(R, 'web/src/data/champion-ids.json')))
P = os.path.join(R, 'data/aramhex/patches/16.23')
allit = json.load(open(os.path.join(P, 'items.json')))
bands = {}  # AramHex bands carry no item tables (augments, heroes, spells only)
byname = {}
for k in sorted(G['dd'], key=int, reverse=True): byname[G['dd'][k]['name'].lower()] = int(k) % 10000
def gw(tab, cid, i):
    v = tab.get(cid, {}).get('items', {})
    g = w = 0
    for k, (a, b) in v.items():
        if int(k) % 10000 == i: g += a; w += b
    return g, w
LBL = dict(emag='enemy magic', amag='ally magic', etank='enemy tanks', emark='enemy marksmen', len='game min', slot='buy slot', gold='gold lead k')
out = []
for a, frm, to, gap, sim, *rest in log['added']:
    cid = str(next(v for k, v in ids.items() if k.lower() == a)); f, t = byname[frm.lower()], byname[to.lower()]
    G0 = allit.get(cid, {}).get('all', [0, 0])[0] or 1
    pick = lambda i: 100 * gw(allit, cid, i)[0] / G0
    edge = {}
    for b, tab in bands.items():
        (g1, w1), (g2, w2) = gw(tab, cid, t), gw(tab, cid, f)
        if g1 >= 200 and g2 >= 200:
            p1, p2 = w1 / g1, w2 / g2
            edge[b] = (round(100 * (p1 - p2), 1), round(100 * math.sqrt(p1 * (1 - p1) / g1 + p2 * (1 - p2) / g2), 1), g1)
    role = G['tags'].get(G['ckey'].get(a, -1), [''])[0]
    p, q = G['profile'](t, role), G['profile'](f, role)
    diffs = []
    for k in ('slot', 'len', 'gold', 'emag', 'emark', 'etank', 'amag'):
        (m1, s1), (m2, s2) = p[k], q[k]
        if math.isnan(s1) or math.isnan(s2): continue
        z = (m1 - m2) / math.sqrt(s1 * s1 + s2 * s2 + 1e-9)
        if abs(z) >= 2.5: diffs.append(f"{LBL[k]} {m1 - m2:+.2f}")
    out.append(dict(champ=a, item=to, card=frm, pick=round(pick(t), 2), card_pick=round(pick(f), 1), gap=gap, free_gap=rest[0] if rest else None,
                    edge=edge, holders=(p['n'], q['n']), diffs=diffs))
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(sys.argv[5])), 'why-1211.json'), 'w'), indent=1)
for o in out:
    e = ' '.join(f"{b} {v[0]:+.1f}±{v[1]:.1f}" for b, v in o['edge'].items())
    print(f"{o['champ']:12s} {o['item']:24s} {o['pick']:4.1f}% vs {o['card']:24s} {o['card_pick']:5.1f}% | free gap {o['free_gap']} | by bracket: {e} | buyers ({o['holders'][0]} vs {o['holders'][1]}): {', '.join(o['diffs']) or '-'}")
