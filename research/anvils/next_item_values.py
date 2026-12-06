"""The next item's value per fight, in the shared calibration's units, so an elixir or the Stat Bonus bought mid-build
can be weighed against getting that item a little later (Nico 2026-12-06: "also have to decide whether early elixir is
worth getting even if not finished with full build").

Each champion's site build (overlay feed: card items then full build, in buying order) with its most-picked modeled
augments is simulated at levels 9, 12 and 15 holding the finished items players usually hold then (2, 3 and 4, as in
sim-elixir-values.json), then again with the next item of that order added. The gap is turned into expected win-rate
points per fight by the shared calibration (simulator/tools/calibration.py predict()), with the champion's scale moved
to that level the same way as the elixir values, so the two are in the same units: what an elixir adds per fight while
it runs, and what the next item adds per fight once bought.

    python3 research/anvils/next_item_values.py OVERLAY_JSON OUT_JSON [--seeds 7,8] [--trials 300] [--pool 4]
    [--check sim-elixir-values.json]   also re-simulates Elixir of Iron for 10 champions, to compare units
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from multiprocessing import Pool

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from calibration import SUMMARY, predict  # noqa: E402
from real_builds import load, real_build  # noqa: E402

LEVELS = {9: (2, 2), 12: (3, 3), 15: (4, 4), 18: (6, 4)}  # level -> (finished items, augments held)
IRON = {"name": "Elixir of Iron", "headliner": "elixir", "rarity": "gold", "stats": {"hp": 300}, "effects": {"tenacity": 0.25}}
GD = None
ARGS = None


def run(job):
    champ, items, augs, level, extra = job
    out = []
    for seed in ARGS.seeds:
        cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--trials", str(ARGS.trials),
               "--seed", str(seed), "--threads", "1", "--json", "--set", f"level={level},enemy_level={level}",
               "--rules", os.path.join(GD, "mayhem_rules.json")]
        if augs: cmd += ["--augs", ",".join(augs)]
        if extra: cmd += ["--extra-augs", extra]
        o = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
        try:
            out.append(json.loads(o.stdout)["builds"][0]["summary"])
        except (ValueError, KeyError, IndexError):
            return job, None
    keys = [k for k, v in out[0].items() if isinstance(v, (int, float))]
    return job, {k: sum(s[k] for s in out) / len(out) for k in keys}


def init(gd, args):
    global GD, ARGS
    GD, ARGS = gd, args


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("overlay")
    ap.add_argument("out")
    ap.add_argument("--seeds", default="7,8")
    ap.add_argument("--trials", type=int, default=300)
    ap.add_argument("--pool", type=int, default=4)
    ap.add_argument("--only", default="")
    ap.add_argument("--check", help="sim-elixir-values.json: re-simulate Iron for 10 champions to compare units")
    a = ap.parse_args()
    a.seeds = [int(s) for s in a.seeds.split(",")]

    data = os.path.join(SIM, "data")
    h = json.load(open(os.path.join(data, "headliners.json")))
    gd = tempfile.mkdtemp()
    for f in os.listdir(data):
        if f != "headliners.json": os.symlink(os.path.join(data, f), os.path.join(gd, f))
    h["augments"]["elixir_2138"] = IRON
    json.dump(h, open(os.path.join(gd, "headliners.json"), "w"))

    by_id, aug_by_id = load()
    champs = {c["id"]: c for c in json.load(open(os.path.join(data, "champions.json")))["champions"]}
    only = set(a.only.split(",")) if a.only else None
    check = json.load(open(a.check))["champions"] if a.check else {}
    check_champs = sorted(check)[::max(1, len(check) // 10)][:10] if check else []
    jobs, plan = set(), {}
    for c in json.load(open(a.overlay))["champions"]:
        cid = c["id"]
        if cid not in champs or (only and cid not in only): continue
        items = [by_id.get(i["id"]) or by_id.get(i["id"] % 10000) or by_id.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        items = [i for i in items if i]
        rb = real_build(champs[cid], by_id, aug_by_id)
        augs = rb[1] if rb else []
        if len(items) < 4: continue
        plan[cid] = {"items": items, "augs": augs}
        for level, (n, na) in LEVELS.items():
            jobs.add((cid, tuple(items[:n]), tuple(augs[:na]), level, ""))
            if level < 18 and len(items) > n: jobs.add((cid, tuple(items[:n + 1]), tuple(augs[:na]), level, ""))
            if cid in check_champs: jobs.add((cid, tuple(items[:n]), tuple(augs[:na]), level, "elixir_2138"))
    jobs = sorted(jobs)
    print(len(plan), "champions,", len(jobs), "runs", flush=True)
    res = {}
    with Pool(a.pool, initializer=init, initargs=(gd, a)) as p:
        for i, (job, r) in enumerate(p.imap_unordered(run, jobs, chunksize=4)):
            res[job] = r
            if i % 200 == 0: print(i, flush=True)
    shutil.rmtree(gd)

    cal = json.load(open(os.path.join(SIM, "analysis", "calibration.json")))
    out = {"version": 1, "units": "calibrated win-rate points per fight (shared calibration)", "note": __doc__.split("\n\n")[0],
           "levels": {str(k): {"items": v[0], "augments": v[1]} for k, v in LEVELS.items() if k < 18},
           "seeds": a.seeds, "trials": a.trials, "champions": {}, "check": {}}
    for cid, p in plan.items():
        role = champs[cid].get("role")
        if role not in cal["roles"]: continue
        items, augs = p["items"], p["augs"]
        b18 = res.get((cid, tuple(items[:6]), tuple(augs[:4]), 18, ""))
        row = {}
        for level, (n, na) in LEVELS.items():
            base = res.get((cid, tuple(items[:n]), tuple(augs[:na]), level, ""))
            if not base or not b18: continue
            c2 = dict(cal)
            sc = cal["scales"].get(cid)
            if sc:
                c2["scales"] = dict(cal["scales"])
                c2["scales"][cid] = {m: (v * base.get(SUMMARY[m], 0) / b18[SUMMARY[m]] if b18.get(SUMMARY[m], 0) > 0 and base.get(SUMMARY[m], 0) > 0 else v)
                                     for m, v in sc.items()}
            nxt = res.get((cid, tuple(items[:n + 1]), tuple(augs[:na]), level, "")) if level < 18 and len(items) > n else None
            if nxt: row[str(level)] = {"item": items[n], "value": round(predict(cid, role, nxt, base, cal=c2), 3)}
            iron = res.get((cid, tuple(items[:n]), tuple(augs[:na]), level, "elixir_2138"))
            if iron and cid in check:
                out["check"].setdefault(cid, {})[str(level)] = {"iron_here": round(predict(cid, role, iron, base, cal=c2), 3),
                                                              "iron_snapshot": check[cid].get(str(level), {}).get("elixirs", {}).get("2138", {}).get("value")}
        if row: out["champions"][cid] = row
    json.dump(out, open(a.out, "w"), indent=0)
    print(len(out["champions"]), "champions written")


if __name__ == "__main__":
    main()
