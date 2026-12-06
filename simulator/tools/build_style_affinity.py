#!/usr/bin/env python3
"""How strongly each item and augment is taken by one build style, pooled over every champion (Nico 2026-12-03,
deviation review: "augment value depends on the build path you're on"). The shared calibration reads it to take
build-style selection out of each option's real win-rate gap (tools/calibration.py, input "style").

Archive, all ten players of every lobby (correlational). A player's style is shares over crit, on-hit, lethality, AP,
fighter and tank: each finished legendary's styles split evenly. For each option, its holders' summed style shares
against what their champions' public style mix (AramHex item holders, latest patch) expects; shrunk toward 1 by SHRINK
expected holders. Options with fewer than MIN_HOLDERS holders are left out (they count as 1). Aggregates only.

    python3 simulator/tools/build_style_affinity.py ARCHIVE_PLAYERS.json [--out research/selection-bias/style-affinity.json]
"""
import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from calibration import STYLES, champion_styles, legendary_ids, style_of  # noqa: E402
from real_builds import load  # noqa: E402

SHRINK, MIN_HOLDERS = 20.0, 30


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--out", default=os.path.join(R, "research", "selection-bias", "style-affinity.json"))
    a = ap.parse_args()
    by_id, aug_by_id = load()
    legendary = legendary_ids()
    patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    mix = {cid: m for cid, (m, _) in champion_styles(patch).items()}
    obs, exp, holders = (collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter),
                         collections.Counter())
    used = 0
    for p in json.load(open(a.archive)):
        its = p.get("items_in_order") or []
        s = style_of(its, legendary)
        if s is None or p["champion_id"] not in mix:
            continue
        used += 1
        opts = {f"augment:{aug_by_id[x]}" for x in p.get("augments", []) if x in aug_by_id}
        opts |= {f"item:{by_id[i]}" for i in its if i in by_id and i % 10000 in legendary}
        for o in opts:
            holders[o] += 1
            for t, v in s.items():
                obs[o][t] += v
            for t, v in mix[p["champion_id"]].items():
                exp[o][t] += v
    aff = {}
    for o, e in exp.items():
        if holders[o] < MIN_HOLDERS:
            continue
        tot = sum(e.values())
        aff[o] = {t: round((obs[o][t] + SHRINK * e[t] / tot) / (e[t] + SHRINK * e[t] / tot), 3) for t in STYLES if e[t] > 0}
    out = {"about": "Build-style affinity of each option, pooled over champions (archive, aggregates only); "
                    "tools/build_style_affinity.py. 1 = taken by the styles its champions usually play.",
           "patch_mix": patch, "players": used, "shrink": SHRINK, "min_holders": MIN_HOLDERS, "styles": list(STYLES),
           "affinity": dict(sorted(aff.items()))}
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(out, open(a.out, "w"), indent=1)
    print(json.dumps({"players": used, "options": len(aff)}))


if __name__ == "__main__":
    main()
