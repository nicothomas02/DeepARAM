#!/usr/bin/env python3
"""Does the simulator's Destiny gain (sim_value.py) agree with real games? Within each champion that real players
make 2+ Weapons with, compare items pairwise: does the item with the bigger sim gain also have the bigger real
Weapon win rate (AramHex) and the bigger Destiny-only edge (Weapon win rate minus the item's general win rate on that
champion)? Weighted by the smaller pair's games. Aggregates only."""
import json, os, sys, math, itertools
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
f = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "sim_value_T20_N4.json")
res = json.load(open(f))
v = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
L = lambda n: json.load(open(os.path.join(R, f"data/aramhex/patches/{v}/{n}.json")))
des, gen = L("destiny"), L("items")
by = {}
for c, i, n, kind, g in res:
    k = des[str(c)]["items"][str(i)][1]
    gi = gen.get(str(c), {}).get("items", {}).get(str(i))
    by.setdefault(c, []).append((i, n, k / n, g, (k / n - gi[1] / gi[0]) if gi and gi[0] >= 200 else None))
for label, idx in (("Weapon win rate", 2), ("Destiny-only edge", 4)):
    agree = tot = 0.0
    pairs = 0; hits = []
    for c, rows in by.items():
        for a, b in itertools.combinations(rows, 2):
            if a[idx] is None or b[idx] is None or a[3] == b[3]:
                continue
            w = min(a[1], b[1])
            # only pairs where the real gap is beyond noise (2 SE)
            se = math.sqrt(0.25 / a[1] + 0.25 / b[1])
            if abs(a[idx] - b[idx]) < 2 * se:
                continue
            tot += w; pairs += 1
            ok = (a[3] > b[3]) == (a[idx] > b[idx]); agree += w * ok; hits.append(ok)
    print(f"{label:20} {pairs:3d} clear pairs within champion: sim picks the real winner {100*agree/tot if tot else float('nan'):.0f}% (game-weighted), {sum(hits)}/{len(hits)} unweighted")
