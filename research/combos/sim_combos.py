#!/usr/bin/env python3
"""Each champion's ability cast order, picked by the simulator instead of written by hand (Nico 2026-11-30: remove the
champion-specific rules; simulator/data/combos.json held 173 hand-written combos from guide sites).

For every champion, with its most popular build (the simulator's own default), each of the 24 orders of Q, W, E and R
is fought against the default enemy team (4 seeds x TRIALS fights, mean damage per second) and compared with the
generic order (combo_order=0: R when it's up, then the rest by damage per cast). An order is kept only when it beats
the generic one past the simNoise bar (gain >= max(1%, 2 x its seed noise)) twice: in the 4 seeds it was picked on
and again in 4 fresh seeds (picking the best of 24 on the same seeds would keep noise). Everyone else casts by the
generic order.

Writes research/combos/sim_combos.json (all rows) and, with --write, simulator/data/combos.json (the kept orders).
    python3 research/combos/sim_combos.py [--trials 300] [--write]
"""
import argparse
import concurrent.futures as cf
import itertools
import json
import math
import os
import statistics as st
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.join(HERE, "..", "..", "simulator")
BIN = os.path.join(SIM, "mayhem_sim")
ap = argparse.ArgumentParser()
ap.add_argument("--trials", type=int, default=300)
ap.add_argument("--write", action="store_true")
ap.add_argument("--champs", default="")
A = ap.parse_args()
PERMS = ["".join(p) for p in itertools.permutations("QWER")]
PICK_SEEDS, CHECK_SEEDS = (1, 2, 3, 4), (5, 6, 7, 8)


def run(args):
    out = subprocess.run([BIN, *args, "--trials", str(A.trials), "--json", "--threads", "1"], capture_output=True, text=True, cwd=SIM)
    return json.loads(out.stdout)


def dps(champ, build, seed, combo):
    args = ["--champ", champ, "--items", ",".join(build["items"]), "--seed", str(seed)]
    if build["augments"]:
        args += ["--augs", ",".join(build["augments"])]
    args += ["--set", "combo_order=0"] if combo is None else ["--combo", combo]
    return run(args)["builds"][0]["summary"]["mean_dps"]


def gain(champ, build, combo, seeds, pool):
    """Mean gain % over the generic order across seeds, and its standard error (paired by seed)."""
    base = list(pool.map(lambda s: dps(champ, build, s, None), seeds))
    mine = list(pool.map(lambda s: dps(champ, build, s, combo), seeds))
    g = [100 * (m - b) / b if b > 0 else 0.0 for m, b in zip(mine, base)]
    return st.mean(g), (st.stdev(g) / math.sqrt(len(g)) if len(g) > 1 else 0.0)


def bar(se):
    return max(1.0, 2 * se)


def main():
    champs = [c["id"] for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]]
    if A.champs:
        champs = [c for c in champs if c in A.champs.split(",")]
    rows = {}
    with cf.ThreadPoolExecutor(max_workers=os.cpu_count()) as pool:
        for n, champ in enumerate(champs):
            build = run(["--champ", champ, "--allies", ""])["members"][0]["build"]
            base = {s: dps(champ, build, s, None) for s in PICK_SEEDS}
            jobs = {(p, s): pool.submit(dps, champ, build, s, p) for p in PERMS for s in PICK_SEEDS}
            scored = []
            for p in PERMS:
                g = [100 * (jobs[p, s].result() - base[s]) / base[s] if base[s] > 0 else 0.0 for s in PICK_SEEDS]
                scored.append((st.mean(g), st.stdev(g) / 2, p))
            best = max(scored)
            row = {"build": build, "best": best[2], "gain": round(best[0], 2), "se": round(best[1], 2),
                   "spread": round(max(x[0] for x in scored) - min(x[0] for x in scored), 2)}
            if best[0] >= bar(best[1]):
                g2, se2 = gain(champ, build, best[2], CHECK_SEEDS, pool)
                row.update({"check_gain": round(g2, 2), "check_se": round(se2, 2), "kept": g2 >= bar(se2)})
            else:
                row["kept"] = False
            rows[champ] = row
            print(f"{n + 1}/{len(champs)} {champ}: best {best[2]} {best[0]:+.1f}% (se {best[1]:.1f}) kept {row['kept']}", flush=True)
    out = {"about": __doc__.strip().split("\n\n")[0], "trials": A.trials, "pick_seeds": PICK_SEEDS, "check_seeds": CHECK_SEEDS,
           "kept": sum(r["kept"] for r in rows.values()), "champions": rows}
    json.dump(out, open(os.path.join(HERE, "sim_combos.json"), "w"), indent=1)
    if A.write:
        combos = {"_about": "Ability cast order per champion, picked by the simulator: an order is listed only where it "
                            "beats the generic order (R when up, then by damage per cast) past the noise bar in two "
                            "seed sets (research/combos/sim_combos.py). Everyone else casts by the generic order."}
        combos.update({c: r["best"] for c, r in rows.items() if r["kept"]})
        json.dump(combos, open(os.path.join(SIM, "data", "combos.json"), "w"), indent=1)
        print("wrote", len(combos) - 1, "combos")


if __name__ == "__main__":
    main()
