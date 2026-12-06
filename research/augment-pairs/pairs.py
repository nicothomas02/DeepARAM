#!/usr/bin/env python3
"""Strong augment pairs: combos worth much more together than the two augments alone (Nico 2026-12-01, "high ceiling").

Synergy is measured beyond what stacking alone gives. The simulator's gain is log(value), so two augments that each add
20% damage already multiply (1.2 x 1.2 = +44%) and score zero synergy here; a pair scores above zero only when one
augment makes the other worth more than on its own (on-hit applications feeding an on-hit stacker, a crit multiplier
on ability crits, a heal that scales a shield...).

  I(a, b) = gain(a + b) - gain(a) - gain(b), gain = champion_upgrades.gain (log value per second alive at the role's
  weights, plus staying alive), all relative to the same build with no augments.

Estimated (simulator, Realistic, level 18). Per champion:
  1. Builds: the champion's usual build (simulator/data/cn_enemy_pool.json, its most popular real build) plus up to
     STYLES of its other playstyles from web/src/data/fun-builds.json (their searched items), so a pair that needs
     other items (AP augments on a marksman) is measured with items that use it.
  2. Augments: the champion's Mayhem pool (simulator/data/augment_pools.json) whose model is checked against the
     tooltip ("verified"), plus both augments of every confirmed-mechanics pair (augment_synergy_rules.json) the
     simulator models. Approximate models won every augment fill in the fun-builds prototype, so they stay out unless
     --approx.
  3. Screen: every pair on every build at SCREEN_TRIALS fights (common random numbers: the same fights for all).
  4. Recheck: the pairs with the largest screened synergy (TOP per champion) plus every rule pair, at TRIALS fights on
     SEEDS fresh seeds, on the build where they screened best. Fresh seeds remove the winner's curse of picking the
     best of thousands on the same fights. A pair's synergy is the mean over seeds; lo/hi = mean -+ 2 SE.
  5. Points: synergy x BETA (champion_upgrades.json method.beta, the slope between real win-rate lift and sim gain for
     single augments), the same scale as augment_synergy.json, NOT squashed, so large combos stay visible.

Writes research/augment-pairs/out/<Champion>.json. Merge: --merge out/*.json -> research/augment-pairs/pairs.json.
    python3 research/augment-pairs/pairs.py --only Akshan,Amumu [--jobs 4]
    python3 research/augment-pairs/pairs.py --shard 3 --shards 24
Needs `make -C simulator mayhem_sim`; shares champion_upgrades.py's sim cache.
"""
import argparse
import glob
import hashlib
import itertools
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
import champion_upgrades as cu  # noqa: E402
import common as cm  # noqa: E402

SCREEN_TRIALS = int(os.environ.get("AP_SCREEN_TRIALS", "400"))
TRIALS = int(os.environ.get("AP_TRIALS", "1500"))
SEEDS = 3
TOP = int(os.environ.get("AP_TOP", "40"))
STYLES = int(os.environ.get("AP_STYLES", "2"))
OUT = os.path.join(HERE, "out")


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


SIMD = os.path.join(ROOT, "simulator", "data")
AUGS = load(os.path.join(SIMD, "augments.json"))["augments"]
POOLS = load(os.path.join(SIMD, "augment_pools.json"))["pools"]
ITEMS = load(os.path.join(SIMD, "items.json"))["items"]
KEY_OF_ITEM = {v["id"]: k for k, v in ITEMS.items() if v.get("id")}
RULES = {frozenset((r["a"], r["b"])): r for r in load(os.path.join(ROOT, "data/estimates/augment_synergy_rules.json"))["pairs"]}
FUN = load(os.path.join(ROOT, "web/src/data/fun-builds.json"))["champions"]
BETA = load(cu.OUT)["method"]["beta"]
modeled = lambda k: k in AUGS and bool(AUGS[k].get("effects") or AUGS[k].get("stats"))
verified = lambda k: modeled(k) and AUGS[k].get("confidence") == "verified"


def champion_builds(e):
    """[(label, items)]: the usual build first, then up to STYLES other playstyles (highest ceiling first)."""
    out = [("usual", cu.legal(e["build"]["items"]))]
    fb = next((c for c in FUN.values() if c["id"] == e["champion_id"]), None)
    if fb:
        for s in sorted((s for s in fb["styles"] if not s.get("usual")), key=lambda s: -s.get("best", -1e9))[:STYLES]:
            items = [KEY_OF_ITEM[i] for i in s["items"] if i in KEY_OF_ITEM]
            if len(items) >= 5:
                out.append((s["style"], cu.legal(items)))
    return out


def champion_augments(e, approx):
    pool = set(POOLS.get(str(e["champion_id"])) or [])
    keys = {k for k in pool if (modeled(k) if approx else verified(k))}
    keys |= {k for p in RULES for k in p if p <= pool and all(modeled(x) for x in p)}
    return sorted(keys)


def run_champion(e, approx):
    champ, role = e["id"], e["role"]
    builds = champion_builds(e)
    keys = champion_augments(e, approx)
    pairs = list(itertools.combinations(keys, 2))
    screen = {}
    singles_screen = {}
    for label, items in builds:
        base = cu.sim(champ, items, [], cu.LATE, trials=SCREEN_TRIALS)
        single = {k: cu.gain(base, cu.sim(champ, items, [k], cu.LATE, trials=SCREEN_TRIALS), role) for k in keys}
        singles_screen[label] = single
        for a, b in pairs:
            g = cu.gain(base, cu.sim(champ, items, [a, b], cu.LATE, trials=SCREEN_TRIALS), role)
            syn = g - single[a] - single[b]
            if (a, b) not in screen or syn > screen[(a, b)][0]:
                screen[(a, b)] = (syn, label, g)
    order = sorted(screen, key=lambda p: -screen[p][0])
    pick = order[:TOP] + order[-max(1, TOP // 4):]  # strongest, plus the worst clashes
    pick += [tuple(sorted(p)) for p in RULES if p <= set(keys)]
    pick = list(dict.fromkeys(pick))
    items_of = dict(builds)
    seeds = [cu.SEED + 100 + i for i in range(SEEDS)]
    rows = []
    for a, b in pick:
        label = screen[(a, b)][1]
        items = items_of[label]
        syn, ga, gb, gab = [], [], [], []
        for s in seeds:
            base = cu.sim(champ, items, [], cu.LATE, trials=TRIALS, seed=s)
            xa = cu.gain(base, cu.sim(champ, items, [a], cu.LATE, trials=TRIALS, seed=s), role)
            xb = cu.gain(base, cu.sim(champ, items, [b], cu.LATE, trials=TRIALS, seed=s), role)
            xab = cu.gain(base, cu.sim(champ, items, [a, b], cu.LATE, trials=TRIALS, seed=s), role)
            syn.append(xab - xa - xb); ga.append(xa); gb.append(xb); gab.append(xab)
        m = sum(syn) / len(syn)
        sd = (sum((x - m) ** 2 for x in syn) / max(1, len(syn) - 1)) ** 0.5
        se = sd / math.sqrt(len(syn))
        mean = lambda v: sum(v) / len(v)
        r = RULES.get(frozenset((a, b)))
        rows.append({
            "a": a, "b": b, "build": label, "items": items,
            "synergy": round(m, 4), "se": round(se, 4), "lo": round(m - 2 * se, 4), "hi": round(m + 2 * se, 4),
            "points": round(100 * BETA * m, 2), "points_lo": round(100 * BETA * (m - 2 * se), 2),
            "a_alone": round(mean(ga), 4), "b_alone": round(mean(gb), 4), "both": round(mean(gab), 4),
            "screen": round(screen[(a, b)][0], 4),
            "approx": [x for x in (a, b) if AUGS[x].get("confidence") != "verified"],
            **({"rule": r.get("points", "order"), "why": r.get("why")} if r else {}),
        })
    rows.sort(key=lambda r: -r["synergy"])
    scr = [v[0] for v in screen.values()]
    ms = sum(scr) / len(scr)
    return {
        "champion": champ, "champion_id": e["champion_id"], "role": role,
        "builds": {k: v for k, v in builds}, "augments": keys, "n_pairs": len(pairs),
        "screen_mean": round(ms, 4), "screen_sd": round((sum((x - ms) ** 2 for x in scr) / len(scr)) ** 0.5, 4),
        "screen_all": {f"{a}+{b}": [round(v[0], 4), v[1]] for (a, b), v in screen.items()},
        "singles": {lab: {k: round(v, 4) for k, v in s.items()} for lab, s in singles_screen.items()},
        "pairs": rows,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--approx", action="store_true", help="also augments with approximate models")
    ap.add_argument("--merge", nargs="+")
    a = ap.parse_args()
    if a.merge:
        champs = {}
        for p in a.merge:
            d = load(p)
            d.pop("screen_all", None)
            champs[d["champion"]] = d
        out = {"patch": cm.live_patch(), "estimated": True, "beta": BETA,
               "method": {"screen_trials": SCREEN_TRIALS, "trials": TRIALS, "seeds": SEEDS, "top": TOP, "styles": STYLES},
               "champions": champs}
        with open(os.path.join(HERE, "pairs.json"), "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))
        print(f"{len(champs)} champions -> research/augment-pairs/pairs.json", file=sys.stderr)
        return
    cu.BIN_STAMP = hashlib.sha1(open(cu.SIM_BIN, "rb").read()).hexdigest()[:12]
    enemies = load(os.path.join(SIMD, "cn_enemy_pool.json"))["enemies"]
    enemies = [e for e in enemies if len(cu.legal(e["build"]["items"])) >= 4]
    if a.only:
        keep = set(a.only.split(","))
        enemies = [e for e in enemies if e["id"] in keep or e["name"] in keep]
    enemies = sorted(enemies, key=lambda e: e["id"])[a.shard::a.shards]
    os.makedirs(OUT, exist_ok=True)

    def one(e):
        try:
            d = run_champion(e, a.approx)
        except RuntimeError as err:
            print("skipped", e["id"], err, file=sys.stderr)
            return
        with open(os.path.join(OUT, f"{e['id']}.json"), "w", encoding="utf-8") as f:
            json.dump(d, f, separators=(",", ":"))
        top = d["pairs"][:3]
        print(f"{e['id']}: {d['n_pairs']} pairs x {len(d['builds'])} builds; top "
              + "; ".join(f"{r['a']}+{r['b']} {r['points']:+.1f} ({r['build']})" for r in top), file=sys.stderr, flush=True)

    with ThreadPoolExecutor(a.jobs) as ex:
        list(ex.map(one, enemies))


if __name__ == "__main__":
    main()
