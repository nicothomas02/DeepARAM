"""Keep the core item system or drop it? (Nico 2026-11-28.) Today the path = the best ordered 3-item core (AramHex)
then the best real six-item build that holds it (real_full). Without a core:
  nocore      the best real six-item build (101 top 10, shrunk win rate) with no core constraint; best per-slot
              single items when the champion has none
  nocore_pop  the most played real six-item build
Scored on the fair test (metric_audit.py "state"): players with 5+ legendaries, within champion x legendary count x
team level lead at the 4th legendary, whole-build agreement (half or more of their legendaries on the path) vs less.
Also: odd picks (path items fewer than 5% of the champion's players hold) and how often the two paths differ.
    python3 research/build-path/core_test.py
"""
import json, math, os, random, runpy, io, contextlib, gzip, collections
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    b = runpy.run_path(os.path.join(HERE, "benchmark.py"))
champs, sh, L, B, FIN = b["champs"], b["sh"], b["L"], b["B"], b["FIN"]
def nocore(C, pop=False):
    if not C["full"]:
        return b["fill"](C, [], lambda i, p: sh(*C["single"][i], C["p0"]))
    s = max(C["full"], key=(lambda f: f[1]) if pop else (lambda f: sh(f[1], f[2], C["p0"])))[0]
    return sorted(s, key=lambda i: -C["single"].get(i, (0, 0))[0])
paths = {"real_full": dict(b["paths"]["real_full"])}
paths["nocore"] = {c: nocore(C) for c, C in champs.items() if C["cores"]}
paths["nocore_pop"] = {c: nocore(C, True) for c, C in champs.items() if C["cores"]}

rows = []
for line in gzip.open(b["ARCH"], "rt"):
    gm = json.loads(line)
    lvl = {p["pid"]: {f[0]: f[1] for f in p["frames"]} for p in gm["players"]}
    def tl(team, m):
        v = [lvl[q["pid"]].get(m) for q in gm["players"] if q["team"] == team]; v = [x for x in v if x is not None]
        return sum(v) / len(v) if v else None
    for p in gm["players"]:
        if p["champ"] not in paths["real_full"]: continue
        seq, t4 = [], None
        for e in p["items"]:
            i = B(e[2])
            if e[1] == "purchased" and i in FIN and i not in seq:
                seq.append(i)
                if len(seq) == 4: t4 = e[0]
        if len(seq) < 5 or t4 is None: continue
        a, o = tl(p["team"], int(t4 // 60)), tl(300 - p["team"], int(t4 // 60))
        if a is None or o is None: continue
        d = a - o
        rows.append(dict(c=p["champ"], seq=seq, win=p["win"], st=0 if d < -0.5 else 2 if d > 0.5 else 1,
                         augs=[a["augment"] for a in p.get("augments") or []]))

def fair(m, rs):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs:
        agree = len(set(paths[m][r["c"]]) & set(r["seq"])) / len(r["seq"])
        cells[(r["c"], min(len(r["seq"]), 6), r["st"])][agree >= 0.5].append(r["win"])
    num = den = 0
    for a, f in cells.values():
        if a and f: w = len(a) * len(f) / (len(a) + len(f)); num += w * (sum(f) / len(f) - sum(a) / len(a)); den += w
    return num / den if den else 0.0
def vs(m, rs, reps=300):
    byc = collections.defaultdict(list)
    for r in rs: byc[r["c"]].append(r)
    cs = list(byc); random.seed(9); ds = []
    for _ in range(reps):
        s = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(fair(m, s) - fair("real_full", s))
    mu = sum(ds) / len(ds); return round(100 * mu, 1), round(100 * math.sqrt(sum((x - mu) ** 2 for x in ds) / len(ds)), 1)
cov = {c: sum(gm for _, gm, _ in champs[c]["full"]) / champs[c]["g"] for c in paths["real_full"]}
order = sorted(cov, key=cov.get); thin = set(order[: len(order) // 3])
out = {}
for m in ("nocore", "nocore_pop"):
    out[m] = {"all": vs(m, rows), "thin third": vs(m, [r for r in rows if r["c"] in thin])}
    out[m]["paths that differ from today's"] = sum(set(paths[m][c]) != set(paths["real_full"][c]) for c in cov)
for m in paths:
    odd = sum(champs[c]["single"].get(i, (0, 0))[0] / champs[c]["g"] < 0.05 for c in cov for i in paths[m][c])
    tot = sum(len(paths[m][c]) for c in cov)
    out.setdefault(m, {})["odd picks (under 5% hold)"] = f"{odd}/{tot}"
for m, v in out.items(): print(m, v)
json.dump(out, open(os.path.join(HERE, "core_test.json"), "w"), indent=1)
