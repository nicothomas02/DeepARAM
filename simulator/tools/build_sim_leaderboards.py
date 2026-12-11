#!/usr/bin/env python3
"""Write viewer/replay-data/leaderboards.json: the Simulator's leaderboards (damage, damage taken, damage
mitigated, healing, shielding, heals and shields for allies, crowd control), one row per champion, each with two
builds: its PEAK (the Simulator's best build for that stat) and its MOST COMMON (the build its players use most).

Peak (Nico 2026-12-06: "Can most simulated damage (and other ones like taken, healing, etc) use simulator for optimal
combination rather than most common? Could keep most common as tab and maybe show difference"). For each stat the
Simulator can search by (`mayhem_sim --metric`), each champion's build is searched with the Simulator's own build
search (items, then augments from the champion's live Mayhem augment pool, data/augment_pools.json); damage reuses
the smart search `make replay` already runs (viewer/replay-data/best-builds.json). The search here is the quick one
with a lighter screen (SEARCH_RULES) so 173 champions x 5 stats fits a refresh; every candidate is then re-run on the
same fights as the most common build, and a champion's peak for a stat is the best of: the build searched for that
stat, the builds searched for its other stats, the best damage build and its most common build. So the peak is never
below the most common build. Heals and shields for allies has no search of its own, so it has no peak.
Best case (Nico 2026-12-10): the same pick over a wider set, so a stat's best also tries every searched item set with
every searched augment set (a search for one stat often finds the better items and another the better augments) and
the best-in-slot builds the augment research found (data/bis_builds.json). Kept as `best` beside `peak`.
Searched builds are kept in the output (`searched`) and re-used next time, so a refresh only searches champions or
stats that have none (or whose build left the pool); --research searches everything again.

Most common. Each champion fights with the build its players use most (its most-played full build and its four
most-picked augments, tools/real_builds.py). A search finds builds that lean on whatever the model gets wrong (on
patch 16.23 its best builds ranked champions 0.45 against their real damage share, the real builds 0.66), so the
checks against real games below stay on the most common builds.

Fairness. Both builds fight the default Mayhem teamfight: enemy teams drawn by Mayhem pick rate, fights of the usual
length that end when you fall, enemies at their usual range and build, so damage over several targets, range and
being fought back all count, with the same trials and seed. A training dummy (tools/build_dummy_dps.py) leaves those
out and ranked the real builds 0.59.

Each most-common leaderboard is checked against real games where a real number exists (damage: the champion's real
damage share; damage taken and mitigated: the real share of damage taken), with 95% intervals from resampling the
champions, and the file keeps how far each role sits above or below its real place, so the page can say what is left.

    python3 tools/build_sim_leaderboards.py [--trials 300] [--out viewer/replay-data/leaderboards.json]
        [--research] [--cache build-peak/search.json --budget SECONDS]
--cache keeps searched builds as they finish and --budget stops starting searches after that many seconds (exit code
3 while some are left), so a long search can run in chunks; run again with the same --cache to go on.
"""
import argparse
import concurrent.futures as cf
import csv
import json
import os
import random
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIM = HERE.parent
sys.path.insert(0, str(HERE))
from real_builds import R, load as load_ids, rank, real_build, spearman  # noqa: E402

# Summary fields shown, by the name the leaderboard uses.
METRICS = {
    "dps": "mean_dps",
    "damage_taken": "damage_taken",
    "damage_mitigated": "damage_mitigated",
    "healing": "healing",
    "shielding": "shielding",
    "ally_heal_shield": "heal_shield_allies",  # only what goes to teammates (heal_shield_out also counts self-healing)
    "cc_seconds": "cc_hard_seconds",
    "time_alive": "time_alive",
}
BOOT = 2000
# Stats the build search ranks by (mayhem_sim --metric); damage comes from best-builds.json (make replay's smart search).
SEARCH = {"damage_taken": "taken", "damage_mitigated": "mitigated", "healing": "healing", "shielding": "shielding",
          "cc_seconds": "cc"}
# Stats with a peak: the ones searched. Heals and shields for allies has no search of its own (the best of the other
# stats' builds put tanks with Ravenous Bind on top), so it keeps only the most common build.
PEAK_STATS = ["dps"] + list(SEARCH)
# The quick search with a lighter screen (data/mayhem_rules.json optimizer): fewer item sets and fights per screen
# (every build screened on the same fights, so a short screen still compares them fairly). Most of the time goes on
# trying each of the pool's ~130 augments in each of four slots. At 12 fights a screen it matched the default
# settings on Garen (taken) and Soraka (healing) at a fifth of the time; 6 halves that again, which 173 champions x 5
# stats need on a shared machine. The finalists are compared on 300 fights.
SEARCH_RULES = {"candidate_items": 8, "screen_trials": 6, "finalists": 4, "final_trials": 300}
# Best-in-slot builds from the augment research (research/augment-interactions/bis.py: four augments and the items for
# them, searched over augment pairs and their synergies; about 45 minutes a champion, so only some champions have one):
# {champion: [{"items", "augments"}]}, tried in each champion's best case.
BIS_FILE = SIM / "data" / "bis_builds.json"


def simulate(champ, items, augs, trials, seed):
    """Every leaderboard stat of one build in the default teamfight (the same fights for every build)."""
    args = [str(SIM / "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--json", "--trials", str(trials),
            "--threads", "1", "--seed", str(seed)]
    if augs:
        args += ["--augs", ",".join(augs)]
    out = subprocess.run(args, capture_output=True, text=True, check=True, cwd=SIM)
    s = json.loads(out.stdout)["builds"][0]["summary"]
    return {k: round(float(s.get(v) or 0), 2) for k, v in METRICS.items()}


def run(c, by_id, aug_by_id, trials, seed):
    b = real_build(c, by_id, aug_by_id)
    if not b:
        return None
    items, augs = b
    row = {"champion": c["id"], "role": c.get("role"), "items": items, "augments": augs}
    row.update(simulate(c["id"], items, augs, trials, seed))
    return row


def search_rules(tmp):
    """A rules file next to links to every data file (the simulator reads its data beside the rules file), with the
    lighter search settings."""
    data = SIM / "data"
    for f in data.iterdir():
        if f.name != "mayhem_rules.json":
            (Path(tmp) / f.name).symlink_to(f)
    rules = json.loads((data / "mayhem_rules.json").read_text())
    rules["optimizer"].update(SEARCH_RULES)
    (Path(tmp) / "mayhem_rules.json").write_text(json.dumps(rules))
    return str(Path(tmp) / "mayhem_rules.json")


def search(rules, champ, metric, seed):
    """The Simulator's build search for one champion and stat, within its Mayhem augment pool: its best build."""
    args = [str(SIM / "mayhem_sim"), "--rules", rules, "--champ", champ, "--metric", metric, "--json", "--threads", "1",
            "--seed", str(seed)]
    out = subprocess.run(args, capture_output=True, text=True, check=True, cwd=SIM)
    b = json.loads(out.stdout)["builds"][0]["build"]
    return {"items": b["items"], "augments": b.get("augments", [])}


def legal(build, items, pool):
    """Every item still exists and every augment is in the champion's live pool."""
    return bool(build and build.get("items")) and all(i in items for i in build["items"]) and \
        all(a in pool for a in build.get("augments", []))


def find_peaks(champs, pools, items, prev, cache, research, budget, seed, jobs_n):
    """Searched builds per champion and stat: kept from the last run (or the cache) where still legal, the rest searched
    now. Returns (searched, left): left counts the searches the budget didn't reach."""
    have = {}
    for src in (prev, cache["path"] and cache["data"]):
        for ch, by in (src or {}).items():
            for k, b in by.items():
                if k in SEARCH and legal(b, items, pools.get(ch, ())) and not (research and src is prev):
                    have.setdefault(ch, {})[k] = {"items": b["items"], "augments": b.get("augments", [])}
    jobs = [(c["id"], k) for c in champs for k in SEARCH if k not in have.get(c["id"], {})]
    if not jobs:
        return have, 0
    print(f"searching {len(jobs)} champion stats", flush=True)
    start, done = time.time(), 0
    with tempfile.TemporaryDirectory() as tmp:
        rules = search_rules(tmp)
        with cf.ThreadPoolExecutor(jobs_n) as ex:
            pending, it = set(), iter(jobs)
            def submit():
                for j in it:
                    if budget and time.time() - start > budget:
                        return
                    pending.add(ex.submit(lambda j=j: (j, search(rules, j[0], SEARCH[j[1]], seed))))
                    if len(pending) >= jobs_n:
                        return
            submit()
            while pending:
                fin, _ = cf.wait(pending, return_when=cf.FIRST_COMPLETED)
                for f in fin:
                    pending.discard(f)
                    (ch, k), b = f.result()
                    have.setdefault(ch, {})[k] = b
                    done += 1
                    if cache["path"]:
                        cache["data"].setdefault(ch, {})[k] = b
                        tmpf = cache["path"].with_suffix(".tmp")
                        tmpf.write_text(json.dumps(cache["data"], separators=(",", ":")))
                        tmpf.replace(cache["path"])
                submit()
    left = len(jobs) - done
    print(f"searched {done} in {time.time() - start:.0f}s, {left} left", flush=True)
    return have, left


def peak_row(row, searched, best, trials, seed, extra=(), pool=()):
    """The champion's peak for every searched stat (damage and SEARCH): the best of its searched builds, its best damage
    build and its most common build, all re-run on the same fights. Returns (builds, peak): builds[0] is the most common
    build; peak[stat] = {"v": value, "b": index into builds, "from": "popular" (the most common build is best), "search"
    (the build searched for this stat; for damage the best damage build) or the stat whose search found it}.

    Best case (Nico 2026-12-10: "try other combination of augments/items like the best case/best in slot 4 augments for
    each"): best[stat] is the same pick over a wider set: every item set above with every augment set above (a search
    for one stat often finds the items and another the augments), plus `extra` (best-in-slot builds from the augment
    research, BIS_FILE). Mixes that win no stat are left out of builds. Returns (builds, peak, best)."""
    key = lambda b: (tuple(b["items"]), tuple(sorted(b.get("augments", []))))
    builds = [{"items": row["items"], "augments": row["augments"]}]
    stats = [{k: row[k] for k in METRICS}]
    found = {}  # build index -> stats whose search found it
    for k, b in [("dps", best)] + sorted((searched or {}).items()):
        if not b:
            continue
        i = next((j for j, x in enumerate(builds) if key(x) == key(b)), None)
        if i is None:
            i = len(builds)
            builds.append({"items": b["items"], "augments": b.get("augments", [])})
            stats.append(simulate(row["champion"], b["items"], b.get("augments", []), trials, seed))
        found.setdefault(i, []).append(k)
    peak = {}
    for stat in PEAK_STATS:
        i = max(range(len(builds)), key=lambda j: (stats[j][stat], j == 0))
        peak[stat] = {"v": stats[i][stat], "b": i,
                      "from": "popular" if i == 0 else "search" if stat in found.get(i, ()) else found[i][0]}

    # Best case: the searched builds above, their mixes and the extra builds, on the same fights.
    known = {key(b): i for i, b in enumerate(builds)}
    cands = []  # (build, stats, from) for builds not in `builds` yet
    seen = set(known)
    item_sets = list(dict.fromkeys(tuple(b["items"]) for b in builds))
    aug_sets = list(dict.fromkeys(tuple(b["augments"]) for b in builds))
    tries = [({"items": list(e["items"]), "augments": list(e.get("augments", []))}, "bis") for e in extra] + \
        [({"items": list(i), "augments": list(a)}, "mix") for i in item_sets for a in aug_sets]
    for b, how in tries:
        k = key(b)
        if k in seen or not all(x in pool for x in b["augments"]):
            continue
        seen.add(k)
        cands.append((b, simulate(row["champion"], b["items"], b["augments"], trials, seed), how))
    best = {}
    for stat in PEAK_STATS:
        i = peak[stat]["b"]
        v, how, pick = stats[i][stat], peak[stat]["from"], None
        for b, st, h in cands:
            if st[stat] > v:
                v, how, pick = st[stat], h, b
        if pick is not None:
            k = key(pick)
            if k not in known:
                known[k] = len(builds)
                builds.append(pick)
            i = known[k]
        best[stat] = {"v": v, "b": i, "from": how}
    return builds, peak, best


def check(xs, ys, seed=1):
    """Spearman rank correlation with a 95% bootstrap interval (champions resampled)."""
    rng, n, vals = random.Random(seed), len(xs), []
    for _ in range(BOOT):
        idx = [rng.randrange(n) for _ in range(n)]
        vals.append(spearman([xs[i] for i in idx], [ys[i] for i in idx]))
    vals.sort()
    return {"rho": round(spearman(xs, ys), 3), "n": n, "ci95": [round(vals[int(0.025 * BOOT)], 3), round(vals[int(0.975 * BOOT) - 1], 3)]}


def role_bias(rows, sim, real):
    """Mean (simulated percentile - real percentile) per role: above 0, the role ranks higher than in real games."""
    ps, pr = rank(sim), rank(real)
    n = max(1, len(rows) - 1)
    out = {}
    for r, a, b in zip(rows, ps, pr):
        out.setdefault(r["role"], []).append((a - b) / n)
    return {k: {"bias": round(sum(v) / len(v), 3), "n": len(v)} for k, v in sorted(out.items())}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=300)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", type=Path, default=SIM / "viewer" / "replay-data" / "leaderboards.json")
    ap.add_argument("--best", type=Path, default=SIM / "viewer" / "replay-data" / "best-builds.json")
    ap.add_argument("--research", action="store_true", help="search every champion again instead of re-using builds")
    ap.add_argument("--cache", type=Path, help="keep searched builds here as they finish (for --budget chunks)")
    ap.add_argument("--budget", type=float, default=0, help="seconds to start searches for; 0: no limit")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 4, help="searches at once")
    a = ap.parse_args()
    champs = json.load(open(SIM / "data" / "champions.json"))["champions"]
    items = json.load(open(SIM / "data" / "items.json"))["items"]
    raw_pools = json.load(open(SIM / "data" / "augment_pools.json"))["pools"]
    pools = {c["id"]: set(raw_pools.get(str(c["champion_id"]), [])) for c in champs}
    by_id, aug_by_id = load_ids()
    prev = {}
    if a.out.exists():
        prev = {r["champion"]: {k: r["builds"][i] for k, i in (r.get("searched") or {}).items()}
                for r in json.loads(a.out.read_text()).get("champions", []) if r.get("builds")}
    cache = {"path": a.cache, "data": json.loads(a.cache.read_text()) if a.cache and a.cache.exists() else {}}
    if a.cache:
        a.cache.parent.mkdir(parents=True, exist_ok=True)
    searched, left = find_peaks(champs, pools, items, prev, cache, a.research, a.budget, a.seed, a.jobs)
    if left:
        print(f"{left} searches left: run again with --cache {a.cache} to go on; {a.out} not written")
        sys.exit(3)
    best = {c["champion"]: c.get("build") for c in json.loads(a.best.read_text())["champions"]} if a.best.exists() else {}
    best = {k: b for k, b in best.items() if legal(b, items, pools.get(k, ()))}
    bis = json.loads(BIS_FILE.read_text())["builds"] if BIS_FILE.exists() else {}
    bis = {k: [b for b in v if legal(b, items, pools.get(k, ()))] for k, v in bis.items()}

    def both(c):
        row = run(c, by_id, aug_by_id, a.trials, a.seed)
        if row:
            row["builds"], row["peak"], row["best"] = peak_row(row, searched.get(c["id"]), best.get(c["id"]), a.trials,
                                                               a.seed, bis.get(c["id"], ()), pools.get(c["id"], ()))
            key = lambda b: (tuple(b["items"]), tuple(sorted(b["augments"])))
            idx = {key(b): i for i, b in enumerate(row["builds"])}
            row["searched"] = {k: idx[key(b)] for k, b in sorted(searched.get(c["id"], {}).items())}
        return row
    with cf.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
        rows = [r for r in ex.map(both, champs) if r]
    rows.sort(key=lambda r: (-r["dps"], r["champion"]))

    # Real numbers to check against: damage share (champions.json cn) and share of damage taken (CN table).
    share = {c["id"]: (c.get("cn") or {}).get("damage_share") for c in champs}
    cid = {c["id"]: str(c["champion_id"]) for c in champs}
    tank = {r["champion_id"]: float(r["avg_tank_ratio"]) for r in csv.DictReader(open(f"{R}/data/cn/champions.csv")) if r.get("avg_tank_ratio")}
    dmg = [r for r in rows if share.get(r["champion"])]
    tk = [r for r in rows if cid[r["champion"]] in tank]
    real_dmg = [share[r["champion"]] for r in dmg]
    real_tank = [tank[cid[r["champion"]]] for r in tk]
    checks = {
        "dps": {**check([r["dps"] for r in dmg], real_dmg), "against": "damage_share",
                "role_bias": role_bias(dmg, [r["dps"] for r in dmg], real_dmg)},
        "damage_taken": {**check([r["damage_taken"] for r in tk], real_tank), "against": "damage_taken_share"},
        "damage_mitigated": {**check([r["damage_mitigated"] for r in tk], real_tank), "against": "damage_taken_share"},
    }
    patch = None
    try:
        patch = list(csv.DictReader(open(f"{R}/data/cn/history/patches.csv")))[-1]["patch"]
    except (OSError, KeyError, IndexError):
        pass
    a.out.write_text(json.dumps({"scenario": "teamfight", "builds": "most_played", "peak": {"search": "quick", "rules": SEARCH_RULES,
                                 "searched": sorted(SEARCH), "dps": "best-builds.json"},
                                 "best": {"mixes": True, "bis": sorted(k for k, v in bis.items() if v)}, "trials": a.trials, "seed": a.seed,
                                 "patch": patch, "checks": checks, "champions": rows}, separators=(",", ":")) + "\n")
    print(f"{len(rows)} champions -> {a.out}; damage vs real {checks['dps']['rho']} {checks['dps']['ci95']}, "
          f"taken {checks['damage_taken']['rho']}, mitigated {checks['damage_mitigated']['rho']}")


if __name__ == "__main__":
    main()
