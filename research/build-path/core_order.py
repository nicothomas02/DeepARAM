"""Three ways to use core items, side by side (Nico 2026-11-28: "test build paths with and without core items").
  A core_first   today: the best ordered 3-item core (AramHex) picks the build (real_full)
  B build_first  the best real six-item build first; its core = the most played AramHex ordered core inside it
  C no_core      the same build, no core at all: items ordered by how often players buy them inside a 3-item core
                 (AramHex core games / item games), i.e. by position, not by a core rule
B and C hold the same six items, so the whole-build test (core_test.py) can't tell them apart; they differ in the
first three buys. Two fair tests (champion x state strata, state = team level lead):
  build   whole-build agreement, as in core_test.py (A vs B/C)
  opening players whose first three legendaries hold 2+ of the path's first three vs fewer (state at the 3rd buy)
    python3 research/build-path/core_order.py
"""
import json, math, os, random, runpy, io, contextlib, gzip, collections
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    t = runpy.run_path(os.path.join(HERE, "core_test.py"))
b = t["b"]; champs, B, FIN = b["champs"], b["B"], b["FIN"]
A = t["paths"]["real_full"]; S = t["paths"]["nocore"]
def early(C):
    n = collections.Counter()
    for k, gi, _ in C["cores"]:
        for i in k: n[i] += gi
    return lambda i: n[i] / max(1, C["single"].get(i, (1, 0))[0])
Bp, Cp = {}, {}
for c, items in S.items():
    C = champs[c]; e = early(C); s = set(items)
    noc = sorted(items, key=lambda i: -e(i)); Cp[c] = noc
    inside = [(k, gi) for k, gi, _ in C["cores"] if set(k) <= s]
    if inside:
        k = max(inside, key=lambda x: x[1])[0]; Bp[c] = list(k) + [i for i in noc if i not in k]
    else: Bp[c] = noc
paths = {"A core_first": A, "B build_first": Bp, "C no_core": Cp}

rows = []
for line in gzip.open(b["ARCH"], "rt"):
    gm = json.loads(line)
    lvl = {p["pid"]: {f[0]: f[1] for f in p["frames"]} for p in gm["players"]}
    def tl(team, m):
        v = [lvl[q["pid"]].get(m) for q in gm["players"] if q["team"] == team]; v = [x for x in v if x is not None]
        return sum(v) / len(v) if v else None
    for p in gm["players"]:
        if p["champ"] not in A: continue
        seq, ts = [], []
        for e in p["items"]:
            i = B(e[2])
            if e[1] == "purchased" and i in FIN and i not in seq: seq.append(i); ts.append(e[0])
        if len(seq) < 3: continue
        def state(k):
            a, o = tl(p["team"], int(ts[k] // 60)), tl(300 - p["team"], int(ts[k] // 60))
            if a is None or o is None: return None
            d = a - o; return 0 if d < -0.5 else 2 if d > 0.5 else 1
        rows.append(dict(c=p["champ"], seq=seq, win=p["win"], s3=state(2), s4=state(3) if len(seq) > 3 else None))

def fair(m, rs, kind):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs:
        P = paths[m][r["c"]]
        if kind == "build":
            if len(r["seq"]) < 5 or r["s4"] is None: continue
            ok = len(set(P) & set(r["seq"])) / len(r["seq"]) >= 0.5; key = (r["c"], min(len(r["seq"]), 6), r["s4"])
        else:
            if r["s3"] is None: continue
            ok = len(set(P[:3]) & set(r["seq"][:3])) >= 2; key = (r["c"], r["s3"])
        cells[key][ok].append(r["win"])
    num = den = 0
    for a, f in cells.values():
        if a and f: w = len(a) * len(f) / (len(a) + len(f)); num += w * (sum(f) / len(f) - sum(a) / len(a)); den += w
    return num / den if den else 0.0
def vs(m, kind, reps=300):
    byc = collections.defaultdict(list)
    for r in rows: byc[r["c"]].append(r)
    cs = list(byc); random.seed(11); ds = []
    for _ in range(reps):
        s = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(fair(m, s, kind) - fair("A core_first", s, kind))
    mu = sum(ds) / len(ds); return round(100 * mu, 1), round(100 * math.sqrt(sum((x - mu) ** 2 for x in ds) / len(ds)), 1)
out = {}
for m in paths:
    out[m] = {"build vs A": vs(m, "build") if m != "A core_first" else (0, 0),
              "opening vs A": vs(m, "opening") if m != "A core_first" else (0, 0),
              "opening own (agree - not)": round(100 * fair(m, rows, "opening"), 1),
              "first three differ from A": sum(set(paths[m][c][:3]) != set(A[c][:3]) for c in A),
              "odd picks": t["out"][{"A core_first": "real_full", "B build_first": "nocore", "C no_core": "nocore"}[m]]["odd picks (under 5% hold)"]}
    print(m, out[m])
json.dump(out, open(os.path.join(HERE, "core_order.json"), "w"), indent=1)
