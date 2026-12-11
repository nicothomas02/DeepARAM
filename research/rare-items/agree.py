"""Swaps where real games clearly favour the rare item (gap > 1 pt + 2 SE, the engine's DATA_VETO_MARGIN test), its
buyers are not augment-led (< 40%), and the calibrated simulator agrees (+0.5 pts or more)."""
import json, re, sys
R = json.load(open(sys.argv[1]))['champions']
import os
SIMD = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'simulator', 'data')
role = {c['id'].lower(): c.get('role') for c in json.load(open(os.path.join(SIMD, 'champions.json')))['champions']}
sys.path.insert(0, os.path.join(SIMD, '..', 'tools'))
from calibration import style_tags
sitems = {v['id'] % 10000: set(v.get('roles', [])) for v in json.load(open(os.path.join(SIMD, 'items.json')))['items'].values() if v.get('id')}
def style(i): return style_tags(sitems.get(i, set()))
L = json.load(open(sys.argv[2])); S = sys.argv[3]
sim = {}
for l in open(S):
    m = re.match(r"(\S+)\s+(.+?)\s+for (.+?)\s+real gap .*sim ([+-][\d.]+)", l)
    if m: sim[(m[1], m[2].strip())] = float(m[4])
keep = []
for a, v in R.items():
    for r in v['rare']:
        se = r['gap'] / r['z'] if r['z'] else 9
        led = (L.get(f"{role.get(a)}:{r['id']}") or {}).get('led_share') or 0
        card_st = set().union(*(style(i) for i in v['card_ids'])) if v.get('card_ids') else set()
        other = bool(style(r['id'])) and not (style(r['id']) & card_st)
        s = sim.get((a, r['item']))
        r.update(sim=s, led=led, clear=r['gap'] - 1 - 2 * se >= 0, other_style=other)
        if r['clear'] and led < 0.4 and not other and s is not None and s >= 0.5: keep.append((a, r['item'], r['replaces'], r['gap'], s, led))
json.dump(R, open(sys.argv[1].replace('.json', '-judged.json'), 'w'), indent=1)
print(f'{len(keep)} swaps on {len({k[0] for k in keep})} champions')
for k in sorted(keep, key=lambda x: -x[3]): print(f'  {k[0]:<12} {k[1]:<26} for {k[2]:<26} real {k[3]:+.1f}  sim {k[4]:+.1f}  augment-led {k[5]:.0%}')
