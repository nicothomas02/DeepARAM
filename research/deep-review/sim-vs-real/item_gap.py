#!/usr/bin/env python3
"""Does the simulator rate an item's holders right? (realism factors, Nico 2026-11-29)

Replays the archived Mayhem games (simulator/tools/archive_check.py) and, within each champion, compares the
simulated-minus-real share of team damage of the item's holders with that of the champion's other players. The
simulator sees each player's own items and the enemy team, so if it models the item the way players really use it
the two gaps match (difference ~0). A positive difference: the simulator overrates what the item does for its
holders. Each --set run is one setting of the simulator (e.g. "stasis_hp=0.3"), "-" is the current rules.

Writes AGGREGATES ONLY:
    python3 research/deep-review/sim-vs-real/item_gap.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE --item zhonyas \
        --set - --set "realistic=0" --out zhonya-gap.json
"""
import argparse
import json
import math
import os
import random
import statistics as st
import sys
from collections import defaultdict

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "simulator", "tools"))
from archive_check import replay  # noqa: E402

MIN_EACH = 5   # holders and non-holders a champion needs to count


def holder_gap(rows, item, rng, boot=400):
    by = defaultdict(lambda: ([], []))
    for r in rows:
        by[r["c"]][0 if item in r["items"] else 1].append(r["sim"] - r["real"])

    def est(groups):
        num = den = 0.0
        for h, o in groups:
            w = min(len(h), len(o))
            num += w * (st.mean(h) - st.mean(o))
            den += w
        return num / den if den else float("nan")
    groups = [(h, o) for h, o in by.values() if len(h) >= MIN_EACH and len(o) >= MIN_EACH]
    point = est(groups)
    bs = sorted(est([([rng.choice(h) for _ in h], [rng.choice(o) for _ in o]) for h, o in groups]) for _ in range(boot))
    holders = sum(len(h) for h, _ in groups)
    return {"champions": len(groups), "holders": holders, "diff_points": round(100 * point, 2),
            "diff_90": [round(100 * bs[int(0.05 * boot)], 2), round(100 * bs[int(0.95 * boot) - 1], 2)]}


def holder_deaths(rows, item, field):
    """Simulated fights lost (1 - survival) by the item's holders against the champion's other players, within
    each champion: holders' rate / others' rate - 1, weighted like holder_gap."""
    by = defaultdict(lambda: ([], []))
    for r in rows:
        if r.get(field) is not None:
            by[r["c"]][0 if item in r["items"] else 1].append(1 - r[field])
    num = den = 0.0
    for h, o in by.values():
        if len(h) >= MIN_EACH and len(o) >= MIN_EACH and st.mean(o) > 0:
            w = min(len(h), len(o))
            num += w * st.mean(h)
            den += w * st.mean(o)
    return round(100 * (num / den - 1), 1) if den else None


def overall(rows):
    by = defaultdict(list)
    for r in rows:
        by[r["c"]].append(r)
    champ = [abs(st.mean(x["sim"] for x in v) - st.mean(x["real"] for x in v)) for v in by.values() if len(v) >= 12]
    return {"mae_points": round(100 * st.mean(abs(r["sim"] - r["real"]) for r in rows), 3),
            "champion_mae_points": round(100 * st.mean(champ), 3)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--item", required=True, action="append", help="item key(s), e.g. zhonyas")
    ap.add_argument("--set", action="append", default=[], help='"-" or "key=value[,key=value]"')
    ap.add_argument("--trials", default="60")
    ap.add_argument("--out")
    a = ap.parse_args()
    out = {"note": "holder gap minus other players' gap, same champion, points of team damage share; aggregates only",
           "runs": {}}
    for s in a.set or ["-"]:
        extra = [] if s == "-" else [x for kv in s.split(",") for x in ("--set", kv)]
        rows, games, errors, _ = replay(a.players, a.damage, a.trials, extra)
        res = {"games": games, "errors": errors, **overall(rows)}
        for it in a.item:
            res[it] = holder_gap(rows, it, random.Random(7))
            res[it]["deaths_vs_others_pct"] = holder_deaths(rows, it, "survival")
            res[it]["team_deaths_vs_others_pct"] = holder_deaths(rows, it, "team_survival")
        out["runs"][s] = res
        print(s, json.dumps(res), flush=True)
    if a.out:
        json.dump(out, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
