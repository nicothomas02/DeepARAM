"""Fair test of two dumps of the live card paths (champion id -> path item ids), e.g. main vs a branch:
    python3 research/build-path/card_fair.py old.json new.json
Same test as core_test.py (whole-build agreement inside champion x legendary count x level lead at the 4th
legendary, champion bootstrap), plus odd picks (path items under 5% of the champion's players) and must-haves dropped. "augment-aware" scores each
player against the path plus the items their own augments pull in (augment-item-shift.json, z >= 3), the way the
card's augment swaps and the in-game engine add them: the fair test for an augment-free base path.
"""
import json, os, sys, runpy, io, contextlib
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
with contextlib.redirect_stdout(io.StringIO()):
    t = runpy.run_path(os.path.join(HERE, "core_test.py"))
FIN, champs = t["FIN"], t["champs"]
TR = {3040: 3003, 3042: 3004, 3121: 3119, 2530: 2526, 3160: 3154}
f = lambda i: TR.get(i % 10000, i % 10000)
load = lambda p: {int(c): [f(i) for i in v if f(i) in FIN or i % 10000 in FIN] for c, v in json.load(open(p)).items()}
old, new = load(sys.argv[1]), load(sys.argv[2])
cs = json.load(open(os.path.join(ROOT, "web/src/data/core-strictness.json")))["champions"]
ch = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"]
must = {int(v["key"]): {f(i) for i in cs[v["id"]]["must"]} for v in ch.values() if v["id"] in cs}
common = [c for c in old if c in new and c in t["paths"]["real_full"]]
t["paths"]["real_full"] = {c: old[c] for c in common}; t["paths"]["new"] = {c: new[c] for c in common}
rows = [r for r in t["rows"] if r["c"] in common]
def odd(P): return sum(champs[c]["single"].get(i, (0, 0))[0] / champs[c]["g"] < 0.05 for c in common for i in P[c])
shift = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
pulls = {int(a): {f(int(i)) for i, v in r.items() if v[4] >= 3 and v[0] > 0} for a, r in shift.items()}
def aware(r):
    extra = set().union(*[pulls.get(a, set()) for a in r["augs"]]) if r["augs"] else set()
    return {**r, "seq": r["seq"], "extra": extra}
base_fair, base_vs = t["fair"], t["vs"]
P = t["paths"]
def fair_aware(m, rs):
    import collections
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs:
        path = set(P[m][r["c"]]) | r["extra"]
        agree = len(path & set(r["seq"])) / len(r["seq"])
        cells[(r["c"], min(len(r["seq"]), 6), r["st"])][agree >= 0.5].append(r["win"])
    num = den = 0
    for a, b_ in cells.values():
        if a and b_: w = len(a) * len(b_) / (len(a) + len(b_)); num += w * (sum(b_) / len(b_) - sum(a) / len(a)); den += w
    return num / den if den else 0.0
arows = [aware(r) for r in rows]
t["vs"].__globals__["fair"] = fair_aware
aw = t["vs"]("new", arows)
t["vs"].__globals__["fair"] = base_fair
out = {"new vs old, fair (pp, SE)": t["vs"]("new", rows), "new vs old, augment-aware (pp, SE)": aw, "paths that differ": sum(set(old[c]) != set(new[c]) for c in common),
       "first three differ": sum(old[c][:3] != new[c][:3] for c in common),
       "odd picks old/new": [odd(old), odd(new)],
       "paths missing a must-have old/new": [sum(not must.get(c, set()) <= set(P[c]) for c in common) for P in (old, new)],
       "champions": len(common)}
print(json.dumps(out, indent=1))
