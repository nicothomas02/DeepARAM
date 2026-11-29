# Anti-heal / Serpent's Fang application in the simulator: each champion with its most-played real build
# (no augments) fights five unkillable enemies for 15 s; every damage event on an enemy counts as an application.
import json, subprocess, sys, os, math, collections
from concurrent.futures import ThreadPoolExecutor
SIM = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..") + "/simulator"
sys.path.insert(0, SIM + "/tools")
import real_builds
champs = json.load(open(SIM + "/data/champions.json"))["champions"]
by_id, aug_by_id = real_builds.load()
COMPS = [
    "Lucian,Ambessa,Singed,Azir,Ezreal",
    "Darius,Malphite,Lux,Jinx,Sona",
    "Yasuo,Sett,Karthus,Caitlyn,Nami",
]
HP = 200000
FIGHT = 15
SEEDS = [101, 202, 303, 404]
S = f"team_size=5,until_death=0,enemy_damage_scale=0,fight_mean={FIGHT},fight_sd=0,fight_min={FIGHT},fight_max={FIGHT},random_respawn=0"
OUT = os.environ.get("AH_WORK", "/tmp/antiheal") + "/traces"; os.makedirs(OUT, exist_ok=True)

def build_for(c):
    rb = real_builds.real_build(c, by_id, aug_by_id)
    if rb and rb[0]: return rb[0]
    return None

def run(c):
    name = c["id"]; items = build_for(c)
    res = []
    for ci, comp in enumerate(COMPS):
        team = ",".join(f"{n}:hp={HP}" for n in comp.split(",") if n != name)
        if len(team.split(",")) < 5: team += f",Garen:hp={HP}"
        for s in SEEDS:
            f = f"{OUT}/{name}_{ci}_{s}.json"
            cmd = [SIM + "/mayhem_sim", "--champ", name, "--augs", "", "--team", team, "--set", S, "--trace", f, "--trials", "60", "--seed", str(s), "--threads", "1", "--json"]
            if items: cmd[3:3] = ["--items", ",".join(items)]
            p = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
            if not os.path.exists(f): res.append(("ERR", p.stderr[-300:])); continue
            res.append(f)
    return name, items, res

if __name__ == "__main__":
    only = sys.argv[1:] 
    todo = [c for c in champs if not only or c["id"] in only]
    out = {}
    with ThreadPoolExecutor(8) as ex:
        for name, items, res in ex.map(run, todo):
            out[name] = {"items": items, "traces": res}
            print(name, items, sum(1 for r in res if isinstance(r, str)), flush=True)
    json.dump(out, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/runs.json", "w"), indent=1)
