"""Collector vs tank-heavy enemy teams, real games (archive): among players of champions whose build-first path holds
The Collector, win rate with vs without Collector, inside champion x item count strata, split by enemy tanks
(Data Dragon tag Tank as first tag) and by the enemy team's finished armor items bought (thirds). Correlated, not causal.
    python3 research/item-priority/collector_tanks.py
"""
import json, gzip, collections, os, runpy, io, contextlib, random, math
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
with contextlib.redirect_stdout(io.StringIO()):
    t = runpy.run_path(os.path.join(ROOT, "research/build-path/core_order.py"))
P = t["paths"]["B build_first"]; FIN = t["FIN"]
ch = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"]
tank = {int(v["key"]) for v in ch.values() if v["tags"][0] == "Tank"}
dd = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"]
ARMOR = {int(k) % 10000 for k, v in dd.items() if "Armor" in v["tags"] and int(k) % 10000 in FIN}
COL = 6676; who = {c for c, p in P.items() if COL in p}
rows = []
for line in gzip.open("/mnt/project-files/private/owner-games/timelines-compact.jsonl.gz", "rt"):
    gm = json.loads(line)
    for p in gm["players"]:
        if p["champ"] not in who: continue
        seq = []
        for e in p["items"]:
            i = e[2] % 10000
            if e[1] == "purchased" and i in FIN and i not in seq: seq.append(i)
        if len(seq) < 3: continue
        nt = sum(q["champ"] in tank for q in gm["players"] if q["team"] != p["team"])
        ar = sum(1 for q in gm["players"] if q["team"] != p["team"] for e in q["items"] if e[1] == "purchased" and e[2] % 10000 in ARMOR)
        rows.append(dict(c=p["champ"], n=min(len(seq), 6), t=min(nt, 2), ar=ar, has=COL in seq, win=p["win"]))
def eff(rs):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs: cells[(r["c"], r["n"])][r["has"]].append(r["win"])
    num = den = 0
    for no, yes in cells.values():
        if no and yes: w = len(no) * len(yes) / (len(no) + len(yes)); num += w * (sum(yes) / len(yes) - sum(no) / len(no)); den += w
    return num / den if den else 0.0
def boot(rs, reps=400):
    byc = collections.defaultdict(list)
    for r in rs: byc[r["c"]].append(r)
    cs = list(byc); random.seed(9); ds = [eff([r for c in (random.choice(cs) for _ in cs) for r in byc[c]]) for _ in range(reps)]
    mu = sum(ds) / len(ds); return round(100 * eff(rs), 1), round(100 * math.sqrt(sum((x - mu) ** 2 for x in ds) / len(ds)), 1), len(rs)
out = {f"Collector minus no Collector, {k} enemy tanks (pp, SE, players)": boot([r for r in rows if r["t"] == k]) for k in range(3)}
cut = sorted(r["ar"] for r in rows); lo, hi = cut[len(cut) // 3], cut[2 * len(cut) // 3]
out[f"enemy armor items <= {lo} (squishy third)"] = boot([r for r in rows if r["ar"] <= lo])
if hi - lo > 1: out[f"enemy armor items {lo + 1}-{hi - 1}"] = boot([r for r in rows if lo < r["ar"] < hi])
out[f"enemy armor items >= {hi} (armored third)"] = boot([r for r in rows if r["ar"] >= hi])
out["champions"] = len(who); print(json.dumps(out, indent=1))
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "collector_tanks.json"), "w"), indent=1)
