"""Build first, but only among real six-item builds that hold every must-have (web/src/data/core-strictness.json, held
at game end by 50%+ of the champion's players), else the best real build as before (core_test.py nocore). Checks the
gap Nico's top champions showed (Luden's on Aurora/Ahri/Syndra, Ardent Censer on Yuumi) on the same fair test.
    python3 research/build-path/must_build.py
"""
import json, os, runpy, io, contextlib
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
with contextlib.redirect_stdout(io.StringIO()):
    t = runpy.run_path(os.path.join(HERE, "core_test.py"))
b, champs, sh, paths = t["b"], t["champs"], t["sh"], t["paths"]
cs = json.load(open(os.path.join(ROOT, "web/src/data/core-strictness.json")))["champions"]
ch = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"]
must = {int(v["key"]): {i % 10000 for i in cs[v["id"]]["must"]} for v in ch.values() if v["id"] in cs}
def with_must(c, C):
    m = must.get(c, set()); ok = [f for f in C["full"] if m <= f[0]]
    if not ok: return paths["nocore"][c]
    s = max(ok, key=lambda f: sh(f[1], f[2], C["p0"]))[0]
    return sorted(s, key=lambda i: -C["single"].get(i, (0, 0))[0])
paths["nocore_must"] = {c: with_must(c, champs[c]) for c in paths["nocore"]}
cov = list(paths["real_full"])
miss = lambda m: sum(not must.get(c, set()) <= set(paths[m][c]) for c in cov)
out = {"nocore_must vs today (pp, SE)": t["vs"]("nocore_must", t["rows"]), "nocore vs today": t["vs"]("nocore", t["rows"]),
       "paths missing a must-have": {m: miss(m) for m in ("real_full", "nocore", "nocore_must")},
       "nocore_must differs from nocore": sum(set(paths["nocore_must"][c]) != set(paths["nocore"][c]) for c in cov)}
for m in ("real_full", "nocore", "nocore_must"):
    odd = sum(champs[c]["single"].get(i, (0, 0))[0] / champs[c]["g"] < 0.05 for c in cov for i in paths[m][c])
    out[f"odd picks {m}"] = odd
print(json.dumps(out, indent=1)); json.dump(out, open(os.path.join(HERE, "must_build.json"), "w"), indent=1)
