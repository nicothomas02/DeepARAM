#!/usr/bin/env python3
"""Run ceiling.py for every champion (or one shard of them) with every playstyle, for the site's Fun builds tab and
the champion pages' More playstyles card. The Fun builds workflow (.github/workflows/fun-builds.yml) splits the
champions across jobs; build_data.py turns the outputs into web/src/data/fun-builds.json.

    python3 research/fun-builds/batch.py --shard 0 --shards 24 --out OUT [--champs Yunara,Akshan]
"""
import argparse, json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ceiling as C

# Enchanter is left out: support augments (Group Hug, Enchanting Butterflies) aren't modeled, and damage per second
# can't rank a build whose job is healing allies.
STYLES = "ap,onhit,crit,lethality,fighter,tank"
# Combo playstyles (research/augment-pairs, 2026-12-01): a champion's strongest augment pairs, worth clearly more together
# than the two alone in the simulator (rechecked on fresh seeds), each built around with ceiling.py's theme search.
PAIRS = os.path.join(C.ROOT, "research/augment-pairs/pairs.json")
COMBOS = 2            # combo playstyles per champion
COMBO_MIN = 0.10      # synergy lower bound (log value; about +10% value beyond the two alone)


def combo_themes(champ):
    """'a+b' themes for ceiling.py: the champion's strongest pairs whose synergy's lower bound (mean - 2 SE over fresh
    seeds) clears COMBO_MIN, both augments verified models or the pair a confirmed-mechanics rule, no augment reused.
    Both augments must be in the champion's live Mayhem pool: pairs.json may predate a patch that took one out (16.24
    dropped Dual Wield from Ivern, Purist - Caster from Kalista), and a playstyle can't use an augment it isn't offered."""
    if not os.path.exists(PAIRS): return []
    d = json.load(open(PAIRS))["champions"].get(champ)
    pool = set(C.POOL.get(str(C.CID.get(champ))) or [])
    out, used = [], set()
    for r in (d or {}).get("pairs", []):
        if r["lo"] < COMBO_MIN or (r["approx"] and "rule" not in r) or {r["a"], r["b"]} & used: continue
        if not {r["a"], r["b"]} <= pool: continue
        out.append(f"{r['a']}+{r['b']}"); used |= {r["a"], r["b"]}
        if len(out) == COMBOS: break
    return out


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
                                "--no-screen", "--styles", STYLES, "--themes", ",".join(combo_themes(n)), "--theme-common", "5", "--out", a.out], stdout=log, stderr=subprocess.STDOUT)
        if r.returncode: print(f"   failed ({r.returncode}), see {n}.log", flush=True)


if __name__ == "__main__":
    main()
