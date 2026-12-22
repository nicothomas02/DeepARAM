#!/usr/bin/env python3
"""What does a headliner's payout make better? True Damage drops stat anvils and Debonair / Space Groove pay gold, but
match data never says which headliner ran. The Stats augments hand out the same anvils and Donation the same kind of
gold, so the augments that win more than usual next to them are the ones those headliners should lift.

    python3 research/synergy-scan/anvil_proxy.py raw_old.json raw_new.json old new
"""
import os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import NOT_PICKS, lifts, load, pool

r0, r1, v0, v1 = sys.argv[1:5]
names = {int(k): v for k, v in load(os.path.join(ROOT, "web/src/data/augment-names.json")).items()}
tabs = [lifts(load(r), load(os.path.join(ROOT, f"data/cn/augment_perf/{v}.json")), 300) for r, v in ((r0, v0), (r1, v1))]
for label, givers in (("stat anvils", (1404, 1403, 1402)), ("gold", (1384,))):
    out = []
    for q in {x for t in tabs for k in t for x in k} - set(givers) - NOT_PICKS:
        got = []
        for t in tabs:
            rows = [r for g in givers for r in t.get((min(g, q), max(g, q)), {}).values()]
            if len(rows) >= 4: got.append((*pool(rows)[:2], sum(r[2] for r in rows)))
        if len(got) < 2: continue
        w = [s ** -2 for _, s, _ in got]
        mean = sum(m * x for (m, _, _), x in zip(got, w)) / sum(w)
        out.append((mean, 1.96 * sum(w) ** -0.5, got[0][0], got[1][0], got[0][2] + got[1][2], q))
    out.sort(reverse=True)
    show = lambda o: f"{o[0]:+.1f}±{o[1]:.1f} ({o[2]:+.1f}/{o[3]:+.1f}) {o[4] // 1000}k {names.get(o[5])}"
    print(f"== {label}: {len(out)} partners"); print("\n".join(map(show, out[:16]))); print("..."); print("\n".join(map(show, out[-8:])))
    if label != "gold": print("converters:", [show(o) for o in out if names.get(o[5]) in ("ADAPt", "escAPADe", "Goliath", "Celestial Body", "Gift of the Drowned", "Big Brain", "One Hit Wonder", "Protein Shake")])
