"""Stat Bonus shards in the simulator (Nico 2026-12-05: "help in recommending which stat to select ... Anvils behave
similar to augment selection rounds except no rerolls"). Each of the 34 shards in simulator/data/headliners.json is
added on top of the champion's card build (--extra-augs) at two points: mid game (level 13, first three card items)
and late game (level 18, full card build). Scored by the champion role's fitted weights (upgrade_timing.py
UT_SCORE=role) against the same build without the shard; five-enemy fights, 4 seeds x 300. Labeled projected: the
simulator can't value move speed for kiting, and tenacity only through the crowd control it models.

    python3 research/anvils/shard_sim.py FEEDS out.json
"""
import json, os, subprocess, sys
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "breakpoints"))
import upgrade_timing as ut  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "death-shopping"))
from elixir_sim import score  # noqa: E402

DATA = os.path.join(os.path.dirname(ut.SIM), "data")
SHARDS = [k for k, v in json.load(open(os.path.join(DATA, "headliners.json")))["augments"].items() if v.get("headliner") == "anvil"]
STAGES = {"mid": (13, 3), "late": (18, None)}


def run(job):
    champ, items, stage, shard = job
    lvl, _ = STAGES[stage]
    out = []
    for seed in ut.SEEDS:
        cmd = [ut.SIM, "--champ", champ, "--items", ",".join(items), "--trials", str(ut.TRIALS), "--seed", str(seed), "--json",
               "--set", f"level={lvl},enemy_level={lvl},team_size=5"]
        if shard: cmd += ["--extra-augs", shard]
        o = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ut.SIM))
        try: out.append(json.loads(o.stdout)["builds"][0]["summary"])
        except Exception: return None
    return out


def main():
    feeds, out = sys.argv[1:3]
    jobs = []
    for c in json.load(open(os.path.join(feeds, "overlay.json")))["champions"]:
        items = [ut.KEY.get(i["id"]) or ut.KEY.get(i["id"] % 10000) or ut.KEY.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        if None in items: continue
        for stage, (_, n) in STAGES.items():
            for s in [None] + SHARDS: jobs.append((c["id"], tuple(items[:n] if n else items), stage, s))
    with Pool(int(os.environ.get("POOL", "8"))) as p: res = dict(zip(jobs, p.map(run, jobs, chunksize=8)))
    table = {}
    for (champ, items, stage, s), r in res.items():
        b = res.get((champ, items, stage, None))
        if s is None or not r or not b: continue
        table.setdefault(champ, {"role": ut.CROLE.get(champ.lower())}).setdefault(stage, {})[s] = score(champ, r, b)
    json.dump({"note": __doc__.split("\n\n")[0], "shards": SHARDS, "champions": table}, open(out, "w"), indent=0)
    print(len(table), "champions")


if __name__ == "__main__":
    main()
