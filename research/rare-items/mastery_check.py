"""Nico 2026-12-11: are Zeri's Hexplate / Stormrazor buyers more experienced on her? No mastery in match data and
no lookups yet, so the proxy is how often the same player appears on the same champion in the owner archive
(Nico's lobbies). Pooled check: every item's buyers vs their champion's players (log games-on-champ, within champion)."""
import gzip, json, os, sys, math, statistics
from collections import Counter, defaultdict
A = sys.argv[1]; owner = json.load(open(os.path.join(A, 'meta.json'))).get('ownerPuuid') or json.load(open(os.path.join(A, 'meta.json'))).get('puuid')
rows = []
for f in sorted(os.listdir(os.path.join(A, 'games'))):
    d = json.load(gzip.open(os.path.join(A, 'games', f)))
    pu = {x['participantId']: x['player']['puuid'] for x in d['participantIdentities']}
    for p in d['participants']:
        st = p['stats']
        rows.append(dict(c=p['championId'], u=pu[p['participantId']], items={st.get(f'item{k}', 0) % 10000 for k in range(6)} - {0}))
cnt = Counter((r['u'], r['c']) for r in rows); tot = Counter(r['u'] for r in rows)
for r in rows: r['n'] = cnt[(r['u'], r['c'])]; r['t'] = tot[r['u']]; r['lx'] = math.log(r['n'])
by = defaultdict(list)
for r in rows: by[r['c']].append(r)
mu = {c: statistics.mean(r['lx'] for r in rs) for c, rs in by.items()}
Z = 221; names = {3073: 'Experimental Hexplate', 3095: 'Stormrazor', 3031: 'Infinity Edge', 3085: "Runaan's Hurricane", 3036: "Lord Dominik's", 3139: 'Mercurial Scimitar', 3161: 'Spear of Shojin'}
z = by[Z]
print(f"Zeri: {len(z)} players in archive; {sum(r['n'] == 1 for r in z)} seen on her once; owner among them: {sum(r['u'] == owner for r in z)}")
for it, nm in names.items():
    h = [r for r in z if it in r['items']]
    if h: print(f"  {nm}: {len(h)} buyers, Zeri games each in archive {sorted(r['n'] for r in h)}, owner {sum(r['u']==owner for r in h)}")
print(f"  all Zeri players: median Zeri games {statistics.median(r['n'] for r in z)}, mean {statistics.mean(r['n'] for r in z):.1f}")
# pooled: buyers' experience on their champion above that champion's usual (log scale), per item with 20+ buyers
res = []
for it in {i for r in rows for i in r['items']}:
    h = [r for r in rows if it in r['items']]
    if len(h) < 20: continue
    d = [r['lx'] - mu[r['c']] for r in h]; m = statistics.mean(d); se = statistics.stdev(d) / math.sqrt(len(d))
    res.append((m / se, it, len(h), m, se))
res.sort()
for k in (3073, 3095):
    x = [r for r in res if r[1] == k]
    print(f"pooled {names[k]}: " + (f"{x[0][2]} buyers, experience vs champion usual {math.exp(x[0][3]):.2f}x games (z {x[0][0]:+.1f})" if x else "under 20 buyers"))
print("items whose buyers are most experienced on their champion (z):", [(it, n, round(zz, 1)) for zz, it, n, m, se in res[-6:]])
