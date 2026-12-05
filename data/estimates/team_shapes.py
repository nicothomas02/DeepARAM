#!/usr/bin/env python3
"""Team shapes: how full teams built a certain way did in real games (website thread 2026-12-05, ask F).

No public source publishes five-champion results, so this reads the owner's game archive (DeepARAM-PC
archive/games, both teams of every game). A team's shape is three things the champion classes say
(champions/tags.json, first class and subclasses):
  - frontliners: Tanks (Vanguard, Warden) and Juggernauts, counted 0, 1 or 2+;
  - whether it has a Marksman;
  - whether it has a Controller (Enchanter or Catcher).
Finer keys (the five classes as a set: 357 kinds in 2,584 teams, none with 50 games) are too thin to say anything.

What it says and what it doesn't: "teams like this won X% of N games". Not causal: a shape that wins more may just
come with stronger champions. Every listed shape has at least MIN_GAMES team-games; its 95% range is written with it.
One team of every game holds the archive's owner; the share of owner teams per shape is written too, so a shape the
owner plays a lot can be read with that in mind.

Usage: python3 data/estimates/team_shapes.py <archive games dir>   (writes data/estimates/team_shapes.json)
"""

import collections
import glob
import gzip
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "team_shapes.json")
# Low-sample guard: at 100 team-games a win rate's 95% range is about ±10 points, the widest we list.
MIN_GAMES = 100
FRONT = {"Vanguard", "Warden", "Juggernaut"}
CONTROL = {"Enchanter", "Catcher"}


def shape(champs):
    front = sum(1 for c in champs if FRONT & set(c.get("subclasses", [])) or (c.get("classes") or [""])[0] == "Tank")
    return {
        "frontline": min(front, 2),
        "marksman": any((c.get("classes") or [""])[0] == "Marksman" for c in champs),
        "controller": any(CONTROL & set(c.get("subclasses", [])) for c in champs),
    }


def main(games_dir):
    tags = json.load(open(os.path.join(ROOT, "champions", "tags.json")))["champions"]
    by_id = {v["id"]: v for v in tags.values()}
    cells = collections.defaultdict(lambda: {"games": 0, "wins": 0, "owner": 0})
    games = teams = 0
    for f in sorted(glob.glob(os.path.join(games_dir, "*.json.gz"))):
        g = json.load(gzip.open(f))
        games += 1
        owner_pid = next((i["participantId"] for i in g.get("participantIdentities", []) if i.get("player", {}).get("puuid") == g.get("_ownerPuuid")), None)
        win = {t["teamId"]: t.get("win") in ("Win", True) for t in g["teams"]}
        for tid in (100, 200):
            members = [p for p in g["participants"] if p["teamId"] == tid]
            champs = [by_id.get(p["championId"]) for p in members]
            if len(champs) != 5 or None in champs:
                continue
            teams += 1
            s = shape(champs)
            key = (s["frontline"], s["marksman"], s["controller"])
            cell = cells[key]
            cell["games"] += 1
            cell["wins"] += win.get(tid, False)
            cell["owner"] += any(p["participantId"] == owner_pid for p in members)
    rows = []
    for (front, mm, ctrl), c in cells.items():
        if c["games"] < MIN_GAMES:
            continue
        p = c["wins"] / c["games"]
        rows.append(
            {
                "frontline": front,
                "marksman": mm,
                "controller": ctrl,
                "games": c["games"],
                "win_rate": round(p, 4),
                "range95": round(1.96 * math.sqrt(p * (1 - p) / c["games"]), 4),
                "owner_share": round(c["owner"] / c["games"], 3),
            }
        )
    rows.sort(key=lambda r: -r["win_rate"])
    out = {
        "source": "archive",
        "games": games,
        "teams": teams,
        "min_games": MIN_GAMES,
        "shapes_seen": len(cells),
        "listed_teams": sum(r["games"] for r in rows),
        "shapes": rows,
    }
    with open(OUT, "w") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")
    print(f"team_shapes: {games} games, {teams} teams, {len(rows)} of {len(cells)} shapes with {MIN_GAMES}+ games -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "deeparam-pc", "archive", "games"))
