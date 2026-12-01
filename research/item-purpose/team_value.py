#!/usr/bin/env python3
"""Do team effects the holder's own damage misses make the simulator track real item win rates better?
(Nico 2026-11-30, test-case verdicts: "resist cuts on enemies help every ally", "a CC calculator that gives slows a
value matching real data".)

Same pairs as fit_purpose.py: each champion's real build with and without one of its most held Legendary items,
against the item's real win-rate lift on that champion (shrunk by games). Correlated, not causal.

Variants of the results the fit sees:
- damage_team: your damage per fight plus what your Armor/Magic Resist cuts add to your allies' damage. The simulator
  reports ally_amp (allies' extra damage as a share, averaged over the fight); allies deal (1 - s) / s times your damage,
  s = your champion's share of its team's damage in real games (101.qq.com, champions.json "cn").
- cc_hard: crowd control seconds weighted by strength (stun 1, root 0.75, silence 0.5, a slow by its amount) instead of
  raw seconds.
For each role: the within-champion rank correlation of each result alone, and the held-out (leave one champion out)
fit with the variant swapped in. Kept only where it beats the current results held out.

    python3 research/item-purpose/team_value.py [--trials 600] [--cache team-value-cache.json] [--out team-value.json]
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

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from real_builds import load, real_build, spearman  # noqa: E402

MIN_GAMES, PRIOR, PER_CHAMP = 300, 400, 10
BEST_CASE = {"zhonyas"}
BASE = ["damage", "alive", "taken", "mitigated", "healing", "shielding", "heal_shield_out", "cc"]
TEAM_ITEMS = ["black_cleaver", "abyssal_mask", "malignance", "bloodletters"]
SLOW_ITEMS = ["rylais"]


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
            "heal_shield_out": s["heal_shield_out"], "cc": s["cc_seconds"], "cc_hard": s["cc_hard_seconds"],
            "ally_amp": s.get("ally_amp", 0.0)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=600)
    ap.add_argument("--cache", default=os.path.join(HERE, "team-value-cache.json"))
    ap.add_argument("--rerun", action="store_true", help="ignore the cache")
    ap.add_argument("--out", default=os.path.join(HERE, "team-value.json"))
    ap.add_argument("--cc-value", type=float, action="append", default=[],
                    help="also try damage + this much damage per strength-weighted crowd control second (repeatable)")
    a = ap.parse_args()
    by_id, aug_by_id = load()
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    real = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))

    jobs, share = [], {}
    for c in champs:
        rb = real_build(c, by_id, aug_by_id)
        rr = real.get(str(c["champion_id"]))
        if not rb or not rr:
            continue
        share[c["id"]] = (c.get("cn") or {}).get("damage_share", 0.2)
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

    cache = {} if a.rerun or not os.path.exists(a.cache) else json.load(open(a.cache))
    keys = sorted({json.dumps([cid, b, augs]) for cid, _, k, _, _, base, augs in jobs for b in (base, base + [k])})
    todo = [k for k in keys if k not in cache]

    def run(key):
        cid, b, augs = json.loads(key)
        return key, sim(cid, b, augs, a.trials)

    with ThreadPoolExecutor(os.cpu_count()) as ex:
        for key, res in ex.map(run, todo):
            if res:
                cache[key] = res
    with open(a.cache, "w") as f:
        json.dump(cache, f)

    rows = []
    for cid, role, k, lift, g, base, augs in jobs:
        b, f = cache.get(json.dumps([cid, base, augs])), cache.get(json.dumps([cid, base + [k], augs]))
        if not b or not f:
            continue
        kf = (1 - share[cid]) / share[cid]
        d = {m: f[m] - b[m] for m in ("damage", "alive", "taken", "mitigated", "healing", "shielding", "heal_shield_out", "cc", "cc_hard")}
        d["damage_team"] = f["damage"] * (1 + f["ally_amp"] * kf) - b["damage"] * (1 + b["ally_amp"] * kf)
        d["ally_damage"] = d["damage_team"] - d["damage"]
        for lam in a.cc_value:
            d[f"damage_cc{lam:g}"] = d["damage"] + lam * d["cc_hard"]
        rows.append((cid, role, k, lift, g, d))

    variants = {"current": BASE,
                "team": ["damage_team" if m == "damage" else m for m in BASE],
                "cc_hard": ["cc_hard" if m == "cc" else m for m in BASE],
                "team+cc_hard": ["damage_team" if m == "damage" else "cc_hard" if m == "cc" else m for m in BASE]}
    for lam in a.cc_value:
        variants[f"damage_cc{lam:g}"] = [f"damage_cc{lam:g}" if m == "damage" else m for m in BASE]
    by_champ = defaultdict(list)
    for r in rows:
        if r[2] not in BEST_CASE:
            by_champ[r[0]].append(r)
    by_champ = {c: rs for c, rs in by_champ.items() if len(rs) >= 5}

    def matrix(rs, results):
        cols = []
        for m in results:
            v = [r[5][m] for r in rs]
            mu, sd = st.mean(v), st.pstdev(v)
            cols.append([(x - mu) / sd if sd > 0 else 0.0 for x in v])
        return np.array(cols).T

    report = {"patch": patch, "trials": a.trials, "pairs": len(rows), "champions": len(by_champ), "roles": {}, "items": {}}
    for role in sorted({rs[0][1] for rs in by_champ.values()}):
        cs = [c for c, rs in by_champ.items() if rs[0][1] == role]
        y = {c: np.array([r[3] for r in by_champ[c]]) for c in cs}
        out = {"champions": len(cs)}
        for m in ("damage", "damage_team", "cc", "cc_hard") + tuple(f"damage_cc{lam:g}" for lam in a.cc_value):
            out[m + "_alone"] = round(st.mean(spearman(list(matrix(by_champ[c], [m])[:, 0]), list(y[c])) for c in cs), 3)
        for name, results in variants.items():
            X = {c: matrix(by_champ[c], results) for c in cs}
            held = []
            for c in cs:
                w, *_ = np.linalg.lstsq(np.vstack([X[o] for o in cs if o != c]), np.concatenate([y[o] for o in cs if o != c]), rcond=None)
                held.append(spearman(list(X[c] @ w), list(y[c])))
            out[name + "_held_out"] = round(st.mean(held), 3)
        report["roles"][role] = out

    # The team-cut and slow items: their rank among the champion's items by real lift, by damage alone and by
    # damage with the allies' gain (1 = best). Real rank minus simulated rank: above 0 means the simulator rates it
    # too high, below 0 too low.
    for item in TEAM_ITEMS + SLOW_ITEMS:
        gaps = defaultdict(list)
        for c, rs in by_champ.items():
            ids = [r[2] for r in rs]
            if item not in ids:
                continue
            i = ids.index(item)
            def rank(vals):
                return 1 + sum(v > vals[i] for v in vals)
            real_r = rank([r[3] for r in rs])
            for m in ("damage", "damage_team", "cc", "cc_hard") + tuple(f"damage_cc{lam:g}" for lam in a.cc_value):
                gaps[m].append(real_r - rank([r[5][m] for r in rs]))
            gaps["ally_share"].append(rs[i][5]["ally_damage"] / rs[i][5]["damage"] if rs[i][5]["damage"] else 0.0)
        if gaps:
            report["items"][item] = {"champions": len(gaps["damage"]),
                                     **{m + "_rank_gap": round(st.mean(v), 2) for m, v in gaps.items() if m != "ally_share"},
                                     "ally_share_of_gain_median": round(st.median(gaps["ally_share"]), 3)}
    print(json.dumps(report, indent=1))
    with open(a.out, "w") as f:
        json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
