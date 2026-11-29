"""How much of a simulator item comparison is seed noise (rules audit row 1, 2026-11-29: the fixed 2% MARGIN).

Every check in research/breakpoints (upgrade_timing, converter_timing, recheck_opens) calls an item better when its
relative gain (upgrade_timing.rel) is >= MARGIN at one seed. Here each recheck_opens entry is replayed at SEEDS seeds
(600 trials each, both builds on the same drawn fights), without and with the augment, to measure the spread of rel
between seeds. Writes research/breakpoints/seed_noise.jsonl (one row per entry: rel per seed) and prints the spread.
    UT_SCORE=role python3 research/breakpoints/seed_noise.py [--procs 4] [--seeds 7,8,9,10]
Estimated (simulator).
"""
import json, os, sys, statistics as st
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
import upgrade_timing as ut
import recheck_opens as ro
HERE = os.path.dirname(os.path.abspath(__file__))
ut.TRIALS = 600  # the single-seed runs the old MARGIN judged
SEEDS = [int(x) for x in (sys.argv[sys.argv.index("--seeds") + 1] if "--seeds" in sys.argv else "7,8,9,10").split(",")]


def job(r):
    cid, name = ro.CHAMP[r["champ"]]
    boots, path = ro.path_of(cid)
    s = r["slot"]
    base, state = boots + path[: s - 1], ut.STATE[s]
    out = {"aug": r["aug"], "champ": r["champ"], "item": r["item"], "vs": r["vs"], "slot": s, "none": [], "with": []}
    for seed in SEEDS:
        ut.SEED = seed
        out["none"].append(ut.rel1(name, base, r["item"], r["vs"], state))
        out["with"].append(ut.rel1(name, base, r["item"], r["vs"], state, ro.AKEY[int(r["aug"])]))
    return out


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    src = [json.loads(l) for l in open(os.path.join(HERE, "recheck_opens.jsonl"))]
    src = [r for r in src if not r.get("skip") and r.get("none") is not None]
    rows = []
    with open(os.path.join(HERE, "seed_noise.jsonl"), "w") as fh, Pool(procs) as p:
        for i, r in enumerate(p.imap_unordered(job, src)):
            rows.append(r); fh.write(json.dumps(r) + "\n"); fh.flush()
            if i % 50 == 0: print(f"{i + 1}/{len(src)}", file=sys.stderr, flush=True)
    sds = [st.stdev(v) for r in rows for k in ("none", "with") for v in [r[k]] if None not in v]
    print(f"{len(sds)} comparisons, sd of rel between seeds: median {st.median(sds):.2f}, "
          f"p90 {sorted(sds)[int(.9 * len(sds))]:.2f}, max {max(sds):.2f} (points of %)")
