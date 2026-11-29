"""Export the two inputs damage_types.py reads, straight from DeepARAM-PC's archive (2026-11-29).

archive-damage.json: {game, patch, champion_id, physical, magic, true} per player (damage dealt to champions),
archive-players.json: {game, champion_id, items_in_order} per player (legendary items, first purchase, in buy order).
All ten players per game, no names; remakes are skipped as in item_slots.py. Nothing is downloaded.

    python data/estimates/archive_damage_export.py <games dir> <timelines dir> <out dir>
    python data/estimates/damage_types.py <out dir>/archive-damage.json <out dir>/archive-players.json
"""
from __future__ import annotations

import glob
import gzip
import json
import os
import sys

from item_slots import REMAKE_SECONDS, legendaries, norm


def main(games, timelines, out):
    legend = legendaries()
    dmg, players = [], []
    for path in sorted(glob.glob(os.path.join(games, "*.json.gz"))):
        with gzip.open(path, "rt", encoding="utf-8") as f:
            g = json.load(f)
        dur = g.get("gameDuration") or 0
        dur = dur / 1000 if dur > 10_000 else dur
        if dur < REMAKE_SECONDS:
            continue
        game = g.get("gameId") or os.path.basename(path).split(".")[0]
        patch = ".".join(str(g.get("gameVersion", "")).split(".")[:2])
        for p in g.get("participants") or []:
            s = p.get("stats") or {}
            dmg.append({"game": game, "patch": patch, "champion_id": p.get("championId"),
                        "physical": s.get("physicalDamageDealtToChampions") or 0,
                        "magic": s.get("magicDamageDealtToChampions") or 0,
                        "true": s.get("trueDamageDealtToChampions") or 0})
        try:
            with gzip.open(os.path.join(timelines, os.path.basename(path)), "rt", encoding="utf-8") as f:
                tl = json.load(f)
        except (OSError, ValueError):
            continue
        events = sorted((e for fr in tl.get("frames") or [] for e in fr.get("events") or []
                         if e.get("type") == "ITEM_PURCHASED"), key=lambda e: e.get("timestamp") or 0)
        for p in g.get("participants") or []:
            seen = []
            for e in events:
                if e.get("participantId") == p["participantId"]:
                    i = norm(e.get("itemId"))
                    if i in legend and i not in seen:
                        seen.append(i)
            players.append({"game": game, "champion_id": p.get("championId"), "items_in_order": seen})
    os.makedirs(out, exist_ok=True)
    for name, rows in (("archive-damage.json", dmg), ("archive-players.json", players)):
        with open(os.path.join(out, name), "w", encoding="utf-8") as f:
            json.dump(rows, f)
    print(f"{len(dmg)} damage rows, {len(players)} player rows -> {out}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
