#!/usr/bin/env python3
"""Champion pair check: where the simulator and past games disagree about one champion's augments and items, alone
and in the pairs real players combine (Nico 2026-12-04: "test each champion one at a time with all their augments
and items", starting with his most-played champions).

build_sweep.py already adds each augment and item one at a time to every champion's usual build every night; what it
can't see is an interaction that needs two things together (The Boom and the Bass on Runaan's bolts) or a mechanic the
simulator doesn't know. This replays the owner's archived games (archive_check.replay, aggregates only) and, for each
champion asked for:

  1. the gap between the simulated and real team damage share for the players who held each augment, item and
     co-held pair (augment + item, augment + augment), measured against the champion's other players (so the
     champion's own overall gap, a calibration question, cancels out);
  2. flags an object or pair whose excess gap clears both MIN_GAP points and 2 standard errors;
  3. for each flagged pair, the simulator's own interaction: damage with both, minus each alone, on the champion's
     most common real items (0 = the two just add up).

Writes a JSON and a Markdown report of aggregates (never a game or a player).

    python3 simulator/tools/champion_pairs.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE --champs Yunara,Zeri,... --out report
"""
import argparse
import collections
import itertools
import json
import os
import statistics as st
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SIM_DIR = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import archive_check  # noqa: E402

MIN_N = 10
MIN_GAP = 2.0  # points of team damage share


def stats(v):
    if len(v) < 2:
        return None
    return st.mean(v), st.stdev(v) / len(v) ** 0.5


def sim_damage(sim, champ, items, augs, trials):
    cmd = [sim, "--champ", champ, "--items", ",".join(items), "--set", "level=18,team_size=5", "--trials", str(trials),
           "--seed", "7", "--json"]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM_DIR)
    try:
        return json.loads(r.stdout)["builds"][0]["summary"]["damage_per_fight"]
    except (ValueError, KeyError, IndexError):
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--champs", required=True, help="simulator champion ids, comma-separated, in report order")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--sim-trials", type=int, default=200)
    ap.add_argument("--sim", default=os.path.join(SIM_DIR, "mayhem_sim"))
    ap.add_argument("--out", required=True, help="report path without extension")
    a = ap.parse_args()
    champs = a.champs.split(",")

    augs_data = json.load(open(os.path.join(SIM_DIR, "data", "augments.json")))["augments"]
    aug_key = {v["id"]: k for k, v in augs_data.items() if "id" in v}
    aug_name = {k: v.get("name", k) for k, v in augs_data.items()}
    items_data = json.load(open(os.path.join(SIM_DIR, "data", "items.json")))["items"]
    item_name = {k: v.get("name", k) for k, v in items_data.items()}
    held_augs = {(p["game"], p["champion_id"]): [aug_key[x] for x in p.get("augments") or [] if x in aug_key]
                 for p in json.load(open(a.players))}

    rows, *_ = archive_check.replay(a.players, a.damage, a.trials, [], [], a.sim)
    by_champ = collections.defaultdict(list)
    for r in rows:
        if r["c"] in champs:
            by_champ[r["c"]].append(r)

    report = {}
    for c in champs:
        rs = by_champ.get(c, [])
        if len(rs) < MIN_N:
            report[c] = {"players": len(rs), "flags": []}
            continue
        objs = collections.defaultdict(set)  # object or pair -> row indexes holding it
        item_count = collections.Counter()
        for i, r in enumerate(rs):
            augs = sorted(set(held_augs.get(tuple(r["key"]), [])))
            items = sorted(set(r["items"]))
            item_count.update(items)
            own = [("aug", x) for x in augs] + [("item", x) for x in items]
            for o in own:
                objs[(o,)].add(i)
            for x, y in itertools.combinations(own, 2):
                if x[0] == "aug" or y[0] == "aug":  # pairs with at least one augment
                    objs[(x, y)].add(i)
        gaps = [100 * (r["sim"] - r["real"]) for r in rs]
        flags = []
        for key, idx in objs.items():
            if len(idx) < MIN_N or len(rs) - len(idx) < MIN_N:
                continue
            hold, rest = stats([gaps[i] for i in idx]), stats([gaps[i] for i in range(len(rs)) if i not in idx])
            if not hold or not rest:
                continue
            excess, se = hold[0] - rest[0], (hold[1] ** 2 + rest[1] ** 2) ** 0.5
            if abs(excess) >= MIN_GAP and abs(excess) >= 2 * se:
                flags.append({"what": [list(o) for o in key], "players": len(idx), "excess": round(excess, 2), "se": round(se, 2)})
        # A pair only adds news beyond its parts when it clears its own parts' excess.
        single = {tuple(f["what"][0]): f["excess"] for f in flags if len(f["what"]) == 1}
        for f in flags:
            if len(f["what"]) == 2:
                f["beyond_parts"] = round(f["excess"] - sum(single.get(tuple(o), 0.0) for o in f["what"]), 2)
        flags.sort(key=lambda f: -abs(f.get("beyond_parts", f["excess"])))
        base_items = [k for k, _ in item_count.most_common(8)]
        for f in [f for f in flags if len(f["what"]) == 2][:8]:
            augs = [o[1] for o in f["what"] if o[0] == "aug"]
            pair_items = [o[1] for o in f["what"] if o[0] == "item"]
            base = [k for k in base_items if k not in pair_items][:5 - len(pair_items)]
            first, second = f["what"]

            def build(with_first, with_second):
                its, ags = list(base), []
                for o, on in ((first, with_first), (second, with_second)):
                    if on:
                        (its if o[0] == "item" else ags).append(o[1])
                return its, ags
            d = {k: sim_damage(a.sim, c, *build(*k), a.sim_trials) for k in ((False, False), (True, False), (False, True), (True, True))}
            if all(v for v in d.values()):
                f["sim_interaction_pct"] = round(100 * (d[(True, True)] - d[(True, False)] - d[(False, True)] + d[(False, False)])
                                                 / d[(False, False)], 1)
        report[c] = {"players": len(rs), "champion_gap": round(st.mean(gaps), 2), "flags": flags[:15]}

    with open(a.out + ".json", "w") as f:
        json.dump({"note": __doc__.strip().split("\n\n")[0], "min_players": MIN_N, "min_gap": MIN_GAP, "champions": report}, f, indent=1)

    def label(o):
        return (aug_name if o[0] == "aug" else item_name).get(o[1], o[1])
    lines = ["# Champion pair check", "", "Excess gap: simulated minus real team damage share (points) for players holding it, "
             "compared with the champion's other players. Positive = the simulator overrates it on this champion.", ""]
    for c in champs:
        r = report[c]
        lines.append(f"## {c} ({r['players']} players, champion gap {r.get('champion_gap', 'n/a')})")
        if not r["flags"]:
            lines.append("- nothing clears the bar")
        for fl in r["flags"]:
            what = " + ".join(label(o) for o in fl["what"])
            extra = ""
            if "beyond_parts" in fl:
                extra += f", beyond its parts {fl['beyond_parts']:+.1f}"
            if "sim_interaction_pct" in fl:
                extra += f", simulator interaction {fl['sim_interaction_pct']:+.1f}%"
            lines.append(f"- {what}: {fl['excess']:+.1f} ± {fl['se']:.1f} ({fl['players']} players{extra})")
        lines.append("")
    with open(a.out + ".md", "w") as f:
        f.write("\n".join(lines))
    print("\n".join(lines[:60]))


if __name__ == "__main__":
    main()
