"""Elixirs and the Stat Anvil, valued in the shared calibration's units (Nico 2026-12-05: "elixirs shouldn't be strictly
limited by class and should consider if tradeoff of losing stat anvil is worth it"; "anvils can still be taken with
elixirs, just would be effectively down 1 permanent stat gain for temporary power").

Each champion's site build (overlay feed: card items then full build, in buying order) with its most-picked modeled
augments is simulated at levels 9, 12, 15 and 18, holding the finished items and augments players usually hold then
(archive, tools/stage_check.py: 2 items at level 10, 3 at 12, 4 at 14, 6 at 18; augments at 1, 7, 11 and 15). On top of
it, one at a time:
  Elixir of Iron (2138)     300 Health, 25% Tenacity. Not modeled: the trail that speeds allies 15%.
  Elixir of Sorcery (2139)  50 AP; damaging a champion deals 25 true damage, once per 5 s per champion (tag_true).
                            Not modeled: 15% mana regen.
  Elixir of Wrath (2140)    30 AD, 12% physical vamp (physical_vamp: vamp on physical damage only).
  each Stat Anvil shard     the 34 in simulator/data/headliners.json.
Values from the item text (Data Dragon 16.23.1). All three last 3 minutes, longer than any fight, so they are on for
the whole fight. Each change is turned into expected win-rate points by the shared calibration
(simulator/tools/calibration.py predict()), with each result's champion scale moved to that level (the calibration's
scale times the base build's result at that level over its result at level 18), so a change counts as the same share
of what the champion does at that level.

Anvil: the expected pick from one shop anvil, best shard of three for the champion, averaged over all draws of three
within a tier and weighted by how often anvils roll each tier (archive, research/anvils/picks.json: silver 55%, gold
34%, prismatic 11%). Projected, from the simulator: it can't value move speed for kiting, and tenacity only through
the crowd control it models.

dmg_pct: damage per fight, % change. ehp_pct: damage soaked per fight (taken + mitigated), % change.

    python3 research/anvils/sim_elixir_values.py OVERLAY_JSON OUT_JSON [--seeds 7,8] [--trials 300] [--pool 3]
"""
import argparse
import itertools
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
from calibration import predict  # noqa: E402
from real_builds import load, real_build  # noqa: E402

ELIXIRS = {
    "2138": {"name": "Elixir of Iron", "headliner": "elixir", "rarity": "gold", "stats": {"hp": 300}, "effects": {"tenacity": 0.25}},
    "2139": {"name": "Elixir of Sorcery", "headliner": "elixir", "rarity": "gold", "stats": {"ap": 50},
             "effects": {"tag_true": 25, "tag_true_cd": 5}},
    "2140": {"name": "Elixir of Wrath", "headliner": "elixir", "rarity": "gold", "stats": {"ad": 30}, "effects": {"physical_vamp": 0.12}},
}
LEVELS = {9: (2, 2), 12: (3, 3), 15: (4, 4), 18: (6, 4)}  # level -> (finished items, augments held)
TIER_ODDS = {"s": 0.555, "g": 0.338, "p": 0.107}  # research/anvils/picks.json (elixir_vs_anvil.json tier_odds)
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


def pct(a, b, keys):
    x, y = sum(a.get(k, 0) for k in keys), sum(b.get(k, 0) for k in keys)
    return round(100 * (x / y - 1), 2) if y > 0 else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("overlay")
    ap.add_argument("out")
    ap.add_argument("--seeds", default="7,8")
    ap.add_argument("--trials", type=int, default=300)
    ap.add_argument("--pool", type=int, default=3)
    ap.add_argument("--only", default="", help="comma-separated champions (a quick test)")
    ap.add_argument("--cache", help="JSON-lines file of finished runs, read first and appended to (so a stopped run resumes)")
    a = ap.parse_args()
    a.seeds = [int(s) for s in a.seeds.split(",")]

    data = os.path.join(SIM, "data")
    h = json.load(open(os.path.join(data, "headliners.json")))
    shards = {k: v for k, v in h["augments"].items() if v.get("headliner") == "anvil"}
    gd = tempfile.mkdtemp()
    for f in os.listdir(data):
        if f != "headliners.json": os.symlink(os.path.join(data, f), os.path.join(gd, f))
    h["augments"].update({f"elixir_{k}": v for k, v in ELIXIRS.items()})
    json.dump(h, open(os.path.join(gd, "headliners.json"), "w"))

    by_id, aug_by_id = load()
    champs = {c["id"]: c for c in json.load(open(os.path.join(data, "champions.json")))["champions"]}
    only = set(a.only.split(",")) if a.only else None
    jobs, plan = [], {}
    for c in json.load(open(a.overlay))["champions"]:
        cid = c["id"]
        if cid not in champs or (only and cid not in only): continue
        items = [by_id.get(i["id"]) or by_id.get(i["id"] % 10000) or by_id.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        items = [i for i in items if i]
        rb = real_build(champs[cid], by_id, aug_by_id)
        augs = rb[1] if rb else []
        if len(items) < 4: continue
        plan[cid] = {}
        for level, (n, na) in LEVELS.items():
            build = (tuple(items[:n]), tuple(augs[:na]))
            plan[cid][level] = build
            for extra in [""] + [f"elixir_{k}" for k in ELIXIRS] + list(shards):
                jobs.append((cid, build[0], build[1], level, extra))
    print(len(plan), "champions,", len(jobs), "runs", flush=True)
    res = {}
    if a.cache and os.path.exists(a.cache):
        for line in open(a.cache):
            j, r = json.loads(line)
            res[(j[0], tuple(j[1]), tuple(j[2]), j[3], j[4])] = r
    todo = [j for j in jobs if j not in res]
    print(len(jobs) - len(todo), "runs cached", flush=True)
    cache = open(a.cache, "a") if a.cache else None
    with Pool(a.pool, initializer=init, initargs=(gd, a)) as p:
        for i, (job, r) in enumerate(p.imap_unordered(run, todo, chunksize=4)):
            res[job] = r
            if cache and r: cache.write(json.dumps([list(job), r]) + "\n"); cache.flush()
            if i % 2000 == 0: print(i, flush=True)
    shutil.rmtree(gd)

    cal = json.load(open(os.path.join(SIM, "analysis", "calibration.json")))
    out = {"version": 1, "patch": "16.23", "units": "calibrated win-rate points per fight (shared calibration)",
           "note": __doc__.split("\n\n")[0], "levels": {str(k): {"items": v[0], "augments": v[1]} for k, v in LEVELS.items()},
           "tier_odds": TIER_ODDS, "seeds": a.seeds, "trials": a.trials, "champions": {}}
    for cid, levels in plan.items():
        role = champs[cid].get("role")
        if role not in cal["roles"]: continue
        b18 = res.get((cid, *levels[18], 18, ""))
        row = {}
        for level, (items, augs) in levels.items():
            base = res.get((cid, items, augs, level, ""))
            if not base or not b18: continue
            c2 = dict(cal)
            sc = cal["scales"].get(cid)
            if sc:  # the champion's scale moved to this level
                from calibration import SUMMARY
                c2["scales"] = dict(cal["scales"])
                c2["scales"][cid] = {m: (v * base.get(SUMMARY[m], 0) / b18[SUMMARY[m]] if b18.get(SUMMARY[m], 0) > 0 and base.get(SUMMARY[m], 0) > 0 else v)
                                     for m, v in sc.items()}

            def val(extra):
                r = res.get((cid, items, augs, level, extra))
                if not r: return None
                return {"dmg_pct": pct(r, base, ["damage_per_fight"]), "ehp_pct": pct(r, base, ["damage_taken", "damage_mitigated"]),
                        "value": round(predict(cid, role, r, base, cal=c2), 3)}
            el = {k: val(f"elixir_{k}") for k in ELIXIRS}
            el = {k: v for k, v in el.items() if v}
            sv = {k: val(k) for k in shards}
            sv = {k: v for k, v in sv.items() if v}
            ev = {"value": 0.0, "dmg_pct": 0.0, "ehp_pct": 0.0}
            for tier, p in TIER_ODDS.items():
                vals = [v for k, v in sv.items() if k.split("_")[1] == tier]
                if len(vals) < 3: continue
                draws = list(itertools.combinations(vals, 3))
                for d in draws:
                    best = max(d, key=lambda x: x["value"])
                    for f in ev: ev[f] += p * best[f] / len(draws)
            row[str(level)] = {"best_elixir": int(max(el, key=lambda k: el[k]["value"])) if el else None, "elixirs": el,
                               "anvil_ev": {f: round(v, 3) for f, v in ev.items()},
                               "best_shard": max(sv, key=lambda k: sv[k]["value"]) if sv else None}
        out["champions"][cid] = row
    json.dump(out, open(a.out, "w"), indent=0)
    print(len(out["champions"]), "champions written")


if __name__ == "__main__":
    main()
