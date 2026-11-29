#!/usr/bin/env python3
"""Does judging an item by what the champion builds it for beat judging it by damage alone?

Nico's idea (2026-11-28): Soraka builds for healing, Dr. Mundo for damage taken, Rammus for damage
mitigated, so an item page should score an item on that champion's purpose, not only damage.

For each champion with a real build (simulator/tools/real_builds.py) and each Legendary item the
simulator models that it holds in at least MIN_GAMES AramHex games (items held at game end, latest patch):
the simulator runs the real build with that item in the last slot and with that slot empty, and records
how much each result changes: damage per fight, time alive, damage taken, damage mitigated, healing,
shielding, heals and shields produced (for anyone, before overhealing) and crowd control seconds. Each change is standardised within the champion (z-score over its
items), so a champion's own scale doesn't matter. Items whose simulated effect is a documented upper bound
(BEST_CASE) are left out of the fit and of the other items' ranks, and ranked on the page as a best case.

Target: the item's real win-rate lift on that champion (item win rate minus the champion's), shrunk by
its games (PRIOR). Correlated, not causal: an item held at game end also says how long and how the game
went.

Fit: per role, a least-squares weight on each standardised result, scored leave-one-champion-out by the
within-champion rank correlation between the predicted and the real lift. Compared with damage alone and
with each result alone.

    python3 research/item-purpose/fit_purpose.py [--trials 600] [--out research/item-purpose/fit.json]
    Site data (patch before first, then the latest with its weights):
    python3 research/item-purpose/fit_purpose.py --trials 1000 --patch 16.22 --out research/item-purpose/fit-16.22.json
    python3 research/item-purpose/fit_purpose.py --trials 1000 --weights research/item-purpose/fit-16.22.json \
        --out research/item-purpose/fit-16.23.json --site web/src/data/item-purpose.json
Writes only aggregates (public AramHex data and simulator output).
"""
import argparse
import json
import os
import statistics as st
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from real_builds import load, real_build, spearman  # noqa: E402

MIN_GAMES = 300
PRIOR = 400  # games of shrinkage toward no lift
PER_CHAMP = 10
RESULTS = ["damage", "alive", "taken", "mitigated", "healing", "shielding", "heal_shield_out", "cc"]
# Items whose simulated effect is a documented upper bound (simulator/README.md): kept out of the fit and of
# the other items' ranks, and ranked on the page as a best case. Zhonya's: a perfect Stasis on the killing
# hit every fight (Nico 2026-11-29: "Keep, mark as best case").
BEST_CASE = {"zhonyas"}


def sim(champ, items, augs, trials):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--trials", str(trials),
           "--seed", "7", "--threads", "1", "--json"]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try:
        s = json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError):
        return None
    return {"damage": s["damage_per_fight"], "alive": s["time_alive"], "taken": s["damage_taken"],
            "mitigated": s["damage_mitigated"], "healing": s["healing"], "shielding": s["shielding"],
            "heal_shield_out": s["heal_shield_out"], "cc": s["cc_seconds"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=600)
    ap.add_argument("--out", default=os.path.join(R, "research", "item-purpose", "fit.json"))
    ap.add_argument("--patch", help="AramHex patch for the real lifts (default: the latest)")
    ap.add_argument("--weights", help="a fit.json from another patch: also score its weights here, unrefitted")
    ap.add_argument("--site", help="also write the item pages' data (web/src/data/item-purpose.json): each champion's items ranked by its role's fitted weights")
    a = ap.parse_args()
    by_id, aug_by_id = load()
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    patch = a.patch or json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    fixed = json.load(open(a.weights))["roles"] if a.weights else {}
    real = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))

    jobs = []
    for c in champs:
        rb = real_build(c, by_id, aug_by_id)
        rr = real.get(str(c["champion_id"]))
        if not rb or not rr:
            continue
        base_items, augs = rb
        games, wins = rr["all"]
        wr = wins / games
        cands = []
        for iid, (g, w) in rr["items"].items():
            k = by_id.get(int(iid))
            if k and items[k].get("slot") == "legendary" and g >= MIN_GAMES:
                cands.append((g, k, (w / g - wr) * g / (g + PRIOR)))
        cands = sorted(cands, reverse=True)[:PER_CHAMP]
        if len(cands) < 5:
            continue
        for g, k, lift in cands:
            rest = [i for i in base_items if i != k]
            boots = [i for i in rest if items[i].get("slot") == "boots"][:1]
            legend = [i for i in rest if items[i].get("slot") != "boots"][:4]
            jobs.append((c["id"], c["role"], k, lift, g, boots + legend, augs))

    def run(j):
        cid, role, k, lift, g, base, augs = j
        b, f = sim(cid, base, augs, a.trials), sim(cid, base + [k], augs, a.trials)
        return None if not b or not f else (cid, role, k, lift, g, {m: f[m] - b[m] for m in RESULTS})

    with ThreadPoolExecutor(os.cpu_count()) as ex:
        rows = [r for r in ex.map(run, jobs) if r]
    ids = {r[2]: items[r[2]]["id"] for r in rows}

    by_champ = defaultdict(list)
    for r in rows:
        by_champ[r[0]].append(r)
    data = {}  # champion -> (role, X standardised [n x m], lifts, rows, best-case X, best-case rows)
    for cid, every in by_champ.items():
        rs = [r for r in every if r[2] not in BEST_CASE]
        best = [r for r in every if r[2] in BEST_CASE]
        if len(rs) < 5:
            continue
        # Standardised on the fitted items only, so a best-case item doesn't move the others' scale.
        cols = []
        for m in RESULTS:
            v = [r[5][m] for r in rs]
            mu, sd = st.mean(v), st.pstdev(v)
            cols.append([(r[5][m] - mu) / sd if sd > 0 else 0.0 for r in rs + best])
        X = np.array(cols).T
        data[cid] = (rs[0][1], X[:len(rs)], np.array([r[3] for r in rs]), rs, X[len(rs):], best)

    def champ_rho(pred, y):
        return spearman(list(pred), list(y))

    report = {"patch": patch, "trials": a.trials, "pairs": len(rows), "champions": len(data), "roles": {}}
    report["best_case"] = sorted(BEST_CASE)
    for role in sorted({v[0] for v in data.values()}):
        cs = [c for c, v in data.items() if v[0] == role]
        out = {"champions": len(cs)}
        for i, m in enumerate(RESULTS):
            out[m + "_alone"] = round(st.mean(champ_rho(data[c][1][:, i], data[c][2]) for c in cs), 3)
        held, weights = [], []
        for c in cs:  # leave one champion out
            X = np.vstack([data[o][1] for o in cs if o != c])
            y = np.concatenate([data[o][2] for o in cs if o != c])
            w, *_ = np.linalg.lstsq(X, y, rcond=None)
            held.append(champ_rho(data[c][1] @ w, data[c][2]))
        X = np.vstack([data[o][1] for o in cs]); y = np.concatenate([data[o][2] for o in cs])
        w, *_ = np.linalg.lstsq(X, y, rcond=None)
        out["combined_held_out"] = round(st.mean(held), 3)
        out["weights"] = {m: round(float(x), 4) for m, x in zip(RESULTS, w / (np.abs(w).sum() or 1))}
        if role in fixed:
            fw = np.array([fixed[role]["weights"][m] for m in RESULTS])
            out["other_patch_weights"] = round(st.mean(champ_rho(data[c][1] @ fw, data[c][2]) for c in cs), 3)
        report["roles"][role] = out
    if a.site:
        site = {"patch": patch, "results": RESULTS, "roles": {}, "champions": {}}
        for role, out in report["roles"].items():
            w = out["weights"]
            # The fitted mix must beat damage alone on this patch (held out by champion) and, with --weights, also
            # on the other patch (its own held-out fit, and each patch's mix scored on the other); otherwise the
            # role is judged on damage.
            o = fixed.get(role, {})
            beats = [(out["combined_held_out"], out["damage_alone"]), (out.get("other_patch_weights", 1), out["damage_alone"]),
                     (o.get("combined_held_out", 1), o.get("damage_alone", 0)), (o.get("other_patch_weights", 1), o.get("damage_alone", 0))]
            if any(mix <= dmg for mix, dmg in beats):
                w = {m: float(m == "damage") for m in RESULTS}
            # Shown on the page: results the role is judged on (weight above 0.05) that also track real lifts on
            # their own (a positive weight in the mix can just offset another result), best tracking first.
            shown = [m for m in sorted(w, key=lambda m: -out[m + "_alone"]) if w[m] > 0.05 and out[m + "_alone"] > 0][:2]
            site["roles"][role] = {"weights": w, "shown": shown, "held_out": out["combined_held_out"],
                                   "other_patch": out.get("other_patch_weights"), "damage_alone": out["damage_alone"]}
        for cid, (role, X, _, rs, Xb, best) in data.items():
            w = np.array([site["roles"][role]["weights"][m] for m in RESULTS])
            score = X @ w
            order = sorted(range(len(rs)), key=lambda i: -score[i])
            entries = {
                str(ids[rs[i][2]]): {"rank": n + 1, "of": len(rs), "games": rs[i][4], "delta": {m: round(rs[i][5][m], 2) for m in RESULTS}}
                for n, i in enumerate(order)}
            for b, sb in zip(best, Xb @ w if len(best) else []):  # where it would land among the others
                entries[str(ids[b[2]])] = {"rank": 1 + int(sum(score > sb)), "of": len(rs) + 1, "games": b[4], "best_case": True,
                                           "delta": {m: round(b[5][m], 2) for m in RESULTS}}
            site["champions"][cid] = {"role": role, "items": entries}
        with open(a.site, "w") as f:
            json.dump(site, f, separators=(",", ":"))
            f.write("\n")
    print(json.dumps(report, indent=1))
    with open(a.out, "w") as f:
        json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
