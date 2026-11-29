#!/usr/bin/env python3
"""What each Weapon of Destiny stat does for each champion in the simulator, judged on the champion's role
(Nico 2026-11-29: "rather than an arbitrary rule, are there tests that closer match this?").

For every champion with a Weapon of Destiny item in 500+ AramHex games: its popular simulator build (first N items
and its augments), then the same build plus T takedowns of ONE Destiny stat at its full single-stat size (the
augment's gold per takedown spent on that stat alone, data/estimates/weapon_of_destiny.json). Equal gold per stat,
so stats compare fairly. Gain = change in the champion's role outcome, as sim_value.py:
  damage / kda: damage per fight; frontline: damage taken + mitigated; support: heals and shields produced
  (abilities and items, for anyone; not life steal);
  bruiser: mean of damage and frontline.
TEAM=tanks fights five tanks instead of the usual enemy pool (for % penetration).
An item's value for a champion = the average gain of its stats (the augment splits its gold equally).

Usage: [TEAM=tanks] python3 stat_sim.py [T] [N]   (default 10 takedowns, 4 items)
"""
import json, os, subprocess, sys, tempfile, shutil
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.environ.get("SIM", os.path.join(R, "simulator", "mayhem_sim"))
T = float(sys.argv[1]) if len(sys.argv) > 1 else 10
N = int(sys.argv[2]) if len(sys.argv) > 2 else 4
TEAM = os.environ.get("TEAM", "")
TANKS = "Ornn,Malphite,Sion,Rammus,Leona"
MIN_GAMES = 500
FX = {"ms_pct", "heal_shield_power"}
latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
des = json.load(open(os.path.join(R, f"data/aramhex/patches/{latest}/destiny.json")))
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
# Full single-stat size per takedown: an item's share x its number of stats.
FULL = {}
for v in wod.values():
    for k, x in v["per_takedown"].items():
        FULL[k] = max(FULL.get(k, 0), x * len(v["per_takedown"]))
role = json.load(open(os.path.join(R, "data/estimates/role_scores.json")))
SCORE = {int(c): (v if isinstance(v, str) else v.get("score")) for c, v in role.get("champions", {}).items()}
sys.path.insert(0, os.path.join(R, "data", "estimates"))
import role_scores as rs  # noqa: E402
SUBS = rs.subclasses()

tmp = tempfile.mkdtemp()
augs = json.load(open(os.path.join(R, "simulator/data/augments.json")))
for k, x in FULL.items():
    a = {"id": 910000 + len(augs["augments"]), "name": f"Destiny stat {k}", "rarity": "gold", "stats": {}, "effects": {}}
    (a["effects"] if k in FX else a["stats"])[k] = x * T
    augs["augments"][f"dstat_{k}"] = a
json.dump(augs, open(os.path.join(tmp, "augments.json"), "w"))


def sim(args):
    out = subprocess.run([SIM, *args, "--allies", "", "--json", "--threads", "1"], capture_output=True, text=True,
                         timeout=600, cwd=os.path.join(R, "simulator"))
    return json.loads(out.stdout)["members"][0]


def outcome(s, kind):
    # Support: heals and shields its abilities and items produce (heal_shield_out), not its own life steal.
    dmg, soak, sup = s["damage_per_fight"], s["damage_taken"] + s["damage_mitigated"], s["heal_shield_out"]
    return {"damage": (dmg,), "kda": (dmg,), "frontline": (soak,), "support": (sup,), "bruiser": (dmg, soak)}[kind]


def champ_job(champ):
    try:
        b = sim(["--champ", str(champ), "--trials", "20"])["build"]
    except Exception as e:
        print("popular failed", champ, e, file=sys.stderr); return None
    its, ags = b["items"][:N], b["augments"]
    kind = SCORE.get(champ) or rs.default_score(champ, SUBS)
    # Tanks by what they soak, juggernauts by damage and soak (Nico 2026-11-28: Mundo damage taken, Rammus
    # mitigated); role_scores keeps "damage" for them because it tracked public win rates better.
    if kind == "damage":
        main = (SUBS.get(champ) or ("",))[0]
        kind = "frontline" if main in ("Vanguard", "Warden") else "bruiser" if main == "Juggernaut" else kind
    base = ["--champ", str(champ), "--trials", "400", "--seed", "7", "--game-data", tmp, "--any-augments",
            "--items", ",".join(its)] + (["--team", TANKS] if TEAM == "tanks" else [])
    try:
        a = outcome(sim(base + ["--augs", ",".join(ags)])["summary"], kind)
        gains = {}
        for k in FULL:
            o = outcome(sim(base + ["--augs", ",".join(ags + [f"dstat_{k}"])])["summary"], kind)
            gains[k] = sum((y / x - 1) if x > 0 else 0.0 for x, y in zip(a, o)) / len(a)
    except Exception as e:
        print("run failed", champ, e, file=sys.stderr); return None
    return champ, kind, its, gains


champs = sorted({int(c) for c, d in des.items() if any(n >= MIN_GAMES for n, _ in d["items"].values())})
with ThreadPoolExecutor(os.cpu_count()) as ex:
    res = [r for r in ex.map(champ_job, champs) if r]
shutil.rmtree(tmp)
out = os.path.join(os.path.dirname(__file__), f"stat_sim_T{int(T)}_N{N}{'_tanks' if TEAM == 'tanks' else ''}.json")
json.dump({"T": T, "N": N, "team": TEAM or "pool", "full_per_takedown": FULL,
           "champions": {str(c): {"kind": k, "items": i, "gains": g} for c, k, i, g in res}}, open(out, "w"), indent=1)
print(f"{len(res)} of {len(champs)} champions -> {out}")
