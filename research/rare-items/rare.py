"""Rare items that win more on a champion (Nico 12-11: "highest win rate but low pick rate items on champs starting
with my most played ones ... see where they would fit/replace in typical build").

Real data: AramHex items held at game end, 16.22+16.23 pooled, as item-real-lead.json (lead vs the champion's own
win rate, shrunk by games with prior 400, plus the measured counter-buy selection offset; se unshrunk).
Rare = 0.5% to 8% of the champion's games and 1,000+ games (Nico's "own players build it" bar).
Where it fits = the item's buy slot (median slot of the champion's archive buyers when 8+, else all champions'),
compared with the site card's item in that slot (its neighbours, and since Nico's 2026-12-23 call any later card item) - an item held only by players who reach five
items is compared with other fifth items, not with first items (late-buy bias).
Late-buy check: across all champions, lead of common items (5%+) regressed on their buy slot, within champion.

    python3 rare.py <aramhex patches dir> <item-real-lead.json> <card.json> <archive-players.json> <dd item.json> <item-buy-slot.json> <champion ids csv>
"""
import json, sys, os, math
from collections import defaultdict
P, LEAD, CARD, ARCH, DD, SLOT, CIDS = sys.argv[1:8]
# Pick band (env PICK_MIN / PICK_MAX): rare items 0.5-8% by default; the common-item card swaps (Nico's card 'Data
# first', 2026-12-12) run it on 2%+ items, research/card-slots/common/
PICK_MIN, PICK_MAX = float(os.environ.get('PICK_MIN', 0.005)), float(os.environ.get('PICK_MAX', 0.08))
OUT = os.environ.get('OUT', 'rare-items.json')
dd = json.load(open(DD))['data']; name = lambda i: dd.get(str(i), {}).get('name', str(i))
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
lead = json.load(open(LEAD)); keys = lead['keys']; alias_of = {v: k for k, v in keys.items()}
card = {k.lower(): v for k, v in json.load(open(CARD)).items()}
drv = json.load(open(os.path.join(os.path.dirname(SLOT), 'augment-driven.json')))['champions']
gslot = {int(k): v for k, v in json.load(open(SLOT))['items'].items()}
games = defaultdict(lambda: defaultdict(lambda: [0, 0])); champ = defaultdict(lambda: [0, 0])
for p in ('16.22', '16.23'):
    it = json.load(open(os.path.join(P, p, 'items.json'))); he = json.load(open(os.path.join(P, p, 'heroes.json')))
    for c, v in it.items():
        for i, (g, w) in v['items'].items():
            b = int(i) % 10000; games[c][b][0] += g; games[c][b][1] += w
    for c, (g, w) in he.items(): champ[c][0] += g; champ[c][1] += w
slots = defaultdict(lambda: defaultdict(list))
for r in json.load(open(ARCH)):
    leg = [i % 10000 for i in (r.get('items_in_order') or []) if legend(i % 10000)]
    for k, i in enumerate(leg): slots[str(r['champion_id'])][i].append(k + 1)
def slot(c, i):
    s = slots[c].get(i, [])
    if len(s) >= 8: return sorted(s)[len(s) // 2], 'champ'
    return gslot.get(i), 'all'
# late-buy check: within-champion lead vs slot for common items
xs, ys = [], []
for c, L in lead['champions'].items():
    G = champ[c][0]
    pts = [(gslot[int(i)], l) for i, (l, se) in L.items() if int(i) in gslot and G and games[c][int(i)][0] / G >= 0.05 and legend(int(i))]
    if len(pts) < 3: continue
    mx = sum(p[0] for p in pts) / len(pts); my = sum(p[1] for p in pts) / len(pts)
    for s, l in pts: xs.append(s - mx); ys.append(l - my)
slope = sum(x * y for x, y in zip(xs, ys)) / sum(x * x for x in xs)
res = sum((y - slope * x) ** 2 for x, y in zip(xs, ys)) / (len(xs) - 1); se_slope = math.sqrt(res / sum(x * x for x in xs))
print(f'late-buy check: common items gain {slope:+.2f} +- {se_slope:.2f} pts per later slot, within champion ({len(xs)} champion-items)')
out = {}
order = sys.argv[8].split(',') if len(sys.argv) > 8 else sorted(lead['champions'])
for c in order:
    a = alias_of.get(c); L = lead['champions'].get(c, {}); G = champ[c][0]; path = card.get(a, [])
    if not path or not G: continue
    psl = {i: slot(c, i)[0] or (k + 1) for k, i in enumerate(path)}
    rows = []
    for i, (l, se) in L.items():
        i = int(i); g = games[c][i][0]; pr = g / G
        if not legend(i) or i in path or g < 1000 or not (PICK_MIN <= pr < PICK_MAX): continue
        s, src = slot(c, i)
        if s is None: continue
        # compare with the card items it could replace: bought later than it (any slot later; Nico 2026-12-23 "Allow a
        # swapped-in item that's usually bought earlier than the one it replaces?": yes) or at most one slot earlier;
        # the weakest of them is what it would replace
        peers = [j for j in path if psl[j] >= s - 1] or [min(path, key=lambda j: abs(psl[j] - s))]
        rep = min(peers, key=lambda j: L.get(str(j), [0, 0])[0])
        lr, ser = L.get(str(rep), [0, 0])
        gap = l - lr; z = gap / math.hypot(se, ser) if (se or ser) else 0
        rows.append(dict(item=name(i), id=i, pick=round(100 * pr, 2), games=g, wr=round(100 * games[c][i][1] / g, 1),
                         lead=l, se=se, slot=s, slot_src=src, replaces=name(rep), rep_id=rep, rep_lead=lr, gap=round(gap, 1), z=round(z, 1), aug_driven=drv.get(c, {}).get(str(i))))
    rows.sort(key=lambda r: -r['gap'])
    out[a] = dict(card_ids=path, champ_wr=round(100 * champ[c][1] / G, 1), card=[name(i) for i in path], card_slots=[psl[i] for i in path],
                  card_leads=[L.get(str(i), [None])[0] for i in path], rare=rows)
json.dump(dict(slope=[round(slope, 2), round(se_slope, 2)], champions=out), open(OUT, 'w'), indent=1)
for a, v in out.items():
    print(f"\n{a} ({v['champ_wr']}%): card " + ', '.join(f"{n} [{s}] {l:+.1f}" for n, s, l in zip(v['card'], v['card_slots'], v['card_leads']) if l is not None))
    for r in v['rare'][:8]:
        flag = '**' if r['gap'] >= 1 and r['z'] >= 2 else '  '
        print(f"  {flag} {r['item']:<26} pick {r['pick']:>5}% {r['games']:>7} g  lead {r['lead']:+.1f}+-{r['se']:.1f}  slot {r['slot']}({r['slot_src']})  vs {r['replaces']} {r['rep_lead']:+.1f}  gap {r['gap']:+.1f} z {r['z']}" + (f"  augment-driven {r['aug_driven']}" if r['aug_driven'] else ''))
