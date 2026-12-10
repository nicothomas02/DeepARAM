#!/usr/bin/env python3
"""Build data/minion_cs.json: how many minions each champion kills a minute in real Mayhem games. The simulator's
`stacks_from_cs` model key turns these into the kill stacks a champion has by a fight's game minute (Nasus Q, Sion's
Health; README.md "Minion waves"); takedowns a minute come from champions.json takedowns_pm.

Inputs (aggregates only, never a game or a player):
  research/minion-waves/minion_stats.json   per champion id: median minions killed a minute (n >= 15 players), from
                                            research/minion-waves/minion_stats.py run on the PC app's archive

    python3 simulator/tools/build_minion_cs.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
STATS = os.path.join(ROOT, "research", "minion-waves", "minion_stats.json")
CHAMPIONS = os.path.join(HERE, "..", "data", "champions.json")
OUT = os.path.join(HERE, "..", "data", "minion_cs.json")


def main():
    stats = json.load(open(STATS))
    names = {str(c["champion_id"]): c["id"] for c in json.load(open(CHAMPIONS))["champions"]}
    champs = {}
    for cid, v in sorted(stats["champ_cs_per_min"].items(), key=lambda kv: names.get(kv[0], "")):
        name = names.get(cid)
        if not name:
            continue
        champs[name] = {"n": v["n"], "cs_pm": v["median"]}
    out = {
        "_note": "Minions killed a minute (median over players, n >= 15) per champion in "
                 f"{stats['games']} archived Mayhem games, built by tools/build_minion_cs.py from aggregates. "
                 "Do not edit by hand.",
        "games": stats["games"],
        "all": {"cs_pm": stats["player_cs_per_min"]["median"]},
        "champions": champs,
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print(f"wrote {len(champs)} champions to {os.path.relpath(OUT)}")


if __name__ == "__main__":
    main()
