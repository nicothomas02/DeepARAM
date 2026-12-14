"""Run each champion's most-played build (leaderboards.json) in the simulator and keep its summary, for shield_profile.py.

    python3 research/generalizations/shield_sim_run.py <simulator dir> <mayhem_sim binary> <out raw.json>
The binary must print the summary's shield_allies field (/mnt/project-files/research/generalizations/
sim-shield-allies-output.patch: output only, no change to any fight).
"""
import json, subprocess, sys, concurrent.futures as cf

SIM, BIN, OUT = sys.argv[1:4]
d = json.load(open(f"{SIM}/viewer/replay-data/leaderboards.json"))


def run(r):
    a = [BIN, "--champ", r["champion"], "--items", ",".join(r["items"]), "--json", "--trials", "300", "--threads", "1", "--seed", "7"]
    if r["augments"]:
        a += ["--augs", ",".join(r["augments"])]
    return r["champion"], json.loads(subprocess.run(a, capture_output=True, text=True, cwd=SIM).stdout)


with cf.ThreadPoolExecutor(8) as ex:
    out = dict(ex.map(run, d["champions"]))
json.dump(out, open(OUT, "w"))
print(len(out), "champions ->", OUT)
