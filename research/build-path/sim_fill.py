"""Simulator kit math for the slots after the core (Nico 2026-11-28: test the untested option). For each champion,
after the same core as benchmark.py, each later slot takes the candidate (items the champion builds 1%+ that the
simulator models) with the best simulated value of core + chosen + candidate, using the all-champion simulator
(simulator/mayhem_sim, champion's own kit, default fight, 400 trials, fixed seed). Two values:
  sim_dmg  damage per fight (deaths cut it short, so survival counts)
  sim_all  damage per fight + healing + shielding (enchanters' value)
Scored like coverage.py: followers vs today's real_full path, overall and by coverage third, champion bootstrap.
    python3 research/build-path/sim_fill.py
"""
import json, math, os, random, runpy, io, contextlib, subprocess, collections
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SIM = os.path.join(ROOT, "simulator/mayhem_sim")
with contextlib.redirect_stdout(io.StringIO()):
    h = runpy.run_path(os.path.join(HERE, "hybrid.py"))
champs, core_of, real_full, L = h["champs"], h["core_of"], h["real_full"], h["g"]["L"]
from functools import lru_cache
KEY = {v["id"] % 10000: k for k, v in json.load(open(os.path.join(ROOT, "simulator/data/items.json")))["items"].items() if v.get("id")}

@lru_cache(maxsize=None)
def run(c, items):
    r = subprocess.run([SIM, "--champ", str(c), "--items", ",".join(KEY[i] for i in items), "--trials", "400", "--seed", "1",
                        "--threads", "1", "--json"], capture_output=True, text=True, cwd=os.path.join(ROOT, "simulator"))
    try: s = json.loads(r.stdout)["builds"][0]["summary"]
    except Exception: return None
    return s["damage_per_fight"], s["damage_per_fight"] + s.get("healing", 0) + s.get("shielding", 0)

def sim_path(c, C, which):
    core = core_of(C); path = list(core)
    n = L(C)
    while len(path) < n:
        cs = [i for i, (g, _) in C["single"].items() if i not in path and g / C["g"] >= 0.01 and i in KEY]
        known = [i for i in path if i in KEY]
        if not cs: break
        vals = {i: run(c, tuple(known + [i])) for i in cs}
        vals = {i: v[which] for i, v in vals.items() if v}
        if not vals: break
        path.append(max(vals, key=vals.get))
    return path

todo = [(c, C) for c, C in champs.items() if C["cores"]]
with ThreadPoolExecutor(4) as ex:
    dmg = dict(zip([c for c, _ in todo], ex.map(lambda t: sim_path(t[0], t[1], 0), todo)))
    alls = dict(zip([c for c, _ in todo], ex.map(lambda t: sim_path(t[0], t[1], 1), todo)))
h["paths"]["sim_dmg"] = dmg; h["paths"]["sim_all"] = alls
games, follow = h["games"], h["follow"]
cov = {c: sum(gm for _, gm, _ in C["full"]) / C["g"] for c, C in champs.items() if C["cores"]}
def diff(name, rows):
    byc = collections.defaultdict(list)
    for r in rows: byc[r[1]].append(r)
    cs = list(byc); random.seed(3); ds = []
    for _ in range(300):
        s = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(follow(name, s)[0] - follow("real_full", s)[0])
    mu = sum(ds) / len(ds); return round(100 * mu, 1), round(100 * math.sqrt(sum((d - mu) ** 2 for d in ds) / len(ds)), 1)
out = {}
order = sorted(cov, key=cov.get); n = len(order)
for lab, part in (("all", order), ("coverage third 1", order[: n // 3]), ("coverage third 2", order[n // 3: 2 * n // 3]), ("coverage third 3", order[2 * n // 3:])):
    rows = [r for r in games if r[1] in set(part)]
    out[lab] = {m: diff(m, rows) for m in ("sim_dmg", "sim_all")}
    out[lab]["followers"] = {m: follow(m, rows)[1] for m in ("sim_dmg", "sim_all", "real_full")}
    print(lab, out[lab])
real = sum(any(frozenset(dmg[c]) == s for s, _, _ in champs[c]["full"]) for c in dmg) / len(dmg)
out["sim_dmg_real_build_share"] = round(real, 2); print("sim_dmg path is a real build", round(real, 2))
json.dump(out, open(os.path.join(HERE, "sim_fill.json"), "w"), indent=1)
