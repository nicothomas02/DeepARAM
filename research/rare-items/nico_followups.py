"""Nico's 12-11 follow-ups on the real-only swaps, from the owner archive (games + minute timelines, all ten players).
 (2) Irelia Maw vs Sterak's: enemy magic-damage share of Maw / Sterak's holders (all champions, within champion), and
     how many health items Irelia and other Sterak's holders own.
 (3) Katarina Stridebreaker: when Tiamat is bought, how long it's held, and which legendary Stridebreaker is.
 (1) Gwen / AP on-hit Statikk Shiv: share of Shiv holders with Ethereal Weapon, BEES! / Bouncing Bees, Master of Duality.
    python3 nico_followups.py <archive dir> <dd item.json> <champion.json (DD)>
"""
import json, gzip, os, sys, statistics
from collections import defaultdict, Counter
G, DD, CH = sys.argv[1:4]
dd = json.load(open(DD))['data']; ch = json.load(open(CH))['data']
tags = {int(v['key']): v['tags'] for v in ch.values()}; info = {int(v['key']): v.get('info', {}) for v in ch.values()}
magic = lambda c: info.get(c, {}).get('magic', 0) / max(1, info.get(c, {}).get('magic', 0) + info.get(c, {}).get('attack', 0))
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
hp_item = lambda i: dd.get(str(i), {}).get('stats', {}).get('FlatHPPoolMod', 0) >= 300 and legend(i)
def load(p):
    with (gzip.open(p) if p.endswith('.gz') else open(p)) as f: return json.load(f)
rows = []
for fn in sorted(os.listdir(os.path.join(G, 'games'))):
    gid = fn.split('.')[0]
    try: g = load(os.path.join(G, 'games', fn))
    except Exception: continue
    tp = os.path.join(G, 'timelines', gid + '.json.gz')
    tl = load(tp) if os.path.exists(tp) else None
    ps = g['participants']; teams = {p['participantId']: p['teamId'] for p in ps}
    ev = defaultdict(list)
    if tl:
        for fr in tl['frames']:
            for e in fr['events']:
                if e.get('type') in ('ITEM_PURCHASED', 'ITEM_SOLD', 'ITEM_DESTROYED', 'ITEM_UNDO') and e.get('participantId'):
                    ev[e['participantId']].append((e['timestamp'] / 60000, e['type'], e.get('itemId') or e.get('beforeId')))
    for p in ps:
        st = p.get('stats', {})
        items = [st.get(f'item{k}', 0) % 10000 for k in range(7)]
        enemies = [q['championId'] for q in ps if q['teamId'] != p['teamId']]
        rows.append(dict(game=gid, champ=p['championId'], win=bool(st.get('win')), items=[i for i in items if i],
                         emagic=statistics.mean(magic(c) for c in enemies), ev=ev.get(p['participantId'], []),
                         augs=[st.get(f'playerAugment{k}', 0) for k in range(1, 7) if st.get(f'playerAugment{k}')]))
print(f'{len(rows)} players, {sum(1 for r in rows if r["ev"])} with timelines')
# (2) Maw vs Sterak's: enemy magic share of holders vs the same champion's other players
def share(item):
    d = []
    by = defaultdict(list)
    for r in rows: by[r['champ']].append(r)
    for c, rs in by.items():
        h = [r for r in rs if item in r['items']]
        if not h or len(h) == len(rs): continue
        base = statistics.mean(r['emagic'] for r in rs)
        d += [r['emagic'] - base for r in h]
    return len(d), statistics.mean(d) if d else 0, (statistics.stdev(d) / len(d) ** .5) if len(d) > 1 else 0
for it, nm in ((3156, "Maw of Malmortius"), (3053, "Sterak's Gage")):
    n, m, se = share(it); print(f'(2) {nm}: {n} holders, enemy magic share vs same champion {100*m:+.1f} +- {100*se:.1f} pts')
ir = [r for r in rows if r['champ'] == 39]
print(f'(2) Irelia: {len(ir)} players; health items owned (300+ HP legendaries): mean {statistics.mean(sum(hp_item(i) for i in r["items"]) for r in ir):.2f}')
st_h = [r for r in rows if 3053 in r['items'] and 'Fighter' in tags.get(r['champ'], [])]
print(f'(2) other fighters holding Sterak\'s: {len(st_h)}, health items besides it {statistics.mean(sum(hp_item(i) for i in r["items"] if i != 3053) for r in st_h):.2f}')
irs = [r for r in ir if 3053 in r['items']]; irm = [r for r in ir if 3156 in r['items']]
print(f'(2) Irelia with Sterak\'s {len(irs)} ({sum(r["win"] for r in irs)} wins), with Maw {len(irm)} ({sum(r["win"] for r in irm)} wins); Irelia health items besides Sterak\'s {statistics.mean([sum(hp_item(i) for i in r["items"] if i != 3053) for r in irs] or [0]):.2f}')
for lo, hi in ((0, .35), (.35, .5), (.5, 1)):
    for it in (3156, 3053):
        h = [r for r in rows if it in r['items'] and lo <= r['emagic'] < hi and 'Fighter' in tags.get(r['champ'], [])]
        if h: print(f'    fighters, enemy magic {lo:.2f}-{hi:.2f}: {dd[str(it)]["name"]} {len(h)} holders win {100*sum(r["win"] for r in h)/len(h):.0f}%')
# (3) Katarina Stridebreaker
k = [r for r in rows if r['champ'] == 55 and r['ev']]
for r in k:
    bought = [(t, i) for t, ty, i in r['ev'] if ty == 'ITEM_PURCHASED']
    sb = next((t for t, i in bought if i == 6631), None)
    if sb is None: continue
    tia = next((t for t, i in bought if i == 3077), None)
    legs = [i for t, i in bought if legend(i)]
    print(f'(3) Kat game {r["game"]}: Tiamat at {tia and round(tia,1)} min, Stridebreaker at {round(sb,1)} min (legendary #{legs.index(6631)+1 if 6631 in legs else "?"}), held Tiamat {round(sb-tia,1) if tia else "-"} min, win {r["win"]}')
tk = [r for r in rows if r['champ'] == 55 and r['ev']]
tia_hold = []
for r in tk:
    b = [(t, i) for t, ty, i in r['ev'] if ty == 'ITEM_PURCHASED']
    t0 = next((t for t, i in b if i == 3077), None)
    if t0 is None: continue
    t1 = next((t for t, ty, i in r['ev'] if i == 3077 and ty in ('ITEM_DESTROYED', 'ITEM_SOLD') and t >= t0), None)
    tia_hold.append((t1 - t0) if t1 else None)
print(f'(3) Katarinas with timelines {len(tk)}; bought Tiamat {len(tia_hold)}; held to game end {sum(x is None for x in tia_hold)}; median hold before it went {statistics.median([x for x in tia_hold if x is not None] or [0]):.1f} min')
# (1) Statikk Shiv holders' augments, AP champions (Mage/Gwen/Kayle-like: magic share >= .6)
AUG = {1029: 'Ethereal Weapon', 29: 'Ethereal Weapon', 3086: 'BEES!', 3048: 'Bouncing Bees', 1054: 'Master of Duality', 54: 'Master of Duality'}
for grp, test in (("AP champions", lambda c: magic(c) >= .6), ("Gwen", lambda c: c == 887)):
    pl = [r for r in rows if test(r['champ'])]
    h = [r for r in pl if 3087 in r['items']]; o = [r for r in pl if 3087 not in r['items']]
    for a in sorted(set(AUG.values())):
        ids = {k for k, v in AUG.items() if v == a}
        hh = sum(any(x in ids for x in r['augs']) for r in h); oo = sum(any(x in ids for x in r['augs']) for r in o)
        print(f'(1) {grp}: Shiv holders {len(h)}, with {a} {hh} ({100*hh/max(1,len(h)):.0f}%) vs non-holders {100*oo/max(1,len(o)):.1f}%')
