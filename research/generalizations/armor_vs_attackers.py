"""Does armor do its job against teams counted by what they built, as it did against 2+ marksmen? (Nico 2026-12-11: no
class generalizations; the "Vs auto attacks" armor swap was validated only on 2+ Marksman-class enemies, 2026-11-23.)

Each legendary buy in the owner archive's timelines (all ten players, minute 6+, 5+ minutes of game left): the change in
the buyer's physical share of damage taken, the 5 minutes after the buy vs the 5 before. Effect = armor buys minus
other buys of the same legendary slot, in games where the trigger holds at that minute; placebo = the same where it
doesn't. Triggers: class (2+ Marksman enemies, the engine today), built (2+ enemies whose finished legendaries are mostly
attack-speed or crit items; class before their first legendary), and both.
    python3 armor_vs_attackers.py <archive dir> <champions/tags.json> <dd item.json>
"""
import json, gzip, os, sys, math, statistics as st
from collections import defaultdict
A, TAGS, DDI = sys.argv[1:4]
tags = {v['id']: v for v in json.load(open(TAGS))['champions'].values()}
arch = lambda c: set((tags.get(c) or {}).get('subclasses') or (tags.get(c) or {}).get('classes') or [])
dd = json.load(open(DDI))['data']
leg = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', []) and not dd.get(str(i), {}).get('into')
stat = lambda i: dd.get(str(i), {}).get('stats', {})
armor = lambda i: 'FlatArmorMod' in stat(i)
attack = lambda i: any(k in stat(i) for k in ('PercentAttackSpeedMod', 'FlatCritChanceMod'))
W = 5
rows = []
for fn in os.listdir(os.path.join(A, 'timelines')):
    gid = fn.split('.')[0]; gp = os.path.join(A, 'games', gid + '.json.gz')
    if not os.path.exists(gp): continue
    try: g = json.load(gzip.open(gp)); tl = json.load(gzip.open(os.path.join(A, 'timelines', fn)))
    except Exception: continue
    team = {p['participantId']: p['teamId'] for p in g['participants']}; champ = {p['participantId']: p['championId'] for p in g['participants']}
    frames = tl['frames']
    taken = lambda pid, m, k: frames[min(m, len(frames) - 1)]['participantFrames'][str(pid)]['damageStats'][k]
    buys = defaultdict(list)
    for fr in frames:
        for e in fr['events']:
            if e.get('type') == 'ITEM_PURCHASED' and leg(e['itemId'] % 10000): buys[e['participantId']].append((e['timestamp'] / 60000, e['itemId'] % 10000))
    for pid, bl in buys.items():
        seen = set(); k = 0
        for t, i in bl:
            if i in seen: continue
            seen.add(i); k += 1
            m = int(t)
            if m < 6 or m + W >= len(frames) - 1: continue
            def share(a, b):
                tot = taken(pid, b, 'totalDamageTaken') - taken(pid, a, 'totalDamageTaken')
                return (taken(pid, b, 'physicalDamageTaken') - taken(pid, a, 'physicalDamageTaken')) / tot if tot > 300 else None
            pre, post = share(m - W, m), share(m + 1, m + 1 + W)
            if pre is None or post is None: continue
            foes = [q for q in team if team[q] != team[pid]]
            held = {q: [x for tt, x in buys.get(q, []) if tt <= t] for q in foes}
            cls = sum('Marksman' in arch(champ[q]) for q in foes)
            blt = sum((sum(map(attack, held[q])) * 2 > len(held[q])) if held[q] else ('Marksman' in arch(champ[q])) for q in foes)
            rows.append(dict(k=min(k, 4), armor=armor(i), d=post - pre, cls=cls >= 2, blt=blt >= 2))
def eff(sel):
    by = defaultdict(lambda: ([], []))
    for r in sel: by[r['k']][0 if r['armor'] else 1].append(r['d'])
    num = den = var = 0
    for a, o in by.values():
        if len(a) < 5 or len(o) < 5: continue
        w = len(a) * len(o) / (len(a) + len(o)); d = st.mean(a) - st.mean(o)
        num += w * d; den += w; var += w * w * (st.pvariance(a) / len(a) + st.pvariance(o) / len(o))
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), sum(r['armor'] for r in sel)) if den else None
print(len(rows), 'legendary buys; effect = armor minus other buys, pts of physical share taken (SE, armor buys)')
for name, f in (('class: 2+ Marksman', lambda r: r['cls']), ('built: 2+ attack-item enemies (class before items)', lambda r: r['blt']),
                ('built only (class says no)', lambda r: r['blt'] and not r['cls']), ('class only (built says no)', lambda r: r['cls'] and not r['blt']),
                ('neither', lambda r: not r['cls'] and not r['blt'])):
    on = [r for r in rows if f(r)]
    print(f'  {name:52s} lit {len(on)/len(rows):5.1%}  armor effect {eff(on)}')
