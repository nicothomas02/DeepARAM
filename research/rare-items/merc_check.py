"""Nico 2026-12-11: is Mercurial Scimitar bought vs Malzahar (suppression ults) and/or when the buyer skipped Cleanse?
Owner archive, all ten players per game; rates compared within champion (expected = champion's own Mercurial rate)."""
import gzip, json, os, sys, math
from collections import defaultdict
A = sys.argv[1]; MERC = 3139; QSS = 3140; CLEANSE = 1
SUPP = {90: 'Malzahar', 19: 'Warwick', 72: 'Skarner', 6: 'Urgot'}
rows = []
for f in sorted(os.listdir(os.path.join(A, 'games'))):
    d = json.load(gzip.open(os.path.join(A, 'games', f)))
    ps = d['participants']
    for p in ps:
        st = p['stats']; items = {st.get(f'item{k}', 0) % 10000 for k in range(7)}
        foes = {q['championId'] for q in ps if q['teamId'] != p['teamId']}
        rows.append(dict(c=p['championId'], merc=MERC in items, qss=QSS in items, win=bool(st.get('win')),
                         cleanse=CLEANSE in (p['spell1Id'], p['spell2Id']), malz=90 in foes, supp=bool(foes & set(SUPP))))
by = defaultdict(list)
for r in rows: by[r['c']].append(r)
rate = {c: sum(r['merc'] for r in rs) / len(rs) for c, rs in by.items()}
crate = {c: sum(r['cleanse'] for r in rs) / len(rs) for c, rs in by.items()}
def oe(sel, key='merc', base=rate):
    s = [r for r in rows if sel(r)]; o = sum(r[key] for r in s); e = sum(base[r['c']] for r in s)
    return len(s), o, e
out = []
for lab, sel in [('enemy Malzahar', lambda r: r['malz']), ('no enemy Malzahar', lambda r: not r['malz']),
                 ('enemy suppression ult (Malz/WW/Skarner/Urgot)', lambda r: r['supp']), ('no suppression ult', lambda r: not r['supp']),
                 ('took Cleanse', lambda r: r['cleanse']), ('no Cleanse', lambda r: not r['cleanse'])]:
    n, o, e = oe(sel); z = (o - e) / math.sqrt(max(e, 1e-9))
    out.append(f"Mercurial when {lab}: {o} of {n} players, expected {e:.1f} from their champions' usual rate -> {o/max(e,1e-9):.2f}x (z {z:+.1f})")
m = [r for r in rows if r['merc']]
out.append(f"Mercurial buyers who took Cleanse: {sum(r['cleanse'] for r in m)} of {len(m)}; expected {sum(crate[r['c']] for r in m):.1f} from their champions' usual Cleanse rate")
out.append(f"Mercurial buyers facing Malzahar: {sum(r['malz'] for r in m)} of {len(m)}; any suppression ult: {sum(r['supp'] for r in m)}")
z = [r for r in rows if r['c'] == 221]
out.append(f"Zeri: {len(z)} players, {sum(r['merc'] for r in z)} Mercurial, {sum(r['qss'] for r in z)} QSS, {sum(r['cleanse'] for r in z)} Cleanse, {sum(r['malz'] for r in z)} vs Malzahar; Mercurial buyers vs Malzahar {sum(r['malz'] for r in z if r['merc'])}, with Cleanse {sum(r['cleanse'] for r in z if r['merc'])}")
print('\n'.join(out))
