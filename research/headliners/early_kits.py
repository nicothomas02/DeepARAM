#!/usr/bin/env python3
"""Champion kits at an early level for start-item sims (estimated).

The simulator's champions.json holds every ability at its level-18 rank (5/5/5/3). For level-3/4 fights that
overstates flat ability damage and so understates what starting items add. This wrapper runs the normal
builder with low ranks (default Q2 W1 E1 R1 = level 4 with Q first; the ult is kept at rank 1 but the sims
run with r_ready_chance=0 below level 6) into a separate game-data folder, next to copies of the live
items/augments files, for `mayhem_sim --game-data DIR`.

    python3 research/headliners/early_kits.py OUT_DIR [--ranks Q=2,W=1,E=1,R=1] [--level 4] [--only A,B]
"""
import os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SIMDIR = os.path.join(HERE, "..", "..", "simulator")
sys.path.insert(0, os.path.join(SIMDIR, "tools"))


def main():
    args = sys.argv[1:]
    out = args.pop(0)
    ranks, level, only = "Q=2,W=1,E=1,R=1", 4, ""
    while args:
        k = args.pop(0)
        if k == "--ranks": ranks = args.pop(0)
        elif k == "--level": level = int(args.pop(0))
        elif k == "--only": only = args.pop(0)
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(os.path.join(SIMDIR, "data")):
        p = os.path.join(SIMDIR, "data", f)
        if os.path.isfile(p) and f != "champions.json":
            shutil.copy(p, out)
    sys.argv = ["build_champion_pool.py", "--out", os.path.join(out, "champions.json")] + (["--only", only] if only else [])
    import build_champion_pool as B
    B.RANKS = {s: int(v) for s, v in (x.split("=") for x in ranks.split(","))}
    B.level18_ranks = lambda spell_objs: {}
    B.LEVEL = level
    B.main()


if __name__ == "__main__":
    main()
