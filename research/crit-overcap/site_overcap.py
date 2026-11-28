"""Website card paths (static, no augments known): should the crit item that lands past 100% once average augment crit
is counted give way to a non-crit item? Simulator mean DPS of the card path vs the path with that crit item swapped for
each non-crit option, with no crit augment, one +25% crit augment (Tank It Or Leave It: crit only, its other effect is
defensive) and +50% (It's Critical). Weighted by how many crit augments the champion's players hold (AramHex 16.23,
augment_crit.json; Poisson on picks per game). Anvil crit shards aren't in the data, so they're left out. Estimated.
    python3 research/crit-overcap/site_overcap.py   (card_paths.json: champion key -> card legendaries, from championPage)
"""
import json, math, os, subprocess
from concurrent.futures import ThreadPoolExecutor
H = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(H)); SIM = os.path.join(ROOT, "simulator")
d = json.load(open(os.path.join(SIM, "data/items.json"))); d = d.get("items", d); key = {v["id"]: k for k, v in d.items()}
E = json.load(open(f"{H}/augment_crit.json")); paths = json.load(open(f"{H}/card_paths.json")); ov = json.load(open(f"{H}/overlay_paths.json"))
dd = json.load(open(f"{ROOT}/web/public/assets/dd/16.23.1/data/en_US/item.json"))["data"]
cr = {int(k) % 10000: v["stats"].get("FlatCritChanceMod", 0) for k, v in dd.items()}; cr[3032] = 0.25  # Yun Tal: 0 in Data Dragon, passive stacks +25% (live client)
inm = {int(k) % 10000: v["name"] for k, v in dd.items()}
ch = json.load(open(f"{ROOT}/web/public/assets/dd/16.23.1/data/en_US/champion.json"))["data"]; nm = {v["key"]: (v["name"], k) for k, v in ch.values().__iter__().__class__ and ch.items()}
SCEN = [("", 0), ("tank_it_or_leave_it", 1), ("its_critical", 2)]
def dps(champ, ids, aug):
    ks = [key.get(i) for i in ids]
    if None in ks: return None
    a = ["--augs", aug] if aug else []
    r = subprocess.run(["./mayhem_sim", "--champ", champ, "--items", ",".join(ks), *a, "--trials", "300", "--seed", "1", "--threads", "2", "--json"],
                       capture_output=True, text=True, cwd=SIM)
    try: return json.loads(r.stdout)["builds"][0]["summary"]["mean_dps"]
    except Exception: return None
todo, jobs = [], {}
for k, p in paths.items():
    name, sk = nm.get(k, (k, k))
    if name not in E: continue
    e = E[name][1] / 100; run = e; over = None
    for i in p:
        if cr.get(i, 0) > 0:
            if run + cr[i] > 1.0001 and run < 1: over = i
            run += cr[i]
    if not over: continue
    cands = sorted({c for v in ov.values() if v["champ"] == name for c in v["cands"] if cr.get(c, 0) == 0 and c not in p})
    if not cands: continue
    crits = [i for i in p if cr.get(i, 0) > 0]  # every crit item competes (Nico 2026-11-28), not only the one past 100%
    for ci in crits:
        todo.append((name, sk, p, ci, cands, E[name][2] / 100, e))
        for aug, _ in SCEN:
            jobs[(sk, tuple(p), aug)] = None
            for c in cands: jobs[(sk, tuple(c if i == ci else i for i in p), aug)] = None
with ThreadPoolExecutor(8) as ex:
    for j, v in zip(jobs, ex.map(lambda j: dps(j[0], list(j[1]), j[2]), jobs)): jobs[j] = v
out = {}
for name, sk, p, over, cands, lam, e in todo:
    w = [math.exp(-lam), lam * math.exp(-lam)]; w.append(1 - sum(w))
    best = None
    for c in cands:
        q = tuple(c if i == over else i for i in p)
        g = []
        for aug, _ in SCEN:
            a, b = jobs[(sk, tuple(p), aug)], jobs[(sk, q, aug)]
            g.append(100 * (b / a - 1) if a and b else None)
        if None in g: continue
        ev = sum(wi * gi for wi, gi in zip(w, g))
        if best is None or ev > best[1]: best = (c, ev, g)
    if best and (name not in out or best[1] > out[name]["expected_gain"]):
        out[name] = {"item": inm[over], "avg_aug_crit": round(100 * e, 1), "no_crit_aug": round(100 * w[0]), "swap": inm[best[0]],
                     "gain_none_25_50": [round(x, 1) for x in best[2]], "expected_gain": round(best[1], 1)}
for name, v in out.items(): print(name, v)
json.dump(out, open(f"{H}/site_overcap.json", "w"), indent=1)
