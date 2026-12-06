#!/usr/bin/env python3
"""How often is a cooldown ready when a Mayhem fight starts? (simulator gap audit 2026-12-04: the simulator readies every
item active at every fight and the ultimate a flat 85% of the time, whatever their cooldowns.)

Groups kills into fights exactly as fight_sizes.py does, then follows each player through the fights they took part
in. For each cooldown C (seconds, after haste) it plays the simple policy "use it in a fight whenever it is ready at
the fight's start" and counts the share of that player's fights where it was ready. Also reports the time between a
player's fights and how many fights a player takes part in per game.

Fights with no kill are not seen, so real fights are more frequent than counted here and the ready shares are an upper
bound.

Writes AGGREGATES only (fight-gaps.json next to this file). Never a game, a player or a build.

    python3 research/fight-sizes/fight_gaps.py /path/to/DeepARAM-PC/archive [--gap 12] [--radius 2500]
"""
import argparse
import json
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from fight_sizes import fights_of, load  # noqa: E402

COOLDOWNS = list(range(10, 61, 5)) + list(range(70, 181, 10)) + [200, 240]


def pct(xs, q):
    if not xs:
        return None
    xs = sorted(xs)
    return round(xs[min(len(xs) - 1, int(q * len(xs)))], 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--gap", type=float, default=12.0)
    ap.add_argument("--radius", type=float, default=2500.0)
    ap.add_argument("--out", default=os.path.join(HERE, "fight-gaps.json"))
    a = ap.parse_args()
    gdir, tdir = os.path.join(a.archive, "games"), os.path.join(a.archive, "timelines")
    gaps, per_game, durations = [], [], []
    ready = defaultdict(lambda: [0, 0])  # cooldown -> [ready, fights]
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
        dur = g.get("gameDuration")
        if dur:
            durations.append(dur / 1000.0 if dur > 20000 else float(dur))
        starts = defaultdict(list)
        for fight in fights_of(t, team_of, a.gap, a.radius):
            if len({team_of[p] for p in fight["who"]}) < 2:
                continue
            for p in fight["who"]:
                starts[p].append(fight["start"])
        for p in team_of:
            s = starts.get(p, [])
            per_game.append(len(s))
            gaps += [b - x for x, b in zip(s, s[1:])]
            for cd in COOLDOWNS:
                last = None
                for x in s:
                    ok = last is None or x - last >= cd
                    ready[cd][0] += ok
                    ready[cd][1] += 1
                    if ok:
                        last = x
    out = {
        "games": games, "gap_s": a.gap, "radius": a.radius,
        "game_minutes": {"p50": pct([d / 60 for d in durations], 0.5), "mean": round(sum(durations) / 60 / max(len(durations), 1), 1)},
        "fights_per_player_game": {"mean": round(sum(per_game) / max(len(per_game), 1), 2), "p50": pct(per_game, 0.5)},
        "seconds_between_a_players_fights": {q: pct(gaps, v) for q, v in (("p10", .1), ("p25", .25), ("p50", .5), ("p75", .75), ("p90", .9))},
        "ready_share_by_cooldown": {str(cd): round(r / n, 4) for cd, (r, n) in sorted(ready.items()) if n},
        "note": "Share of a player's fights where a cooldown of C seconds (after haste) is ready at the fight's start, "
                "using it in every fight it is ready for. Fights without a kill are not seen, so this is an upper bound. "
                "Aggregates only.",
    }
    with open(a.out, "w") as f:
        json.dump(out, f, indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
