"""Report for stat_sim.py: stat order by role, special cases, per-champion item ranking, and a check against real
games (within each champion, does the simulator's item score order its Weapon of Destiny items like their real
Destiny-only edge?).

    python3 stat_sim_report.py stat_sim_T10_N4.json [stat_sim_T10_N4_tanks.json]
"""
import json, os, sys, statistics as st
from collections import defaultdict
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "estimates")); sys.path.insert(0, os.path.join(R, "simulator", "tools"))
from real_builds import spearman  # noqa: E402
import role_scores as rs  # noqa: E402
D = os.path.dirname(os.path.abspath(__file__))
pool = json.load(open(os.path.join(D, sys.argv[1])))["champions"]
tanks = json.load(open(os.path.join(D, sys.argv[2])))["champions"] if len(sys.argv) > 2 else {}
latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
P = os.path.join(R, "data/aramhex/patches", latest)
des, aug, gen = (json.load(open(os.path.join(P, n + ".json"))) for n in ("destiny", "augments", "items"))
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
ids = {int(v): k for k, v in json.load(open(os.path.join(R, "web/src/data/champion-ids.json"))).items()}
it = json.load(open(os.path.join(R, "simulator/data/items.json")))["items"]
name = {v["id"]: v["name"] for v in it.values() if isinstance(v.get("id"), int)}
SUBS = rs.subclasses()
NAMES = {"omnivamp": "Omnivamp", "lifesteal": "Life Steal", "as": "Attack Speed", "ms_pct": "Move Speed",
         "lethality": "Lethality", "magic_pen": "Magic Pen", "ap": "AP", "ad": "AD", "mana": "Mana",
         "magic_pen_pct": "Magic Pen %", "armor_pen": "Armor Pen", "heal_shield_power": "Heal/Shield Power",
         "hp": "Health", "armor": "Armor", "mr": "Magic Resist", "crit": "Crit", "crit_damage": "Crit Damage", "ah": "Haste"}
cname = lambda c: ids.get(int(c), c)
group = lambda c, k: "Enchanter" if "Enchanter" in (SUBS.get(int(c)) or ()) else (SUBS.get(int(c)) or ("?",))[0]

# 1. Stat order by group: mean rank of each stat within the champion (1 = best), and mean gain.
by = defaultdict(list)
for c, v in pool.items():
    by[group(c, v["kind"])].append(v["gains"]); by["All"].append(v["gains"])
print("Stat order (mean gain per 10 takedowns of that stat alone, % of the champion's role outcome)")
for g in ["All"] + sorted(k for k in by if k != "All"):
    rows = by[g]
    if len(rows) < 3: continue
    m = {s: st.mean(r[s] for r in rows) for s in rows[0]}
    print(f"\n{g} ({len(rows)}): " + ", ".join(f"{NAMES[s]} {100 * x:+.1f}" for s, x in sorted(m.items(), key=lambda kv: -kv[1])))

# 2. Special cases: a stat in a champion's top 3 that is outside its group's top 6.
print("\nSpecial cases (a stat in the champion's top 3 that its class doesn't rank in its top 6)")
gm = {g: sorted({s: st.mean(r[s] for r in rows) for s in rows[0]}.items(), key=lambda kv: -kv[1]) for g, rows in by.items()}
for c, v in sorted(pool.items(), key=lambda kv: cname(kv[0])):
    g = group(c, v["kind"]); top6 = {s for s, _ in gm[g][:6]} if len(by[g]) >= 3 else {s for s, _ in gm["All"][:6]}
    mine = sorted(v["gains"].items(), key=lambda kv: -kv[1])[:3]
    odd = [f"{NAMES[s]} {100 * x:+.1f}" for s, x in mine if s not in top6 and x > 0.01]
    if odd: print(f"  {cname(c)} ({g}): " + ", ".join(odd))

# 3. Tanks: what changes against five tanks.
if tanks:
    print("\nAgainst five tanks (mean gain, all champions): ")
    tm = {s: st.mean(v["gains"][s] for v in tanks.values()) for s in next(iter(tanks.values()))["gains"]}
    pm = dict(gm["All"])
    print("  " + ", ".join(f"{NAMES[s]} {100 * tm[s]:+.1f} (normal {100 * pm[s]:+.1f})" for s in sorted(tm, key=lambda s: -tm[s])))

# 4. Per champion item value and the real check.
score = lambda gains, i: st.mean(gains[s] for s in wod[str(i)]["per_takedown"]) if str(i) in wod else None
rhos, pairs = [], 0
for c, v in pool.items():
    b = aug.get(c, {}).get("3081"); g = gen.get(c)
    if not b or not b[0] or b[1] is None or not g: continue
    xs, ys = [], []
    for i, (n, k) in des.get(c, {"items": {}})["items"].items():
        gi = g["items"].get(i)
        if n < 100 or not gi or gi[0] < 200 or score(v["gains"], i) is None: continue
        xs.append(score(v["gains"], i)); ys.append(k / n - b[1] / b[0] - (gi[1] / gi[0] - g["all"][1] / g["all"][0]))
    if len(xs) >= 3:
        rhos.append(spearman(xs, ys)); pairs += len(xs)
print(f"\nReal check: within-champion rank correlation of the simulator's item score with the real Destiny-only edge: "
      f"{st.mean(rhos):+.3f} over {len(rhos)} champions ({pairs} items with 100+ games)" if rhos else "\nReal check: too few")
