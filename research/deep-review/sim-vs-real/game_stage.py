#!/usr/bin/env python3
"""Game stage: does replaying each archived game over its stages match real games better than one fight at level 18
with every item? (realism factors: buy timing and levels, Nico 2026-11-29)

A real game's share of team damage adds up every fight from the first to the last. The archive check replays one
fight with each player's final items at level 18. Here each game is replayed at several stages: every player with
the first k finished items they bought, at the level that stage is assumed to come at, with the augments picked by
then (Mayhem offers them at levels 3, 7, 11 and 15, wiki). A player's game share is their damage per second summed
over the stages divided by their team's (stages weighted equally in time). STAGES are ESTIMATES: the archive has no
levels or timestamps.

Writes AGGREGATES ONLY:
    python3 research/deep-review/sim-vs-real/game_stage.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE [--out game-stage.json]
"""
import argparse
import json
import os
import statistics as st
import sys
from collections import defaultdict

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "simulator", "tools"))
from archive_check import replay  # noqa: E402

# (finished items, level): ESTIMATED. Mayhem starts at level 3 with 60% more experience (wiki).
STAGES = [(1, 7), (2, 10), (3, 12), (4, 14), (5, 16), (6, 18)]


def augs_at(level):
    return sum(1 for l in (3, 7, 11, 15) if level >= l)


def errors(share, rows):
    by = defaultdict(list)
    for k, s in share.items():
        by[rows[k]["c"]].append((s, rows[k]["real"]))
    per = [abs(s - r) for v in by.values() for s, r in v]
    champ = {c: st.mean(s for s, _ in v) - st.mean(r for _, r in v) for c, v in by.items() if len(v) >= 12}
    return {"mae_points": round(100 * st.mean(per), 3), "champion_mae_points": round(100 * st.mean(abs(x) for x in champ.values()), 3),
            "players": len(per)}, champ


def team_shares(stage_rows):
    """Each player's share of their team's damage per second summed over the stages."""
    num, den = defaultdict(float), defaultdict(float)
    for rows in stage_rows:
        teams = defaultdict(list)
        for k, r in rows.items():
            teams[(k[0], tuple(sorted(r["foes"])))].append(k)
        for t, ks in teams.items():
            tot = sum(rows[k]["dps"] or 0 for k in ks)
            for k in ks:
                num[k] += rows[k]["dps"] or 0
                den[k] += tot
    return {k: num[k] / den[k] for k in num if den[k] > 0}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--out")
    a = ap.parse_args()
    full_rows, *_ = replay(a.players, a.damage, a.trials)
    full = {r["key"]: r for r in full_rows}
    stage_rows = []
    for items, level in STAGES:
        rows, games, errs, _ = replay(a.players, a.damage, a.trials, ["--set", f"level={level}"], upto=items, augs_upto=augs_at(level))
        stage_rows.append({r["key"]: r for r in rows if r["key"] in full})
        print(f"stage {items} items, level {level}: {games} games, {errs} errors", file=sys.stderr, flush=True)
    keys = set(full).intersection(*stage_rows)
    one = team_shares([{k: full[k] for k in keys}])
    staged = team_shares([{k: s[k] for k in keys} for s in stage_rows])
    e1, c1 = errors(one, full)
    e2, c2 = errors(staged, full)
    moved = sorted(((c, round(100 * c1[c], 1), round(100 * c2[c], 1)) for c in c1), key=lambda x: -abs(x[1]))[:15]
    out = {"stages": STAGES, "note": "share of team damage per second summed over stages; aggregates only",
           "level18_full_items": e1, "staged": e2, "largest_champion_gaps": [{"champion": c, "level18": x, "staged": y} for c, x, y in moved]}
    print(json.dumps(out, indent=1))
    if a.out:
        json.dump(out, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
