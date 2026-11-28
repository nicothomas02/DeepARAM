"""Which locked items are essential and which can be swapped (Nico 2026-11-28: "does Zeri need Yun Tal even if crit
overcaps? priority list for crit champs; does Gwen need Riftmaker / Shadowflame? Xayah's Collector vs tanks?").
For each item of a champion's build-first path (research/build-path/core_order.py, legendaries only):
  sim   simulator DPS of the path vs the same path with that item replaced by the best item of the same role (crit, ap,
        onhit...) the champion's players buy (AramHex 16.23, 1%+ of games, no unique-group clash). loss = % worse.
        Same role only: across roles the simulator rates Blade of the Ruined King above nearly every crit item on
        Zeri and Xayah (lifesteal keeps them alive longer), which fails the sanity rule.
  real  101's six-item builds holding the rest of the path: the share that keeps the item, its win rate, and the
        items those builds use instead (10%+ of them).
Sim settings:
  base      default enemies, no augment
  overcap   + It's Critical (+50% crit, the sim turns crit above 100% into Adaptive Force as Mayhem does)
  tanks     enemies Malphite, Ornn, Sion, Leona, Braum
Simulator: ZERO weight for augment decisions (house rule); here it's kit math for items, marked estimated.
    python3 research/item-priority/priority.py [Champion ...]
"""
from concurrent.futures import ThreadPoolExecutor
import json, os, subprocess, sys, runpy, io, contextlib
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIM = os.path.join(ROOT, "simulator/mayhem_sim")
with contextlib.redirect_stdout(io.StringIO()):
    t = runpy.run_path(os.path.join(ROOT, "research/build-path/core_order.py"))
paths, champs = t["paths"]["B build_first"], t["champs"]
si = json.load(open(os.path.join(ROOT, "simulator/data/items.json")))
si = si if isinstance(si, list) else si.get("items", si)
if isinstance(si, dict): si = [dict(key=k, **v) for k, v in si.items()]
key = {it["id"]: it["key"] for it in si if it.get("slot") == "legendary"}
info = {it["key"]: it for it in si}
ch = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"]
cid = {v["name"]: (int(v["key"]), k) for k, v in ch.items()}
TANKS = "Malphite,Ornn,Sion,Leona,Braum"
SET = {"base": [], "overcap": ["--augs", "its_critical"], "tanks": ["--team", TANKS]}
def dmg(champ, items, extra):
    r = subprocess.run([SIM, "--champ", champ, "--items", ",".join(items), "--trials", "400", "--seed", "1", "--threads", "1", "--json", *extra], capture_output=True, text=True, cwd=os.path.dirname(SIM))
    try: return json.loads(r.stdout)["builds"][0]["summary"]["mean_dps"]
    except ValueError: return None  # an item the simulator can't run for this champion
def clash(a, b): return info[a].get("group") and info[a].get("group") == info[b].get("group")
def run(name):
    c, dk = cid[name]; C = champs[c]
    path = [key[i] for i in paths[c] if i in key]
    pool = [key[i] for i, (g, _) in C["single"].items() if i in key and g / C["g"] >= 0.01 and key[i] not in path]
    crit = sum("crit" in info[k].get("roles", []) for k in path) >= 2
    res = {"path": [info[k]["name"] for k in path]}
    for s, extra in SET.items():
        if s == "overcap" and not crit: continue
        full = dmg(dk, path, extra); rows = []
        for k in path:
            rest = [x for x in path if x != k]
            roles = set(info[k].get("roles", []))
            cand = [a for a in pool if not any(clash(a, x) for x in rest) and roles & set(info[a].get("roles", []))]
            with ThreadPoolExecutor(8) as ex: ds = list(ex.map(lambda a: dmg(dk, rest + [a], extra), cand))
            alts = [(d, a) for d, a in zip(ds, cand) if d is not None]
            d, a = max(alts) if alts else (0, None)
            # real builds: 101 six-item builds holding the rest of the path, what they use instead, games and win rate
            ids = {i for i in paths[c] if key.get(i) in rest}; kid = next(i for i in paths[c] if key.get(i) == k)
            real = {}
            for f, gm, wm in C["full"]:
                if ids <= f:
                    for j in f - ids:
                        r = real.setdefault(j, [0, 0]); r[0] += gm; r[1] += wm
            tot = sum(g for g, _ in real.values()) or 1
            keep = real.get(kid, [0, 0])
            subs = sorted(((j, g, w) for j, (g, w) in real.items() if j != kid and g >= 0.1 * tot), key=lambda x: -x[1])[:2]
            rows.append({"item": info[k]["name"], "loss_pct": round(100 * (full - d) / full, 1) if d else None, "best_swap": info[a]["name"] if a else None,
                         "real": {"keep_share": round(keep[0] / tot, 2), "keep_wr": round(keep[1] / keep[0], 3) if keep[0] else None,
                                  "subs": [(info[key[j]]["name"] if j in key else j, round(g / tot, 2), round(w / g, 3)) for j, g, w in subs]}})
        res[s] = sorted(rows, key=lambda r: -(r["loss_pct"] if r["loss_pct"] is not None else -999))
    return res
if __name__ == "__main__":
    names = sys.argv[1:] or ["Zeri", "Xayah", "Gwen"]
    out = {}
    for n in names:
        try: out[n] = run(n)
        except Exception as e: print(n, "skipped:", e, file=sys.stderr)
    print(json.dumps(out, indent=1))
    json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "priority.json"), "w"), indent=1)
