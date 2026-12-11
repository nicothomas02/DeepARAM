"""Nico's 6 gap answers (2026-12-11), tested as general observations on the owner archive (circumstances.py's rows,
same-role buyers vs each champion's own). Prints win % of holders split by each circumstance, and augment holding.
    python3 gaps_1211.py <archive dir> <dd item.json> <dd champion.json> <judged> <swap log>
"""
import runpy, sys, os, statistics, math
here = os.path.dirname(os.path.abspath(__file__))
sys.argv = [os.path.join(here, 'circumstances.py')] + sys.argv[1:6] + ['/tmp/_circ_gaps.json']
G = runpy.run_path(sys.argv[0])
rows, tags, by, base = G['rows'], G['tags'], G['by'], G['base']
role = lambda r: tags.get(r['champ'], [''])[0]
def wr(h): return (len(h), 100 * statistics.mean(r['win'] for r in h) if h else float('nan'))
def split(item, roles, key, cut=0.0, label=''):
    h = [r for r in rows if item in r['items'] and role(r) in roles]
    hi = [r for r in h if r['c'][key] - base[r['champ']][key] > cut]; lo = [r for r in h if r not in hi]
    (n1, w1), (n2, w2) = wr(hi), wr(lo)
    se = math.sqrt(w1 * (100 - w1) / max(n1, 1) + w2 * (100 - w2) / max(n2, 1))
    print(f"  {G['iname'](item)} ({'/'.join(roles)}) {label or key}: above usual {n1} win {w1:.0f}% | below {n2} win {w2:.0f}% | diff {w1-w2:+.1f} +- {se:.1f}")
    return w1 - w2, se
def did(a, b, roles, key, label=''):
    print(f" {label}"); x, s1 = split(a, roles, key); y, s2 = split(b, roles, key)
    print(f"  -> difference in differences {x-y:+.1f} +- {math.sqrt(s1*s1+s2*s2):.1f}")
def with_aug(item, roles, augs, label):
    h = [r for r in rows if item in r['items'] and role(r) in roles]
    a = [r for r in h if r['augs'] & augs]; b = [r for r in h if not r['augs'] & augs]
    (n1, w1), (n2, w2) = wr(a), wr(b)
    print(f"  {G['iname'](item)} ({'/'.join(roles)}) with {label}: {n1} ({100*n1/max(1,len(h)):.0f}% of holders) win {w1:.0f}% | without {n2} win {w2:.0f}%")
def with_item(item, roles, other, label):
    h = [r for r in rows if item in r['items'] and role(r) in roles]
    a = [r for r in h if r['items'] & other]; b = [r for r in h if not r['items'] & other]
    (n1, w1), (n2, w2) = wr(a), wr(b)
    print(f"  {G['iname'](item)} ({'/'.join(roles)}) with {label}: {n1} win {w1:.0f}% | without {n2} win {w2:.0f}%")
M, A, F, MG = ['Marksman'], ['Assassin'], ['Fighter'], ['Mage']
print("1. Hexoptics scales late: win split by game length (vs Yun Tal, Navori)")
did(2523, 3032, M, 'len', 'Hexoptics vs Yun Tal'); did(2523, 6675, M, 'len', 'Hexoptics vs Navori')
print("2. Terminus with frequent on-hits (Runaan's / Guinsoo's in the build)")
with_item(3302, M, {3085, 3124}, "Runaan's or Guinsoo's"); with_item(3036, M, {3085, 3124}, "Runaan's or Guinsoo's")
print("3. Youmuu's on assassins vs Serylda's: enemy tanks")
did(3142, 6694, A, 'etank', "Youmuu's vs Serylda's"); split(3036, A, 'etank')
print("4. Archangel's vs Stormsurge on mages: augments")
with_aug(4646, MG, {3150}, 'Upgrade Stormsurge'); with_aug(3003, MG, {1311, 311}, 'Overflow'); with_aug(3003, MG, {3059}, 'No Mana, No Problem')
print("5. Banshee's: enemy magic share, enemy tanks")
did(3102, 3135, MG, 'emag', "Banshee's vs Void Staff"); split(3102, MG, 'etank')
print("6. Shiv vs BotRK on assassins: augments, enemy tanks")
with_aug(3087, A, {1054, 54, 1036, 36}, 'Master of Duality or Firebrand'); with_aug(3153, A, {1054, 54, 1036, 36}, 'Master of Duality or Firebrand')
did(3153, 6672, A + F, 'etank', 'BotRK vs Kraken')
