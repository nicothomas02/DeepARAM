"""Zhonya's in the simulator vs real item lifts, for one simulator binary (SIM_BIN, default simulator/mayhem_sim).
Same pairs as research/item-purpose/fit_purpose.py (each champion's 10 most held Legendary items, real build with
the item in the last slot vs empty). Prints, per role: the within-champion rank correlation of damage alone with
the real lift, and Zhonya's damage / time-alive rank and real-lift rank on each champion that holds it.

    SIM_BIN=simulator/.sweep_sim python3 research/deep-review/zhonya/sim_check.py [trials] [role]
"""
import json, os, sys, subprocess, statistics as st
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools")); sys.path.insert(0, os.path.join(R, "research", "item-purpose"))
import fit_purpose as fp  # noqa: E402
from real_builds import load, real_build, spearman  # noqa: E402
BIN = os.path.abspath(os.environ.get("SIM_BIN", os.path.join(SIM, "mayhem_sim")))
TRIALS = int(sys.argv[1]) if len(sys.argv) > 1 else 600
ROLE = sys.argv[2] if len(sys.argv) > 2 else "mage"


def sim(champ, items, augs):
    cmd = [BIN, "--champ", champ, "--items", ",".join(items), "--trials", str(TRIALS), "--seed", "7", "--threads", "1", "--json"]
    if augs: cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try: s = json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError): return None
    return {"damage": s["damage_per_fight"], "alive": s["time_alive"], "mitigated": s["damage_mitigated"]}


by_id, aug_by_id = load()
items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
real = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
jobs = []
for c in champs:
    if c["role"] != ROLE: continue
    rb = real_build(c, by_id, aug_by_id); rr = real.get(str(c["champion_id"]))
    if not rb or not rr: continue
    base_items, augs = rb; g0, w0 = rr["all"]; wr = w0 / g0
    cands = sorted(((g, by_id[int(i)], (w / g - wr) * g / (g + fp.PRIOR)) for i, (g, w) in rr["items"].items()
                    if by_id.get(int(i)) and items[by_id[int(i)]].get("slot") == "legendary" and g >= fp.MIN_GAMES), reverse=True)[:fp.PER_CHAMP]
    if len(cands) < 5: continue
    for g, k, lift in cands:
        rest = [i for i in base_items if i != k]
        base = [i for i in rest if items[i].get("slot") == "boots"][:1] + [i for i in rest if items[i].get("slot") != "boots"][:4]
        jobs.append((c["id"], k, lift, base, augs))


def run(j):
    cid, k, lift, base, augs = j
    b, f = sim(cid, base, augs), sim(cid, base + [k], augs)
    return None if not b or not f else (cid, k, lift, {m: f[m] - b[m] for m in b})


with ThreadPoolExecutor(os.cpu_count()) as ex:
    rows = [r for r in ex.map(run, jobs) if r]
byc = defaultdict(list)
for r in rows: byc[r[0]].append(r)
rhos = []
print(f"{BIN}  role {ROLE}  trials {TRIALS}")
for c, rs in sorted(byc.items()):
    if len(rs) < 5: continue
    rhos.append(spearman([r[3]["damage"] for r in rs], [r[2] for r in rs]))
    z = [r for r in rs if r[1] == "zhonyas"]
    if z:
        z = z[0]; n = len(rs)
        rk = lambda key: 1 + sum(1 for r in rs if key(r) > key(z))
        print(f"  {c:12s} Zhonya's: +{z[3]['alive']:.1f}s alive (rank {rk(lambda r: r[3]['alive'])}/{n}), "
              f"+{z[3]['damage']:.0f} dmg (rank {rk(lambda r: r[3]['damage'])}/{n}), +{z[3]['mitigated']:.0f} mitigated; "
              f"real lift {100 * z[2]:+.1f} (rank {rk(lambda r: r[2])}/{n})")
print(f"damage alone vs real lift, mean within-champion rho: {st.mean(rhos):.3f} over {len(rhos)} champions")
