#!/usr/bin/env python3
"""Weapon of Destiny stats in the simulator, against different enemy teams (Nico 2026-12-01: "Use sim for weapon of
destiny (also consider how rankings may shift depending on enemy team like resistances)").

The same test as stat_sim.py (each champion's popular simulator build, first N items and its augments, plus T
takedowns of ONE Destiny stat at its full single-stat size, equal gold per stat), run against the usual enemy pool and
against the same pool shifted one way at a time:

  armor_up / armor_down   every enemy +40% / -25% of the pool's average armor (flat, so the team average moves by that)
  mr_up / mr_down         the same for magic resist
  hp_up                   every enemy +30% of the pool's average Health
  phys_up / phys_down     every enemy's physical share of damage +0.25 / -0.25 (more AD / more AP enemies)
  antiheal                every enemy carries a Grievous Wounds item (no other stats): your healing is cut in nearly
                          every fight instead of about four in ten
  base_s2, armor_up_s2    base and armor_up again on another seed, to measure noise
  tanky_pool, squishy_pool  the real pool with its tanks weighted x4 / x0.25 (SCENARIOS=tanky_pool,squishy_pool):
                          checks that the one-at-a-time shifts add up to what a real tanky or squishy draft does

Shifts are synthetic on purpose: each one moves a single enemy property, so its effect on each stat's value is the
property's and not the champions' kits that usually come with it. Enemy healing is not in the list because the
simulator's enemies don't heal (no assumption made for it).

Every run stores all nine simulator results the shared calibration reads (simulator/tools/calibration.py), so the
report can score stats on the champion's role outcome (stat_sim.py, Nico's pick) and on the calibration.

    python3 stat_sim_enemy.py [T] [N]      -> stat_sim_enemy_T10_N4.jsonl (one line per champion and scenario; resumes)
"""
import json, os, subprocess, sys, tempfile, shutil
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIMDIR = os.path.join(R, "simulator")
SIM = os.environ.get("SIM", os.path.join(SIMDIR, "mayhem_sim"))
T = float(sys.argv[1]) if len(sys.argv) > 1 else 10
N = int(sys.argv[2]) if len(sys.argv) > 2 else 4
TRIALS = int(os.environ.get("TRIALS", "400"))
MIN_GAMES = 500
FX = {"ms_pct", "heal_shield_power"}
RESULTS = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
           "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds",
           "ally_gain": "ally_gain"}
latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
des = json.load(open(os.path.join(R, f"data/aramhex/patches/{latest}/destiny.json")))
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
FULL = {}
for v in wod.values():
    for k, x in v["per_takedown"].items():
        FULL[k] = max(FULL.get(k, 0), x * len(v["per_takedown"]))

# The pool's average enemy at level 18 (what the fixed dummy defaults to): Health, armor, MR.
lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=SIMDIR).stdout)
dflt = {s["key"]: s["default"] for s in lst["settings"]}
AVG = {"hp": dflt["target_hp"], "armor": dflt["target_armor"], "mr": dflt["target_mr"]}
SCEN = {
    "base": {}, "armor_up": {"armor": 0.40 * AVG["armor"]}, "armor_down": {"armor": -0.25 * AVG["armor"]},
    "mr_up": {"mr": 0.40 * AVG["mr"]}, "mr_down": {"mr": -0.25 * AVG["mr"]}, "hp_up": {"hp": 0.30 * AVG["hp"]},
    "phys_up": {"phys": 0.25}, "phys_down": {"phys": -0.25}, "antiheal": {"antiheal": 1},
    "base_s2": {}, "armor_up_s2": {"armor": 0.40 * AVG["armor"]},
    # Realistic checks of the one-at-a-time model: real champions, reweighted (tanks x4 / x0.25), so armor, MR,
    # Health and damage type all move together as they do in a real draft.
    "tanky_pool": {"reweight": ("tank", 4.0)}, "squishy_pool": {"reweight": ("tank", 0.25)},
}
if os.environ.get("SCENARIOS"):
    SCEN = {k: v for k, v in SCEN.items() if k in os.environ["SCENARIOS"].split(",")}
SEED = {k: (11 if k.endswith("_s2") else 7) for k in SCEN}


def make_dir(name, shift):
    """A copy of simulator/data with the Destiny stat augments added and the enemy pool shifted."""
    d = os.path.join(tempfile.mkdtemp(prefix=f"wod_{name}_"), "data")
    shutil.copytree(os.path.join(SIMDIR, "data"), d, ignore=shutil.ignore_patterns("pbe", "removed"))
    augs = json.load(open(os.path.join(d, "augments.json")))
    for k, x in FULL.items():
        a = {"id": 910000 + len(augs["augments"]), "name": f"Destiny stat {k}", "rarity": "gold", "stats": {}, "effects": {}}
        (a["effects"] if k in FX else a["stats"])[k] = x * T
        augs["augments"][f"dstat_{k}"] = a
    st = {k: shift[k] for k in ("armor", "mr", "hp") if k in shift}
    if st:
        augs["augments"]["enemy_shift"] = {"id": 919999, "name": "Enemy shift", "rarity": "gold", "stats": st, "effects": {}}
    json.dump(augs, open(os.path.join(d, "augments.json"), "w"))
    if shift.get("antiheal"):
        items = json.load(open(os.path.join(d, "items.json")))
        items["items"]["enemy_grievous"] = {"id": 919998, "name": "Enemy anti-heal", "slot": "legendary", "cost": 0,
                                            "stats": {}, "effects": {"grievous": 1}}
        json.dump(items, open(os.path.join(d, "items.json"), "w"))
    pool = json.load(open(os.path.join(d, "cn_enemy_pool.json")))
    for e in pool["enemies"]:
        b = e.setdefault("build", {"items": [], "augments": []})
        if st: b["augments"] = list(b.get("augments", [])) + ["enemy_shift"]
        if shift.get("antiheal"): b["items"] = list(b.get("items", [])) + ["enemy_grievous"]
        if "phys" in shift: e["phys_share"] = min(1.0, max(0.0, e.get("phys_share", 0.5) + shift["phys"]))
        if "reweight" in shift and e.get("role") == shift["reweight"][0]: e["weight"] = e["weight"] * shift["reweight"][1]
    json.dump(pool, open(os.path.join(d, "cn_enemy_pool.json"), "w"))
    return d


def sim(args, d=None):
    cmd = [SIM, *args, "--allies", "", "--json", "--threads", "1"]
    if d: cmd += ["--rules", os.path.join(d, "mayhem_rules.json"), "--game-data", d]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=900, cwd=SIMDIR)
    return json.loads(out.stdout)["members"][0]


def res(s):
    return {m: float(s.get(k, 0.0)) for m, k in RESULTS.items()}


out = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"stat_sim_enemy_T{int(T)}_N{N}.jsonl")
done = set()
if os.path.exists(out):
    for line in open(out):
        r = json.loads(line); done.add((r["champ"], r["scenario"]))
dirs = {k: make_dir(k, v) for k, v in SCEN.items()}
champs = sorted({int(c) for c, d in des.items() if any(n >= MIN_GAMES for n, _ in d["items"].values())})
builds = {}


def build_of(champ):
    if champ not in builds:
        b = sim(["--champ", str(champ), "--trials", "20"])["build"]
        builds[champ] = (b["items"][:N], b["augments"])
    return builds[champ]


def job(cs):
    champ, name = cs
    try:
        its, ags = build_of(champ)
        base = ["--champ", str(champ), "--trials", str(TRIALS), "--seed", str(SEED[name]), "--any-augments", "--items", ",".join(its)]
        row = {"champ": champ, "scenario": name, "items": its, "augs": ags,
               "base": res(sim(base + ["--augs", ",".join(ags)], dirs[name])["summary"]), "stats": {}}
        for k in FULL:
            row["stats"][k] = res(sim(base + ["--augs", ",".join(ags + [f"dstat_{k}"])], dirs[name])["summary"])
        return row
    except Exception as e:  # noqa: BLE001
        print("failed", champ, name, e, file=sys.stderr, flush=True)
        return None


jobs = [(c, s) for c in champs for s in SCEN if (c, s) not in done]
print(f"{len(champs)} champions x {len(SCEN)} scenarios, {len(jobs)} to run; average enemy {AVG}", flush=True)
with open(out, "a") as f, ThreadPoolExecutor(int(os.environ.get("JOBS", os.cpu_count()))) as ex:
    for k, r in enumerate(ex.map(job, jobs)):
        if r:
            f.write(json.dumps(r) + "\n"); f.flush()
        if k % 50 == 0: print(f"{k}/{len(jobs)}", flush=True)
for d in dirs.values(): shutil.rmtree(os.path.dirname(d), ignore_errors=True)
print("done ->", out)
