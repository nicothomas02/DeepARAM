#!/usr/bin/env python3
"""Do the simulator's augment synergies show up in real games? (research/augment-pairs, 2026-12-01)

Real games have no augment-pair data except the archive of the owner's lobbies (every player of ~1,250 Mayhem games,
4 augments each; aggregates only leave this script). Per champion-pair cell there are only a handful of players, far
too few to test one pair (a 2-point pair is about a third of the noise at 35 holders, pair_check.py). So the test is
pooled: does the simulator's predicted synergy, summed over the pairs a player holds, explain what the player's
augments alone don't?

  1. Score per player, within champion: damage share of the team (log, z within champion), and win (z within
     champion). Damage share is the sharper signal: it moves with the mechanism, wins carry the rest of the game.
  2. Model, within champion: y = each held augment's own real effect (pooled over champions, ridge)
     + k1 x S1 (sum of the simulator's single-augment gains for that champion)
     + k2 x S2 (sum over the player's held pairs of the simulator's pair synergy for that champion).
     Log units: champion_upgrades.gain for value, log damage per second for damage.
  3. k1 says how much of a simulated single-augment gain shows up in real games; k2 the same for pair synergy.
     k2 / k1 is the calibration the site applies to simulated synergies. 95% intervals from a bootstrap over games
     (players of one game share a fight); a permutation null for k2 (S2 shuffled among players of the same champion).
A positive slope means pairs the simulator calls synergistic do better in real games than their augments alone
predict. Correlational: players who hold both may differ in other ways (who picks it, game state at the pick).

    python3 research/augment-pairs/archive_check.py --sim PLAYERS DAMAGE      # simulate every held pair -> cells.json
    python3 research/augment-pairs/archive_check.py PLAYERS DAMAGE            # the test -> archive_check.json
PLAYERS/DAMAGE: /mnt/project-files/aramhex/archive-{players,damage}.json (private; not in the repository).
"""
import argparse
import collections
import hashlib
import itertools
import json
import math
import os
import random
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
import champion_upgrades as cu  # noqa: E402

CELLS = os.environ.get("AP_CELLS", os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "augment-pairs-cells.json"))
OUT = os.path.join(HERE, "archive_check.json")
TRIALS = int(os.environ.get("AP_CELL_TRIALS", "600"))
SIMD = os.path.join(ROOT, "simulator", "data")
load = lambda p: json.load(open(p, encoding="utf-8"))
AUGS = load(os.path.join(SIMD, "augments.json"))["augments"]
KEY = {v["id"]: k for k, v in AUGS.items() if v.get("id")}
MODELED = {k for k, v in AUGS.items() if v.get("effects") or v.get("stats")}
ENEMY = {e["champion_id"]: e for e in load(os.path.join(SIMD, "cn_enemy_pool.json"))["enemies"]}


def rows(players, damage):
    dmg = {(d["game"], d["champion_id"]): d["physical"] + d["magic"] + d["true"] for d in load(damage)}
    P = load(players)
    team = collections.defaultdict(float)
    for p in P:
        team[(p["game"], p["side"])] += dmg.get((p["game"], p["champion_id"]), 0)
    out = []
    for p in P:
        d = dmg.get((p["game"], p["champion_id"]))
        t = team[(p["game"], p["side"])]
        if not d or not t:
            continue
        augs = sorted({KEY[a] for a in p["augments"] if a in KEY})
        out.append({"game": p["game"], "champ": p["champion_id"], "win": float(p["win"]), "share": math.log(d / t), "augs": augs})
    return out


def simulate(R, jobs):
    """Every held modeled pair per champion, on its usual build: {champ: {a+b: [value synergy, dps synergy]}}."""
    cu.BIN_STAMP = hashlib.sha1(open(cu.SIM_BIN, "rb").read()).hexdigest()[:12]
    want = collections.defaultdict(set)
    for r in R:
        ks = [k for k in r["augs"] if k in MODELED]
        for a, b in itertools.combinations(ks, 2):
            want[r["champ"]].add((a, b))
    cells = load(CELLS) if os.path.exists(CELLS) else {}

    def one(c):
        e = ENEMY.get(c)
        if not e or len(cu.legal(e["build"]["items"])) < 4 or "_singles" in cells.get(str(c), {}):
            return c, cells.get(str(c))
        champ, role, items = e["id"], e["role"], cu.legal(e["build"]["items"])
        try:
            base = cu.sim(champ, items, [], cu.LATE, trials=TRIALS)
            ks = sorted({k for p in want[c] for k in p})
            single = {k: cu.sim(champ, items, [k], cu.LATE, trials=TRIALS) for k in ks}
            ld = lambda s: math.log(max(s["mean_dps"], 1e-6))
            out = {"_singles": {k: [round(cu.gain(base, single[k], role), 5), round(ld(single[k]) - ld(base), 5)] for k in ks}}
            for a, b in sorted(want[c]):
                both = cu.sim(champ, items, [a, b], cu.LATE, trials=TRIALS)
                v = cu.gain(base, both, role) - cu.gain(base, single[a], role) - cu.gain(base, single[b], role)
                dps = ld(both) - ld(single[a]) - ld(single[b]) + ld(base)
                out[f"{a}+{b}"] = [round(v, 5), round(dps, 5)]
            print(f"{champ}: {len(out)} pairs", file=sys.stderr, flush=True)
            return c, out
        except RuntimeError as err:
            print("skipped", champ, err, file=sys.stderr)
            return c, None

    os.makedirs(os.path.dirname(CELLS), exist_ok=True)
    with ThreadPoolExecutor(jobs) as ex:
        for c, out in ex.map(one, sorted(want)):
            if out is not None:
                cells[str(c)] = out
                json.dump(cells, open(CELLS + ".tmp", "w"))  # saved as it goes, so the test can run on a part
                os.replace(CELLS + ".tmp", CELLS)
    print(f"{len(cells)} champions -> {CELLS}", file=sys.stderr)


def zscore_within(R, key):
    by = collections.defaultdict(list)
    for r in R:
        by[r["champ"]].append(r[key])
    st = {c: (np.mean(v), np.std(v) or 1.0) for c, v in by.items()}
    for r in R:
        m, s = st[r["champ"]]
        r[key + "_z"] = (r[key] - m) / s


def design(R, min_aug=20):
    """Augment indicator matrix (augments held by >= min_aug players), champion-demeaned."""
    cnt = collections.Counter(k for r in R for k in r["augs"])
    keys = sorted(k for k, n in cnt.items() if n >= min_aug)
    idx = {k: i for i, k in enumerate(keys)}
    X = np.zeros((len(R), len(keys)))
    for i, r in enumerate(R):
        for k in r["augs"]:
            if k in idx:
                X[i, idx[k]] = 1
    champ = np.array([r["champ"] for r in R])
    for c in np.unique(champ):
        m = champ == c
        X[m] -= X[m].mean(0)
    return X, keys


def fit(Z, y, free, lam):
    """Ridge on the augment columns, no penalty on the last `free` columns (the simulator predictors)."""
    P = lam * np.eye(Z.shape[1])
    P[-free:, -free:] = 0
    return np.linalg.solve(Z.T @ Z + P, Z.T @ y)


def demean(x, by):
    x = x.copy()
    for ix in by.values():
        x[ix] -= x[ix].mean()
    return x


def test(R, which, lam=5.0, boot=400):
    """which: 0 value, 1 damage. y (within champion) ~ each held augment's own real effect (pooled over champions,
    ridge) + S1 (sum of the simulator's single-augment gains, champion-specific) + S2 (sum of its pair synergies).
    S1 matters: without it, S2 also picks up how far the simulator's single-augment values are off (an augment the
    simulator rates high tends to have more synergies), which pulled the first version's slope negative."""
    cells = load(CELLS)
    R = [r for r in R if "_singles" in cells.get(str(r["champ"]), {})]
    S1, S2, covered = np.zeros(len(R)), np.zeros(len(R)), 0
    for i, r in enumerate(R):
        c = cells[str(r["champ"])]
        ks = [k for k in r["augs"] if k in MODELED]
        S1[i] = sum(c["_singles"][k][which] for k in ks if k in c["_singles"])
        for a, b in itertools.combinations(ks, 2):
            v = c.get(f"{a}+{b}")
            if v is not None:
                S2[i] += v[which]
                covered += 1
    champ = np.array([r["champ"] for r in R])
    by = {c: np.where(champ == c)[0] for c in np.unique(champ)}
    X, keys = design(R)
    S1, S2 = demean(S1, by), demean(S2, by)
    Z = np.column_stack([X, S1, S2])
    games = np.array([r["game"] for r in R])
    ug = np.unique(games)
    gidx = {g: np.where(games == g)[0] for g in ug}
    rnd = np.random.default_rng(7)
    rep = {"players": len(R), "pairs_covered": covered, "augments_in_model": len(keys), "lambda": lam,
           "S1_sd": round(float(S1.std()), 4), "S2_sd": round(float(S2.std()), 4)}
    for out in ("share_z", "win_z"):
        y = demean(np.array([r[out] for r in R]), by)
        b = fit(Z, y, 2, lam)
        bs = []
        for _ in range(boot):
            p = np.concatenate([gidx[g] for g in rnd.choice(ug, len(ug))])
            bs.append(fit(Z[p], y[p], 2, lam)[-2:])
        bs = np.array(bs)
        perm = []
        for _ in range(200):
            S2p = S2.copy()
            for ix in by.values():
                S2p[ix] = S2[rnd.permutation(ix)]
            perm.append(fit(np.column_stack([X, S1, S2p]), y, 2, lam)[-1])
        p = float((np.sum(np.abs(perm) >= abs(b[-1])) + 1) / (len(perm) + 1))
        lo, hi = np.percentile(bs, [2.5, 97.5], axis=0)
        rep[out] = {"single_slope": round(float(b[-2]), 3), "single_lo": round(float(lo[0]), 3), "single_hi": round(float(hi[0]), 3),
                    "pair_slope": round(float(b[-1]), 3), "pair_lo": round(float(lo[1]), 3), "pair_hi": round(float(hi[1]), 3),
                    "perm_p": round(p, 4), "pair_vs_single": round(float(b[-1] / b[-2]), 3) if b[-2] else None}
    return rep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--sim", action="store_true")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    a = ap.parse_args()
    R = rows(a.players, a.damage)
    if a.sim:
        simulate(R, a.jobs)
        return
    zscore_within(R, "share")
    zscore_within(R, "win")
    out = {"note": "Aggregates only. Within champion: real outcome ~ each augment's own pooled real effect + the simulator's summed "
                   "single-augment gains (single) + its summed pair synergies (pair). pair_vs_single = how much of a simulated "
                   "pair synergy shows up in real games, relative to a simulated single-augment gain. share = log team damage share, "
                   "win = win; both z within champion.",
           "value": test(R, 0), "damage": test(R, 1)}
    json.dump(out, open(OUT, "w"), indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
