"""Hybrid of chaining and win rate (Nico 2026-11-28: "find balance of chaining while showing best win rate items",
lolalytics' order as reference). Lolalytics shows a core, then Item 4/5/6 slots whose options are sorted by win rate,
with a Most Common / Highest Win build switch and extrapolated sets. Here, after the same core as benchmark.py:

  cwr(c)       item N's win rate GIVEN items 1..N-1 (six-item builds that hold them, shrunk toward the item's single
               win rate), among next items players build at least c of the time given 1..N-1.
  mix(b)       shrunk single win rate + b * log(conditional share): one score, no hard filter.

Parameters are picked on half the archive games (even game index) and scored on the other half, then swapped, so the
pick isn't fitted on the games it is judged on. Outcome = followers' win rate vs today's real_full path (pp).
    python3 research/build-path/hybrid.py
"""
import json, math, os, random, runpy, io, contextlib, gzip
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path(os.path.join(HERE, "benchmark.py"))
champs, fill, core_of, cond, sh, real_full = g["champs"], g["fill"], g["core_of"], g["cond"], g["sh"], g["real_full"]
B, FIN = g["B"], g["FIN"]

def cond_wr(C, S, i, m=300):
    gm = sum(x for s, x, _ in C["full"] if S | {i} <= s); wm = sum(w for s, _, w in C["full"] if S | {i} <= s)
    return (wm + m * sh(*C["single"][i], C["p0"])) / (gm + m)

def cwr(c):
    return lambda C: fill(C, core_of(C), lambda i, p: (cond(C, frozenset(p), i) >= c, cond_wr(C, frozenset(p), i)))
def mix(b):
    return lambda C: fill(C, core_of(C), lambda i, p: sh(*C["single"][i], C["p0"]) + b * math.log(cond(C, frozenset(p), i)))

CANDS = {f"cwr({c})": cwr(c) for c in (0.01, 0.02, 0.05, 0.1, 0.2)} | {f"mix({b})": mix(b) for b in (0.002, 0.005, 0.01, 0.02, 0.05)}
paths = {n: {c: f(C) for c, C in champs.items() if C["cores"]} for n, f in CANDS.items()}
paths["real_full"] = {c: real_full(C) for c, C in champs.items() if C["cores"]}

games = []
for k, line in enumerate(gzip.open(g["ARCH"], "rt")):
    for p in json.loads(line)["players"]:
        if p["champ"] not in champs: continue
        seq = []
        for e in p["items"]:
            i = B(e[2])
            if e[1] == "purchased" and i in FIN and i not in seq: seq.append(i)
        if len(seq) >= 4: games.append((k, p["champ"], set(seq), p["win"]))

def follow(name, rows):
    hi = lo = nh = nl = 0
    for _, c, items, win in rows:
        x = win - champs[c]["p0"]
        if len(set(paths[name].get(c, [])[3:]) & items) >= 2: hi += x; nh += 1
        else: lo += x; nl += 1
    return (hi / nh if nh else 0) - (lo / nl if nl else 0), nh

def vs(name, rows, reps=300):
    byc = {}
    for r in rows: byc.setdefault(r[1], []).append(r)
    cs = list(byc); random.seed(7); ds = []
    for _ in range(reps):
        s = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(follow(name, s)[0] - follow("real_full", s)[0])
    mu = sum(ds) / len(ds); return mu, math.sqrt(sum((d - mu) ** 2 for d in ds) / len(ds))

out = {"all": {}, "folds": []}
for n in CANDS:
    mu, sd = vs(n, games); d, nh = follow(n, games)
    out["all"][n] = dict(vs_real_full_pp=round(100 * mu, 1), se=round(100 * sd, 1), followers=nh)
    print(n, out["all"][n])
for fold in (0, 1):
    pick_rows = [r for r in games if r[0] % 2 == fold]; test_rows = [r for r in games if r[0] % 2 != fold]
    best = max(CANDS, key=lambda n: follow(n, pick_rows)[0] - follow("real_full", pick_rows)[0])
    mu, sd = vs(best, test_rows)
    out["folds"].append(dict(picked=best, held_out_vs_real_full_pp=round(100 * mu, 1), se=round(100 * sd, 1)))
    print("fold", fold, out["folds"][-1])
json.dump(out, open(os.path.join(HERE, "hybrid.json"), "w"), indent=1)
