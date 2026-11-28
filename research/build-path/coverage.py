"""Does today's real-build path (real_full) hold up on champions with little data? (Nico 2026-11-28.)
Splits champions into thirds by full-build coverage (share of the champion's games that 101's top-10 six-item builds
cover) and by play rate (AramHex games), and compares methods within each third, using each champion's own data only
(Nico: no borrowing from similar champions, every kit is unique). `switch(x)`: real_full when coverage >= x, else
another method, with x picked on half the games and scored on the other half.
    python3 research/build-path/coverage.py
"""
import json, math, os, random, runpy, io, contextlib, gzip, collections
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    h = runpy.run_path(os.path.join(HERE, "hybrid.py"))
champs, fill, core_of, sh, real_full, cond = h["champs"], h["fill"], h["core_of"], h["sh"], h["real_full"], h["cond"]
games, follow, cwr = h["games"], h["follow"], h["cwr"]

cov = {c: sum(gm for _, gm, _ in C["full"]) / C["g"] for c, C in champs.items() if C["cores"]}
bm = {}
with contextlib.redirect_stdout(io.StringIO()):
    b = runpy.run_path(os.path.join(HERE, "benchmark.py"))
for n in ("popular", "best_wr", "real_full", "chain", "shrunk"): bm[n] = b["METHODS"][n]
bm["cwr(0.05)"] = cwr(0.05)
paths = {n: {c: f(C) for c, C in champs.items() if C["cores"]} for n, f in bm.items()}
h["paths"].update(paths)

def diff(name, rows):  # name vs real_full, champion bootstrap
    byc = collections.defaultdict(list)
    for r in rows: byc[r[1]].append(r)
    cs = list(byc); random.seed(3); ds = []
    for _ in range(300):
        s = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(follow(name, s)[0] - follow("real_full", s)[0])
    mu = sum(ds) / len(ds); return round(100 * mu, 1), round(100 * math.sqrt(sum((d - mu) ** 2 for d in ds) / len(ds)), 1)

out = {}
for key, val in (("coverage", cov), ("games", {c: champs[c]["g"] for c in cov})):
    order = sorted(cov, key=lambda c: val[c]); n = len(order)
    for t, part in enumerate((order[: n // 3], order[n // 3: 2 * n // 3], order[2 * n // 3:])):
        rows = [r for r in games if r[1] in set(part)]
        lab = f"{key} third {t + 1} ({val[part[0]]:.3g}-{val[part[-1]]:.3g}, {len(part)} champs, {len(rows)} players)"
        out[lab] = {m: diff(m, rows) for m in bm if m != "real_full"}
        print(lab, out[lab])

# switch point by data: real_full when coverage >= x, else alt
for alt in ("cwr(0.05)", "chain", "best_wr"):
    for xs in ((0.05, 0.1, 0.15, 0.2, 0.3),):
        res = []
        for fold in (0, 1):
            pick = [r for r in games if r[0] % 2 == fold]; test = [r for r in games if r[0] % 2 != fold]
            def mk(x):
                nm = f"sw_{alt}_{x}"
                h["paths"][nm] = {c: (paths["real_full"][c] if cov[c] >= x else paths[alt][c]) for c in cov}
                return nm
            best = max(xs, key=lambda x: follow(mk(x), pick)[0])
            res.append((best, diff(mk(best), test)))
        out[f"switch to {alt}"] = res
        print("switch", alt, res)
json.dump(out, open(os.path.join(HERE, "coverage.json"), "w"), indent=1)
