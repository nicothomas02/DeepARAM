"""Which niche/played build styles clearly beat the champion's default, slot-fair and augment-free (Nico 12-11).
Each core item of the style vs the default path's item at the same legendary buy slot (champion's own median slot,
else all champions', else its core position), AramHex 16.23 item win rates minus augment-driven points
(augment_free.json). Clear = mean lead >= 1 pt and >= 2 SE. Input: /tmp/styles-dump.json (champion pages)."""
import json, math, sys
R = sys.argv[1] if len(sys.argv) > 1 else '/tmp/gen'
d = json.load(open('/tmp/styles-dump.json'))
P = R + '/data/aramhex/patches/16.23/'
H = json.load(open(P + 'heroes.json')); IT = json.load(open(P + 'items.json'))
AF = json.load(open(R + '/data/estimates/augment_free.json'))['champions']
BS = json.load(open(R + '/web/src/data/item-buy-slot.json'))
names = {v: k for k, v in json.load(open(R + '/web/src/data/champion-ids.json')).items()}
dd = json.load(open('/home/user/DeepARAM/web/public/assets/dd/16.24.1/data/en_US/item.json'))['data']
nm = lambda i: dd.get(str(i % 100000 if i > 200000 else i), {}).get('name', str(i))[:16]
def stat(cid, i):
    r = IT[cid]['items'].get(str(i)) or IT[cid]['items'].get(str(i % 10000))
    if not r: return None
    g, w = r; sh, a = (AF.get(cid, {}).get("hold", {}).get(str(i)) or [0, 0]); a = a * MODE(sh)
    p = w / g
    return dict(free=100 * p - a, se=100 * math.sqrt(p * (1 - p) / g), pick=g / H[cid][0], g=g)
def slot(alias, i, pos):
    own = BS['champions'].get(alias.lower(), {})
    return own.get(str(i)) or BS['items'].get(str(i)) or pos + 1
out = []
for x in d:
    cid = str(x['id'])
    if cid not in IT: continue
    path = [i for i in (x['rec']['path'] if x['rec'] else x['card']) if dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2200 or i > 100000]
    if not path: continue
    dflt = x['rec']['style'] if x['rec'] else x['mainStyle']
    for b in x['builds']:
        if not b['niche'] or b['style'] == dflt: continue
        sls = [slot(x['a'], i, k) for k, i in enumerate(b['core'])]
        if sum(sls) / len(sls) > 3: continue  # late items of another build (Zeri), not a style
        diffs = []; ses = []; picks = []
        for k, i in enumerate(b['core']):
            s = stat(cid, i)
            if not s: continue
            sl = slot(x['a'], i, k)
            j = path[min(len(path), int(sl)) - 1]
            t = stat(cid, j)
            if not t or j == i: continue
            diffs.append(s['free'] - t['free']); ses.append(math.hypot(s['se'], t['se'])); picks.append(s['pick'])
        if len(diffs) < 2: continue
        lead = sum(diffs) / len(diffs); se = math.sqrt(sum(v * v for v in ses)) / len(ses)
        out.append(dict(champ=x['a'], default=dflt, style=b['style'], played=b['played'], share=b['share'], ds=b['ds'],
                        lead=round(lead, 2), se=round(se, 2), clear=lead >= 1 and lead >= 2 * se, minpick=min(picks),
                        core=[nm(i) for i in b['core']]))
json.dump(out, open('/mnt/project-files/research/style-gaps/contenders.json', 'w'), indent=1)
for F in (0.05, 0.03, 0.02, 0.01):
    c = [o for o in out if o['clear'] and o['share'] >= F]
    print(f'== style share >= {F:.0%}: {len(c)} clear')
    for o in sorted(c, key=lambda o: -o['lead']):
        print(f"  {o['champ']:12s} {o['default']:9s} -> {o['style']:9s} lead {o['lead']:+5.1f} (se {o['se']:.1f}) share {o['share']:5.1%} min item pick {o['minpick']:5.1%} {'played' if o['played'] else 'niche'} | {', '.join(o['core'])}")
