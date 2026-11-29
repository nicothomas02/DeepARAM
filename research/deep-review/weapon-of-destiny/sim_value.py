#!/usr/bin/env python3
"""Weapon of Destiny items by what their per-takedown stats do in the simulator, not by win rate (Nico 2026-11-28).

For every champion x Weapon pair real players make (AramHex destiny table, 500+ games): the champion's popular
build from the simulator (its usual items and augments), the Weapon item first, the first N items, and the same
build plus the Weapon's Destiny stats at T takedowns (data/estimates/weapon_of_destiny.json per_takedown x T).
The gain is the change in the champion's role outcome (role_scores.json score type):

  damage / kda   damage per fight            (fewer deaths count: alive longer deals more)
  frontline      damage taken + mitigated     (what it soaks for the team)
  support        healing + shielding
  bruiser        mean of the damage and frontline gains

Each item's value is its pairs' gains weighted by real games. Validated against the real Destiny-only edge
(destiny_vs_general.py: Weapon lift minus the item's general lift on the same champions).

Usage: python3 sim_value.py [T] [N]   (default 20 takedowns, 4 items; WoD holders' median is 35 at game end)
"""
import json, os, subprocess, sys, tempfile, shutil
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.environ.get("SIM", os.path.join(R, "simulator", "mayhem_sim"))
T = float(sys.argv[1]) if len(sys.argv) > 1 else 20
N = int(sys.argv[2]) if len(sys.argv) > 2 else 4
MIN_GAMES = 500
FX = {"ms_pct", "heal_shield_power"}

latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
des = json.load(open(os.path.join(R, f"data/aramhex/patches/{latest}/destiny.json")))
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
items = json.load(open(os.path.join(R, "simulator/data/items.json")))["items"]
key_of = {}
for k, v in items.items():
    if isinstance(v.get("id"), int):
        key_of.setdefault(v["id"], k)
role = json.load(open(os.path.join(R, "data/estimates/role_scores.json")))
SCORE = {int(c): (v if isinstance(v, str) else v.get("score")) for c, v in role.get("champions", {}).items()}
sys.path.insert(0, os.path.join(R, "data", "estimates"))
import role_scores as rs  # noqa: E402
SUBS = rs.subclasses()

# A game-data dir with one synthetic augment per Weapon: its Destiny stats at T takedowns.
tmp = tempfile.mkdtemp()
augs = json.load(open(os.path.join(R, "simulator/data/augments.json")))
for i, v in wod.items():
    st = {k: x * T for k, x in v["per_takedown"].items() if k not in FX}
    fx = {k: x * T for k, x in v["per_takedown"].items() if k in FX}
    augs["augments"][f"destiny_{i}"] = {"id": 900000 + int(i), "name": f"Destiny {i}", "rarity": "gold", "stats": st, "effects": fx}
json.dump(augs, open(os.path.join(tmp, "augments.json"), "w"))


def run(champ, its, ags):
    out = subprocess.run([SIM, "--champ", str(champ), "--allies", "", "--json", "--trials", "400", "--seed", "7",
                          "--game-data", tmp, "--any-augments", "--items", ",".join(its), "--augs", ",".join(ags)],
                         capture_output=True, text=True, timeout=300, cwd=os.path.join(R, "simulator"))
    return json.loads(out.stdout)["members"][0]["summary"]


def popular(champ):
    out = subprocess.run([SIM, "--champ", str(champ), "--allies", "", "--json", "--trials", "20"], capture_output=True, text=True, timeout=300, cwd=os.path.join(R, "simulator"))
    b = json.loads(out.stdout)["members"][0]["build"]
    return b["items"], b["augments"]


def outcome(s, kind):
    dmg = s["damage_per_fight"]
    soak = s["damage_taken"] + s["damage_mitigated"]
    sup = s["healing"] + s["shielding"]
    return {"damage": (dmg,), "kda": (dmg,), "frontline": (soak,), "support": (sup,), "bruiser": (dmg, soak)}[kind]


def pair(job):
    champ, item, games = job
    try:
        its, ags = popular(champ)
    except Exception as e:
        print("popular failed", champ, e, file=sys.stderr)
        return None
    k = key_of.get(item)
    if not k:
        print("no sim item", item, file=sys.stderr)
        return None
    build = [k] + [x for x in its if x != k]
    build = build[:N]
    kind = SCORE.get(champ) or rs.default_score(champ, SUBS)
    # SIM_ROLE=class: tanks by what they soak, juggernauts by damage and soak (role_scores keeps "damage" for them
    # because it tracked public results better; the simulator has no win to fold in).
    if os.environ.get("SIM_ROLE") == "class" and kind == "damage":
        main = (SUBS.get(champ) or ("",))[0]
        kind = "frontline" if main in ("Vanguard", "Warden") else "bruiser" if main == "Juggernaut" else kind
    try:
        a = outcome(run(champ, build, ags), kind)
        b = outcome(run(champ, build, ags + [f"destiny_{item}"]), kind)
    except Exception as e:
        print("run failed", champ, item, e, file=sys.stderr)
        return None
    gains = [(y / x - 1) if x > 0 else 0.0 for x, y in zip(a, b)]
    return champ, item, games, kind, sum(gains) / len(gains)


jobs = [(int(c), int(i), n) for c, d in des.items() for i, (n, _) in d["items"].items() if n >= MIN_GAMES and i in wod]
with ThreadPoolExecutor(4) as ex:
    res = [r for r in ex.map(pair, jobs) if r]
shutil.rmtree(tmp)
json.dump(res, open(os.path.join(os.path.dirname(__file__), f"sim_value_T{int(T)}_N{N}{os.environ.get('SIM_ROLE') and '_class' or ''}.json"), "w"))
acc = {}
for c, i, n, kind, g in res:
    a = acc.setdefault(i, [0, 0.0, 0])
    a[0] += n; a[1] += n * g; a[2] += 1
name = {v["id"]: v["name"] for v in items.values() if isinstance(v.get("id"), int)}
print(f"T={T:g} takedowns, first {N} items, {len(res)} of {len(jobs)} champion x Weapon pairs")
for i, (n, w, m) in sorted(acc.items(), key=lambda kv: -kv[1][1] / kv[1][0]):
    print(f"{name.get(i, i):28} {n:7d} games {m:3d} champs  role-outcome gain {100*w/n:+6.1f}%")
