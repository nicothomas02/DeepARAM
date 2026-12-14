"""Fair test per variant: within champion x k, players whose real next legendary = the variant's top vs the rest
(weighted mean difference, win points), plus head-to-head vs today where the tops differ."""
import json, sys, math
from collections import defaultdict
rows = [json.loads(l) for f in sys.argv[1:] for l in open(f)]
V = list(rows[0]["top"].keys())
def fair(var, sub=None):
    cells = defaultdict(lambda: [[], []])
    for x in rows:
        if sub and not sub(x): continue
        t = x["top"][var]
        cells[(x["c"], x["k"])][1 if x["real"] == t else 0].append(1 if x["win"] else 0)
    num = den = var_ = 0.0; foll = 0
    for a, b in cells.values():
        foll += len(b)
        if a and b:
            w = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
            num += w * (mb - ma); den += w
            var_ += w * w * (mb * (1 - mb) / len(b) + ma * (1 - ma) / len(a))
    return 100 * num / (den or 1), 100 * math.sqrt(var_) / (den or 1), foll
def h2h(var):
    cells = defaultdict(lambda: [[], []])
    n = 0
    for x in rows:
        a, t = x["top"][var], x["top"]["today"]
        if a == t: continue
        n += 1
        if x["real"] == a: cells[(x["c"], x["k"])][0].append(x["win"])
        elif x["real"] == t: cells[(x["c"], x["k"])][1].append(x["win"])
    num = den = v = 0.0
    for a, b in cells.values():
        if a and b:
            w = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
            num += w * (ma - mb); den += w; v += w * w * (ma * (1 - ma) / len(a) + mb * (1 - mb) / len(b))
    return n, 100 * num / (den or 1), 100 * math.sqrt(v) / (den or 1)
print(f"states {len(rows)}")
print("variant        fair_pts  se  followers  differs_from_today  h2h_vs_today  se  real=top%")
for v in V:
    f, se, foll = fair(v); n, h, hs = h2h(v)
    hit = 100 * sum(x["real"] == x["top"][v] for x in rows) / len(rows)
    print(f"{v:14} {f:+6.2f} {se:5.2f} {foll:6} {n:6} {h:+6.2f} {hs:5.2f} {hit:5.1f}")
