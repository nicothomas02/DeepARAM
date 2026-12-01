#!/usr/bin/env python3
"""Whole-game check (Nico 2026-11-30: score builds over a whole game's fights, level 6 to 18 with partial items, and
"consider likelihood of game ending before or after full build"). Replays the archived games (archive_check.py) at
each game stage, with every player holding only their first k finished items at the level players usually have
then, and blends each player's simulated team share by how much of a game's damage is dealt at that stage. The real
share is the whole game's, so this asks: does a game-length-weighted simulation match real damage better than one
level 18 fight with final items?

Stage weights come from the archive (research/game-stage): share of all damage dealt by players holding k finished
legendaries, and the median level at k items. Games that last longer because winners don't end (14% of games had
both nexus turrets down for 3+ minutes) are part of those shares, so the weights already carry them.

Private input, aggregates out (like archive_check.py).

    python3 simulator/tools/stage_check.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE [--trials 40] [--out stage-check.json]
"""
import argparse
import json
import os
import statistics as st
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from archive_check import replay  # noqa: E402
from real_builds import spearman  # noqa: E402

# finished legendaries held -> (median level, share of game damage dealt at that stage); 0 items folded into 1.
# Augments held at that level: one at the start, then at levels 7, 11 and 15 (research/mayhem-wiki).
STAGES = {1: (7, 0.271), 2: (10, 0.236), 3: (12, 0.204), 4: (14, 0.150), 5: (16, 0.120), 6: (18, 0.020)}


def scores(rows):
    by_c = defaultdict(list)
    for r in rows:
        by_c[r["c"]].append(r)
    champ = {c: (st.mean(r["sim"] for r in v), st.mean(r["real"] for r in v)) for c, v in by_c.items() if len(v) >= 12}
    return {"players": len(rows),
            "spearman": round(spearman([r["sim"] for r in rows], [r["real"] for r in rows]), 3),
            "mae_points": round(100 * st.mean(abs(r["sim"] - r["real"]) for r in rows), 2),
            "champion_spearman": round(spearman([v[0] for v in champ.values()], [v[1] for v in champ.values()]), 3),
            "champion_mae_points": round(100 * st.mean(abs(a - b) for a, b in champ.values()), 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--trials", default="40")
    ap.add_argument("--out")
    a = ap.parse_args()
    full, _, _, _ = replay(a.players, a.damage, a.trials)
    out = {"level18_final_items": scores(full), "stages": {}}
    blend = defaultdict(float)
    real = {}
    meta = {}
    for k, (level, w) in STAGES.items():
        augs = 1 + sum(level >= x for x in (7, 11, 15))
        rows, _, _, _ = replay(a.players, a.damage, a.trials, ["--set", f"level={level},enemy_level={level}"], upto=k, augs_upto=augs)
        out["stages"][k] = {"level": level, "augments": augs, "weight": w, **scores(rows)}
        for r in rows:
            blend[r["key"]] += w * r["sim"]
            real[r["key"]] = r["real"]
            meta[r["key"]] = r["c"]
        print(k, out["stages"][k], flush=True)
    total = sum(w for _, w in STAGES.values())
    mixed = [{"c": meta[key], "sim": v / total, "real": real[key]} for key, v in blend.items()]
    out["whole_game"] = scores(mixed)
    print(json.dumps({k: out[k] for k in ("level18_final_items", "whole_game")}))
    if a.out:
        json.dump(out, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
