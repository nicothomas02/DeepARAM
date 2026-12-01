#!/usr/bin/env python3
"""How big are the fights in real Mayhem games? (Nico 2026-11-30: "For realistic simulator should we use combination of
5v5 and other skirmishes that occur most in games?")

Reads the owner's archived lobbies (DeepARAM-PC archive/: games/ and timelines/, gzip JSON, all ten players) and groups
champion kills into fights: a kill joins the running fight when it comes within GAP seconds of the fight's last kill
and within RADIUS units of where the fight has been. Everyone in a kill takes part in its fight: the killer, the
assisters, the victim, every champion that damaged the victim (victimDamageReceived) and every champion the victim
damaged (victimDamageDealt). A fight's size is how many of each team took part.

Fights with no kill aren't seen (pokes that end in a retreat), and a champion that fought without damaging anyone who
died isn't counted, so small fights and small sides are undercounted somewhat; the counts are a floor on fight size.

Writes AGGREGATES only (fight-sizes.json next to this file): the share of fights by size, and the share of
player-fights by (allies, enemies) seen from each player who took part, also weighted by fight duration. Never a game,
a player or a build.

    python3 research/fight-sizes/fight_sizes.py /path/to/DeepARAM-PC/archive [--gap 12] [--radius 2500]
"""
import argparse
import gzip
import json
import math
import os
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))


def load(path):
    with (gzip.open(path) if path.endswith(".gz") or open(path, "rb").read(2) == b"\x1f\x8b" else open(path, "rb")) as f:
        d = json.load(f)
    return d.get("info", d)


def fights_of(timeline, team_of, gap, radius):
    kills = [e for fr in timeline.get("frames", []) for e in fr.get("events", []) if e.get("type") == "CHAMPION_KILL"]
    kills.sort(key=lambda e: e.get("timestamp", 0))
    fights = []
    for e in kills:
        t = e.get("timestamp", 0) / 1000.0
        pos = e.get("position") or {}
        x, y = pos.get("x"), pos.get("y")
        who = {e.get("killerId"), e.get("victimId"), *(e.get("assistingParticipantIds") or [])}
        for part in e.get("victimDamageReceived") or []:
            if part.get("type") == "OTHER" or not part.get("participantId"):
                continue
            who.add(part["participantId"])
        for part in e.get("victimDamageDealt") or []:
            if part.get("participantId"):
                who.add(part["participantId"])
        who = {p for p in who if p in team_of}  # minions, turrets and monsters (killerId 0) left out
        f = fights[-1] if fights else None
        near = f is not None and t - f["end"] <= gap and (x is None or f["x"] is None or math.hypot(x - f["x"], y - f["y"]) <= radius)
        if near:
            f["who"] |= who
            f["end"] = t
            f["kills"] += 1
            if x is not None:
                n = f["kills"]
                f["x"] = f["x"] + (x - f["x"]) / n if f["x"] is not None else x
                f["y"] = f["y"] + (y - f["y"]) / n if f["y"] is not None else y
        else:
            fights.append({"start": t, "end": t, "kills": 1, "who": set(who), "x": x, "y": y})
    return fights


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--gap", type=float, default=12.0, help="seconds between kills of one fight")
    ap.add_argument("--radius", type=float, default=2500.0, help="game units from the fight's centre")
    ap.add_argument("--out", default=os.path.join(HERE, "fight-sizes.json"))
    a = ap.parse_args()
    gdir, tdir = os.path.join(a.archive, "games"), os.path.join(a.archive, "timelines")
    by_size, by_side, by_side_time, by_kills = Counter(), Counter(), Counter(), Counter()
    games = 0
    for f in sorted(os.listdir(tdir)):
        if not os.path.exists(os.path.join(gdir, f)):
            continue
        try:
            g, t = load(os.path.join(gdir, f)), load(os.path.join(tdir, f))
        except (OSError, ValueError):
            continue
        team_of = {p["participantId"]: p.get("teamId") for p in g.get("participants", [])}
        if len(team_of) != 10:
            continue
        games += 1
        for fight in fights_of(t, team_of, a.gap, a.radius):
            sides = Counter(team_of[p] for p in fight["who"])
            if len(sides) < 2:
                continue  # a kill nobody on the other team took part in (an execute by a turret, a minion)
            (ta, na), (tb, nb) = sorted(sides.items())
            big, small = max(na, nb), min(na, nb)
            by_size[f"{small}v{big}"] += 1
            by_kills[min(fight["kills"], 5)] += 1
            dur = max(fight["end"] - fight["start"], 0.0) + 5.0  # the first kill's own lead-up, about 5 s
            for p in fight["who"]:
                mine = sides[team_of[p]]
                theirs = sum(n for team, n in sides.items() if team != team_of[p])
                by_side[f"{mine}v{theirs}"] += 1
                by_side_time[f"{mine}v{theirs}"] += dur

    def shares(c):
        tot = sum(c.values()) or 1
        return {k: round(v / tot, 4) for k, v in sorted(c.items(), key=lambda kv: -kv[1])}

    def enemies(c):
        e = Counter()
        for k, v in c.items():
            e[int(k.split("v")[1])] += v
        return shares(e)

    out = {"games": games, "fights": sum(by_size.values()), "gap_s": a.gap, "radius": a.radius,
           "fights_by_size": shares(by_size), "fights_by_kills": shares(by_kills),
           "player_fights_by_allies_v_enemies": shares(by_side),
           "player_fights_by_allies_v_enemies_time_weighted": shares(by_side_time),
           "player_fights_by_enemies": enemies(by_side), "player_fights_by_enemies_time_weighted": enemies(by_side_time),
           "note": "Kills grouped into fights; sizes count champions who took part in a kill (killer, assisters, victim, "
                   "anyone who damaged the victim or was damaged by it). A floor on fight size: fights without a kill "
                   "and champions who damaged no one who died are not seen. Aggregates only."}
    with open(a.out, "w") as f:
        json.dump(out, f, indent=1)
    print(json.dumps({k: out[k] for k in ("games", "fights", "fights_by_size", "player_fights_by_enemies",
                                          "player_fights_by_enemies_time_weighted")}, indent=1))


if __name__ == "__main__":
    main()
