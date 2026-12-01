#!/usr/bin/env python3
"""Run ceiling.py for every champion (or one shard of them) with every playstyle, for the site's Fun builds tab and
the champion pages' More playstyles card. The Fun builds workflow (.github/workflows/fun-builds.yml) splits the
champions across jobs; build_data.py turns the outputs into web/src/data/fun-builds.json.

    python3 research/fun-builds/batch.py --shard 0 --shards 24 --out OUT [--champs Yunara,Akshan]
"""
import argparse, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ceiling as C

# Enchanter is left out: support augments (Group Hug, Enchanting Butterflies) aren't modeled, and damage per second
# can't rank a build whose job is healing allies.
STYLES = "ap,onhit,crit,lethality,fighter,tank"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--shards", type=int, default=1)
    ap.add_argument("--out", required=True)
    ap.add_argument("--champs", default="")
    a = ap.parse_args()
    champs = a.champs.split(",") if a.champs else sorted(n for n in C.CHAMPS if n in C.CID)
    mine = champs[a.shard::a.shards]
    os.makedirs(a.out, exist_ok=True)
    for n in mine:
        if os.path.exists(os.path.join(a.out, f"{n}.json")): continue
        print(f"== {n}", flush=True)
        with open(os.path.join(a.out, f"{n}.log"), "w") as log:
            r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "ceiling.py"), n,
                                "--no-screen", "--styles", STYLES, "--out", a.out], stdout=log, stderr=subprocess.STDOUT)
        if r.returncode: print(f"   failed ({r.returncode}), see {n}.log", flush=True)


if __name__ == "__main__":
    main()
