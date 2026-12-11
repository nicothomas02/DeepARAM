#!/usr/bin/env python3
"""Behaviour checks that find simulator bugs without real games: things that must hold whatever the numbers are.

Real-game comparisons (tools/calibration.py, tools/accuracy.py) show WHERE the simulator is off but mix bugs with
missing mechanics and noise. These checks need no data, so every flag is either a bug or a rule we model on purpose:

  dead       an augment the simulator marks as modeled changes nothing at all on a champion that can take it:
             every number in the summary is identical with and without it (same seed, so the fights are the same
             fights). Dead on every champion means its effect keys are read nowhere; dead on some means a condition
             never comes true for them (a range, a damage type, an ability kind).
  backwards  an augment makes the champion worse on every count at once: less damage per fight AND no more time
             alive, healing, shielding, crowd control or move speed, beyond the noise of two seeds.
  stat       a free stat (bonus AD, AP, attack speed, ability haste, on-hit) lowers damage per fight beyond 2 standard
             errors over six seeds, or a higher level lowers it, for a champion's real build.
  repeat     the same run twice, or with 1 and 4 threads, gives a different answer.

Every run is the champion's most-played real build (tools/real_builds.py) with no augments of its own, so an
augment's effect is not hidden behind another one. Output: one JSON line per check, then a summary file grouped by
augment (how many champions flag it) so a cause shared by many champions shows first.

  python3 tools/property_sweep.py run OUT.jsonl [--checks dead,stat,repeat] [--champs A,B] [--trials 300] [--procs 1]
      [--set team_size=3] [--only-dead EARLIER.jsonl]   # recheck dead pairs in another scenario
  The default fight has one enemy at a time (scenario team_size 1), so an effect that needs a second enemy (Typhoon,
  Upgrade Ravenous Hydra, splash) reads as dead there: recheck dead pairs with --set team_size=3 --only-dead.
  First run (2026-12-11, 19,117 runs): research write-up in the project files (property-sweep-2026-12-11.md).
  python3 tools/property_sweep.py report OUT.jsonl [--out analysis/property-sweep.json]
"""
import argparse, concurrent.futures as cf, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SIMDIR = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from real_builds import load as load_ids, real_build  # noqa: E402

SIM = os.environ.get("SIM", os.path.join(SIMDIR, "mayhem_sim"))
KEYS = ["mean_dps", "damage_per_fight", "damage_taken", "damage_mitigated", "healing", "shielding", "heal_shield_out",
        "heal_shield_allies", "cc_seconds", "time_alive", "bonus_move_speed", "kills_per_minute", "ally_amp", "ally_gain"]
GOOD = ["time_alive", "healing", "shielding", "heal_shield_out", "heal_shield_allies", "cc_seconds", "bonus_move_speed",
        "damage_mitigated", "ally_amp", "ally_gain"]
SEEDS = [7, 19]
STATS = {"bonus_ad": 30, "bonus_ap": 60, "bonus_as": 0.3, "bonus_ah": 30, "bonus_onhit": 30}
LEVELS = [9, 13, 18]
BASE_SET = {}  # --set k=v,...: a scenario for every run (team_size=3: effects that need a second enemy)


def sim(champ, items, augs=(), seed=7, trials=300, sets=None, threads=1):
    a = [SIM, "--champ", champ, "--items", ",".join(items), "--trials", str(trials), "--seed", str(seed),
         "--threads", str(threads), "--json"]
    if augs: a += ["--augs", ",".join(augs)]
    sets = {**BASE_SET, **(sets or {})}
    if sets: a += ["--set", ",".join(f"{k}={v}" for k, v in sets.items())]
    r = subprocess.run(a, capture_output=True, text=True, cwd=SIMDIR)
    try:
        return json.loads(r.stdout)["builds"][0]["summary"]
    except Exception:
        return {"error": (r.stderr or r.stdout)[:300]}


def vec(s):
    return {k: s.get(k, 0) for k in KEYS}


def rel(a, b, k):
    x, y = a.get(k, 0) or 0, b.get(k, 0) or 0
    return (y - x) / max(abs(x), 1e-9) if x else (1.0 if y else 0.0)


def job_dead(champ, items, aug, trials, need=None):
    out = {"check": "aug", "champ": champ, "aug": aug}
    if need and need not in items:  # an upgrade augment is tested with its item in the last slot
        items = items[:-1] + [need]; out["added"] = need
    runs = []
    for seed in SEEDS:
        base, w = sim(champ, items, (), seed, trials), sim(champ, items, (aug,), seed, trials)
        if "error" in base or "error" in w:
            out["error"] = base.get("error") or w.get("error"); return out
        runs.append((vec(base), vec(w)))
    out["dead"] = all(b == w for b, w in runs)
    # backwards: damage per fight down on both seeds by > 3% and nothing good up by > 1% on either
    dmg = [rel(b, w, "damage_per_fight") for b, w in runs]
    good_up = max(rel(b, w, k) for b, w in runs for k in GOOD)
    out["d_dmg"] = round(sum(dmg) / len(dmg), 4)
    out["good_up"] = round(good_up, 4)
    out["backwards"] = all(d < -0.03 for d in dmg) and good_up < 0.01
    return out


def job_stat(champ, items, trials):
    """A free stat or a higher level must not lower damage per fight. A stat changes the random stream (more casts,
    more rolls), so seeds are not common here: six seeds, flagged only beyond 2 standard errors (a one-seed pass
    flagged 62 cases, 58 of them noise)."""
    rows = []
    seeds = list(range(21, 27))
    base = [sim(champ, items, (), s, trials) for s in seeds]
    if any("error" in b for b in base): return [{"check": "stat", "champ": champ, "error": base[0].get("error")}]
    def gap(sets):
        d = [rel(b, sim(champ, items, (), s, trials, sets), "damage_per_fight") for b, s in zip(base, seeds)]
        m = sum(d) / len(d); se = (sum((x - m) ** 2 for x in d) / (len(d) - 1)) ** 0.5 / len(d) ** 0.5
        return round(m, 4), round(se, 4)
    for k, v in STATS.items():
        m, se = gap({k: v})
        rows.append({"check": "stat", "champ": champ, "stat": k, "d_dmg": m, "se": se, "flag": m + 2 * se < 0})
    for lo, hi in zip(LEVELS, LEVELS[1:]):  # damage at the higher level relative to the lower one
        a = [sim(champ, items, (), s, trials, {"level": lo}).get("damage_per_fight", 0) for s in seeds[:2]]
        b = [sim(champ, items, (), s, trials, {"level": hi}).get("damage_per_fight", 0) for s in seeds[:2]]
        rows.append({"check": "level", "champ": champ, "stat": f"{lo}->{hi}", "d_dmg": round(sum(b) / max(sum(a), 1e-9) - 1, 4),
                     "flag": sum(b) < sum(a) * 0.99})
    return rows


def job_repeat(champ, items, trials):
    a, b = sim(champ, items, (), 7, trials), sim(champ, items, (), 7, trials)
    c = sim(champ, items, (), 7, trials, threads=4)
    return {"check": "repeat", "champ": champ, "same_twice": a == b, "same_threads": a == c, "flag": not (a == b and a == c)}


def run(args):
    lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=SIMDIR).stdout)
    pools = {c["id"]: c.get("augments", []) for c in lst["champions"]}
    modeled = {a["key"] for a in lst["augments"] if a.get("modeled")}
    need = {k: v["requires_item"] for k, v in json.load(open(os.path.join(SIMDIR, "data", "augments.json")))["augments"].items()
            if v.get("requires_item")}
    by_id, aug_by_id = load_ids()
    champs = json.load(open(os.path.join(SIMDIR, "data", "champions.json")))["champions"]
    want = set(args.champs.split(",")) if args.champs else None
    if args.set: BASE_SET.update(dict(kv.split("=") for kv in args.set.split(",")))
    only = None
    if args.only_dead:  # recheck only the pairs another run found dead
        only = {(r["champ"], r["aug"]) for r in map(json.loads, open(args.only_dead)) if r.get("dead")}
    checks = set(args.checks.split(","))
    done = set()
    if os.path.exists(args.out):
        for ln in open(args.out):
            r = json.loads(ln); done.add((r["check"], r["champ"], r.get("aug") or r.get("stat") or ""))
    jobs = []
    for c in champs:
        if want and c["id"] not in want: continue
        rb = real_build(c, by_id, aug_by_id)
        if not rb: continue
        items = rb[0]
        if "dead" in checks:
            for a in pools.get(c["id"], []):
                if a in modeled and ("aug", c["id"], a) not in done and (only is None or (c["id"], a) in only):
                    jobs.append(("dead", c["id"], items, a))
        if "stat" in checks and ("stat", c["id"], "bonus_ad") not in done: jobs.append(("stat", c["id"], items, None))
        if "repeat" in checks and ("repeat", c["id"], "") not in done: jobs.append(("repeat", c["id"], items, None))

    def go(j):
        kind, ch, items, a = j
        if kind == "dead": return [job_dead(ch, items, a, args.trials, need.get(a))]
        if kind == "stat": return job_stat(ch, items, args.trials)
        return [job_repeat(ch, items, args.trials)]

    print(f"{len(jobs)} jobs", file=sys.stderr)
    with open(args.out, "a") as f, cf.ThreadPoolExecutor(args.procs) as ex:
        for n, rows in enumerate(ex.map(go, jobs), 1):
            for r in rows: f.write(json.dumps(r) + "\n")
            f.flush()
            if n % 200 == 0: print(f"{n}/{len(jobs)}", file=sys.stderr)


def report(args):
    rows = [json.loads(l) for l in open(args.inp)]
    aug = {}
    for r in rows:
        if r["check"] != "aug" or "error" in r: continue
        a = aug.setdefault(r["aug"], {"champions": 0, "dead": [], "backwards": []})
        a["champions"] += 1
        if r["dead"]: a["dead"].append(r["champ"])
        if r["backwards"]: a["backwards"].append([r["champ"], r["d_dmg"]])
    dead_all = sorted(k for k, v in aug.items() if v["dead"] and len(v["dead"]) == v["champions"])
    dead_some = sorted(([k, len(v["dead"]), v["champions"], v["dead"][:12]] for k, v in aug.items()
                        if v["dead"] and len(v["dead"]) < v["champions"]), key=lambda x: -x[1] / x[2])
    back = sorted(([k, len(v["backwards"]), v["champions"], sorted(v["backwards"], key=lambda x: x[1])[:8]]
                   for k, v in aug.items() if v["backwards"]), key=lambda x: -x[1])
    stat = [r for r in rows if r["check"] in ("stat", "level") and r.get("flag")]
    rep = [r for r in rows if r["check"] == "repeat" and r.get("flag")]
    errs = [r for r in rows if "error" in r]
    out = {"about": __doc__.split("\n\n")[0], "augments_checked": len(aug),
           "dead_everywhere": dead_all, "dead_on_some": dead_some, "backwards": back,
           "stat_flags": stat, "repeat_flags": rep, "errors": len(errs)}
    s = json.dumps(out, indent=1)
    if args.out: open(args.out, "w").write(s + "\n")
    print(f"augments {len(aug)}; dead everywhere {len(dead_all)}; dead on some {len(dead_some)}; backwards {len(back)};"
          f" stat flags {len(stat)}; repeat flags {len(rep)}; errors {len(errs)}")
    for k in dead_all: print("  DEAD", k)
    for k, n, t, ex in dead_some[:25]: print(f"  dead {k} {n}/{t}: {', '.join(ex)}")
    for k, n, t, ex in back[:25]: print(f"  back {k} {n}/{t}: {ex}")
    for r in stat[:40]: print("  stat", r)
    for r in rep[:20]: print("  repeat", r)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sp = p.add_subparsers(dest="cmd", required=True)
    r = sp.add_parser("run"); r.add_argument("out"); r.add_argument("--checks", default="dead,stat,repeat")
    r.add_argument("--champs"); r.add_argument("--trials", type=int, default=300); r.add_argument("--procs", type=int, default=1)
    r.add_argument("--set", help="scenario for every run, e.g. team_size=3"); r.add_argument("--only-dead", help="earlier run's output: recheck its dead pairs")
    q = sp.add_parser("report"); q.add_argument("inp"); q.add_argument("--out")
    a = p.parse_args()
    run(a) if a.cmd == "run" else report(a)
