"""Are a flagged item's buyers led by an augment? Owner archive (all ten players, 12,490 rows), pooled over every
champion that buys the item, within champion: for each augment, holders' build rate vs the same champions' non-holders.
An item is augment-led when augments with build-rate lift >= 2 (z >= 3) account for >= 40% of its buyers."""
import json, sys, math
from collections import defaultdict, Counter
A = json.load(open(sys.argv[1])); rare = json.load(open(sys.argv[2]))['champions']; an = json.load(open(sys.argv[3]))
an = an.get('names', an)
# per role group (sim role of the champion): a pooled count over every buyer hides e.g. Draw Your Sword marksmen
champs_sim = json.load(open(sys.argv[5]))['champions']
role = {c['champion_id']: c.get('role') for c in champs_sim}; alias_role = {c['id'].lower(): c.get('role') for c in champs_sim}
items = {(alias_role.get(a), r['id']) for a, v in rare.items() for r in v['rare'] if r['gap'] >= 1 and r['z'] >= 2}
if len(sys.argv) > 6:  # also the replacements already in card-slot-swaps.json
    items |= {(role.get(int(c)), int(l)) for c, m in json.load(open(sys.argv[6]))['champions'].items() for l in m.values()}
buy = lambda r, i: i in {x % 10000 for x in (r.get('items_in_order') or [])}
by_c = defaultdict(list)
for r in A: by_c[r['champion_id']].append(r)
out = {}
for ro, i in sorted(items, key=str):
    champs = [c for c, rs in by_c.items() if role.get(c) == ro and sum(buy(r, i) for r in rs) >= 1]
    rows = [r for c in champs for r in by_c[c]]
    buyers = [r for r in rows if buy(r, i)]
    if len(buyers) < 15: out[f'{ro}:{i}'] = dict(buyers=len(buyers), led=None); continue
    base = {c: sum(buy(r, i) for r in by_c[c]) / len(by_c[c]) for c in champs}
    led = []
    for a in {a for r in buyers for a in r['augments']}:
        h = [r for r in rows if a in r['augments']]
        if len(h) < 8: continue
        exp = sum(base[r['champion_id']] for r in h); obs = sum(buy(r, i) for r in h)
        z = (obs - exp) / math.sqrt(max(exp * (1 - exp / len(h)), 1e-9))
        if obs >= 3 and obs / max(exp, 1e-9) >= 2 and z >= 3: led.append((a, obs, round(obs / exp, 1)))
    led_buyers = sum(any(a in r['augments'] for a, _, _ in led) for r in buyers)
    out[f'{ro}:{i}'] = dict(buyers=len(buyers), led_share=round(led_buyers / len(buyers), 2),
                  augs=[(an.get(str(a), a), o, l) for a, o, l in sorted(led, key=lambda x: -x[1])[:4]])
json.dump(out, open('aug-led.json', 'w'), indent=1)
dd = json.load(open(sys.argv[4]))['data']
for k, v in out.items(): print(k.split(':')[0], dd.get(k.split(':')[1], {}).get('name', k), v)
