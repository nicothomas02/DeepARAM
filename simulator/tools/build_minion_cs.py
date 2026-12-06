#!/usr/bin/env python3
"""Build data/minion_cs.json: how many minions each champion kills a minute, and its takedowns a minute, in real
Mayhem games. The simulator's `stacks_from_cs` model key turns these into the kill stacks a champion has by a fight's
game minute (Nasus Q, Sion's Health; README.md "Minion waves").

Inputs (aggregates only, never a game or a player):
  research/minion-waves/minion_stats.json   per champion id: median minions killed a minute (n >= 15 players), from
                                            research/minion-waves/minion_stats.py run on the PC app's archive
  research/headliners/takedown_rates.json   per champion: takedowns (kills + assists) a minute

    python3 simulator/tools/build_minion_cs.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
STATS = os.path.join(ROOT, "research", "minion-waves", "minion_stats.json")
TAKEDOWNS = os.path.join(ROOT, "research", "headliners", "takedown_rates.json")
CHAMPIONS = os.path.join(HERE, "..", "data", "champions.json")
OUT = os.path.join(HERE, "..", "data", "minion_cs.json")


def main():
    stats = json.load(open(STATS))
    td = json.load(open(TAKEDOWNS))
    names = {str(c["champion_id"]): c["id"] for c in json.load(open(CHAMPIONS))["champions"]}
    roles = td["roles"]
    all_td = sum(r["takedowns_pm"] * r["n"] for r in roles.values()) / sum(r["n"] for r in roles.values())
    champs = {}
    for cid, v in sorted(stats["champ_cs_per_min"].items(), key=lambda kv: names.get(kv[0], "")):
        name = names.get(cid)
        if not name:
            continue
        row = {"n": v["n"], "cs_pm": v["median"]}
        t = td["champions"].get(name)
        if t:
            row["takedowns_pm"] = t["takedowns_pm"]
        champs[name] = row
    out = {
        "_note": "Minions killed a minute (median over players, n >= 15) and takedowns a minute per champion in "
                 f"{stats['games']} archived Mayhem games, built by tools/build_minion_cs.py from aggregates. "
                 "Do not edit by hand.",
        "games": stats["games"],
        "all": {"cs_pm": stats["player_cs_per_min"]["median"], "takedowns_pm": round(all_td, 3)},
        "champions": champs,
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print(f"wrote {len(champs)} champions to {os.path.relpath(OUT)}")


if __name__ == "__main__":
    main()
