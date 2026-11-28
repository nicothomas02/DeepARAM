import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
import json, collections, statistics, math
recs = json.load(open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/recs.json"))
names = json.load(open(ROOT + "/web/src/data/augment-names.json"))
dd = json.load(open(ROOT + "/web/public/assets/dd/16.23.1/data/en_US/item.json"))["data"]
legend = {int(k) for k, v in dd.items() if v.get("gold", {}).get("total", 0) >= 2200 and int(k) < 10000}
by = collections.defaultdict(list)
for r in recs: by[r[0]].append(r)
def lift(kind, key):
    num = den = 0; diffs = []; ntot = 0
    for c, L in by.items():
        w = [r for r in L if key in r[kind]]; o = [r for r in L if key not in r[kind]]
        if len(w) < 4 or len(o) < 4: continue
        rw = sum(r[1] for r in w) / sum(r[2] for r in w); ro = sum(r[1] for r in o) / sum(r[2] for r in o)
        h = 2 / (1 / len(w) + 1 / len(o)); diffs.append((rw - ro, h)); ntot += len(w)
    if not diffs or ntot < 120: return None
    W = sum(h for _, h in diffs); m = sum(d * h for d, h in diffs) / W
    var = sum(h * (d - m) ** 2 for d, h in diffs) / W
    se = math.sqrt(var / max(1, len(diffs) - 1)) if len(diffs) > 1 else 1
    return m, se, ntot, len(diffs)
out = {}
for kind, keys in ((3, legend), (4, {a for r in recs for a in r[4]})):
    res = []
    for k in keys:
        x = lift(kind, k)
        if x: res.append((k, *x))
    base = statistics.median(r[1] for r in res)
    res.sort(key=lambda r: -r[1])
    nm = (lambda k: dd[str(k)]["name"]) if kind == 3 else (lambda k: names.get(str(k), str(k)))
    print("ITEMS" if kind == 3 else "AUGMENTS", len(res), "median lift", round(base, 4))
    for k, m, se, n, nc in res[:15]: print(f"  {nm(k):28} {100*(m-base):+5.1f} pts ±{100*se:.1f}  games {n} champs {nc}")
    print("  ...bottom")
    for k, m, se, n, nc in res[-6:]: print(f"  {nm(k):28} {100*(m-base):+5.1f} pts ±{100*se:.1f}  games {n} champs {nc}")
    out["items" if kind == 3 else "augments"] = [dict(id=k, name=nm(k), lift_vs_median=round(m - base, 4), se=round(se, 4), games=n, champs=nc) for k, m, se, n, nc in res]
json.dump(out, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/lift.json", "w"), indent=1)
