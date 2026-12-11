"""Nico 2026-12-11: Mercurial vs enemy CC in general (often magic champions); Kaenic Rookern vs Maw against magic-poke
teams. Owner archive, all ten players; each buyer's enemy team vs their champion's usual enemy team (within champion).
Enemy CC = enemy timeCCingOthers per minute; magic share = enemy magic damage to champions / all their damage;
poke mages = enemy champions tagged Mage with 500+ range (Data Dragon)."""
import gzip, json, os, sys, math, statistics
from collections import defaultdict
A, DD = sys.argv[1], sys.argv[2]
ch = json.load(open(os.path.join(DD, 'champion.json')))['data']
poke = {int(v['key']) for v in ch.values() if 'Mage' in v['tags'] and v['stats']['attackrange'] >= 500}
IT = {3139: 'Mercurial', 3140: 'QSS', 2504: 'Kaenic Rookern', 3156: 'Maw', 4401: 'Force of Nature', 3065: 'Spirit Visage'}
rows = []
for f in sorted(os.listdir(os.path.join(A, 'games'))):
    d = json.load(gzip.open(os.path.join(A, 'games', f))); mins = d['gameDuration'] / 60
    ps = d['participants']
    for p in ps:
        st = p['stats']; foes = [q for q in ps if q['teamId'] != p['teamId']]
        tot = sum(q['stats'].get('totalDamageDealtToChampions', 0) for q in foes) or 1
        rows.append(dict(c=p['championId'], win=bool(st.get('win')), mins=mins,
            items={st.get(f'item{k}', 0) % 10000 for k in range(6)},
            cc=sum(q['stats'].get('timeCCingOthers', 0) for q in foes) / mins,
            mag=sum(q['stats'].get('magicDamageDealtToChampions', 0) for q in foes) / tot,
            poke=sum(q['championId'] in poke for q in foes)))
K = ['cc', 'mag', 'poke', 'mins']
by = defaultdict(list)
for r in rows: by[r['c']].append(r)
mu = {c: {k: statistics.mean(r[k] for r in rs) for k in K} for c, rs in by.items()}
sd = {k: statistics.pstdev(r[k] - mu[r['c']][k] for r in rows) for k in K}
print(f"usual spread (sd within champion): enemy CC {sd['cc']:.2f} s/min, magic share {sd['mag']:.3f}, poke mages {sd['poke']:.2f}, game {sd['mins']:.1f} min")
dev = {}
for it, nm in IT.items():
    h = [r for r in rows if it in r['items']]
    out = []
    for k in K:
        x = [r[k] - mu[r['c']][k] for r in h]; m = statistics.mean(x); se = statistics.stdev(x) / math.sqrt(len(x))
        dev[(it, k)] = x; out.append(f"{k} {m:+.3f} (z {m/se:+.1f})")
    print(f"{nm:16s} {len(h):4d} buyers: " + ', '.join(out))
print("Kaenic minus Maw buyers (difference of within-champion deviations):")
for k in K:
    a, b = dev[(2504, k)], dev[(3156, k)]
    d = statistics.mean(a) - statistics.mean(b); se = math.sqrt(statistics.variance(a) / len(a) + statistics.variance(b) / len(b))
    print(f"  {k}: {d:+.3f} +- {se:.3f} (z {d/se:+.1f})")
print("win % of buyers by enemy poke mages (0-1 vs 2+) and magic share (below/above champion usual):")
for it in (2504, 3156, 3139):
    h = [r for r in rows if it in r['items']]
    for k, cut in (('poke', lambda r: r['poke'] >= 2), ('mag', lambda r: r['mag'] > mu[r['c']]['mag'])):
        hi = [r['win'] for r in h if cut(r)]; lo = [r['win'] for r in h if not cut(r)]
        if hi and lo: print(f"  {IT[it]} {k}: high {100*sum(hi)/len(hi):.0f}% of {len(hi)}, low {100*sum(lo)/len(lo):.0f}% of {len(lo)}")
