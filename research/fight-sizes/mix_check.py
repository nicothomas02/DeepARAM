#!/usr/bin/env python3
"""Does a real mix of fight sizes match real games better than always 5v5? (Nico 2026-11-30, Realistic simulator.)

Replays the archived games like simulator/tools/archive_check.py, but each game is played as FIGHTS fights whose sizes
are drawn from the real mix (fight-sizes.json, fights_by_size at --gap seconds): for a 2v4, two random players of one
team against four of the other, the bigger side picked at random. Each player's game damage is the sum of their
damage per second over the fights they were in (as archive_check.py's share, which is damage per second over the
team's); their share is that over their team's sum, compared with their real share of team damage to champions. --only-5v5 plays the same number of fights, all 5v5, as the baseline through the
same code.

Prints and writes AGGREGATES only (overall and per-champion scores), never a game, a player or a build.

    python3 research/fight-sizes/mix_check.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE [--fights 6] [--trials 30] [--only-5v5]
"""
import argparse
import concurrent.futures as cf
import json
import os
import random
import statistics as st
import subprocess
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from real_builds import load, spearman  # noqa: E402

MIN_N = 12


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--fights", type=int, default=6)
    ap.add_argument("--trials", default="30")
    ap.add_argument("--gap", default="12")
    ap.add_argument("--only-5v5", action="store_true")
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--sim", default=os.path.join(SIM, "mayhem_sim"))
    ap.add_argument("--out")
    a = ap.parse_args()
    extra = [x for s in a.set for x in ("--set", s)]
    mix = json.load(open(os.path.join(HERE, "fight-sizes.json")))["by_gap"][a.gap]["fights_by_size"]
    sizes = [tuple(int(x) for x in k.split("v")) for k in mix]
    weights = list(mix.values())

    by_id, aug_by_id = load()
    items_data = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    champs = {c["champion_id"]: c["id"] for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}
    dmg = {(r["game"], r["champion_id"]): r for r in json.load(open(a.damage))}
    games = defaultdict(list)
    for p in json.load(open(a.players)):
        if "items_in_order" in p and (p["game"], p["champion_id"]) in dmg:
            games[p["game"]].append(p)

    def spec(p):  # as archive_check.py: the last six distinct finished items, the modeled augments
        items, groups = [], set()
        for i in reversed(p["items_in_order"]):
            k = by_id.get(i)
            g = k and (items_data[k].get("group") or k)
            if k and g not in groups and len(items) < 6:
                items.insert(0, k)
                groups.add(g)
        return champs.get(p["champion_id"]), items, [aug_by_id[x] for x in p["augments"] if x in aug_by_id]

    def fmt(c, items, augs):
        return c + (":items=" + "+".join(items) if items else "") + (":augs=" + "+".join(augs) if augs else "")

    def run(item):
        gid, players = item
        sides = defaultdict(list)
        for p in players:
            sides[p["side"]].append(p)
        if len(sides) != 2 or any(len(v) != 5 for v in sides.values()):
            return None
        teams = [list(v) for v in sides.values()]
        specs = [[spec(p) for p in t] for t in teams]
        if any(s[0] is None for t in specs for s in t):
            return None
        rng = random.Random(gid)
        total = [[0.0] * 5 for _ in range(2)]
        for _ in range(a.fights):
            small, big = (5, 5) if a.only_5v5 else rng.choices(sizes, weights)[0]
            na, nb = (small, big) if rng.random() < 0.5 else (big, small)
            ia, ib = rng.sample(range(5), na), rng.sample(range(5), nb)
            me = specs[0][ia[0]]
            cmd = [a.sim, "--champ", me[0], "--json", "--trials", a.trials, "--threads", "1", "--seed", str(rng.randrange(10**6)),
                   "--allies", ",".join(fmt(*specs[0][i]) for i in ia[1:]), "--team", ",".join(fmt(*specs[1][i]) for i in ib)] + extra
            if me[1]:
                cmd += ["--items", ",".join(me[1])]
            if me[2]:
                cmd += ["--augs", ",".join(me[2])]
            r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
            try:
                d = json.loads(r.stdout)
            except ValueError:
                return "error"
            for i, m in zip(ia, d["members"]):
                total[0][i] += m["summary"]["mean_dps"]
            for i, m in zip(ib, d["enemies"]):
                total[1][i] += m["summary"]["mean_dps"]
        rows = []
        for t, team in enumerate(teams):
            real = [dmg[(p["game"], p["champion_id"])] for p in team]
            real = [x["physical"] + x["magic"] + x["true"] for x in real]
            rs, ss = sum(real) or 1, sum(total[t]) or 1
            for p, rv, sv, s in zip(team, real, total[t], specs[t]):
                if rv > 0:
                    rows.append((s[0], rv / rs, sv / ss))
        return rows

    with cf.ThreadPoolExecutor(os.cpu_count()) as ex:
        results = list(ex.map(run, games.items()))
    rows = [x for r in results if r and r != "error" for x in r]
    errors = sum(1 for r in results if r == "error")
    by_c = defaultdict(list)
    for c, real, sim in rows:
        by_c[c].append((real, sim))
    cs = {c: (st.mean(s for _, s in v), st.mean(r for r, _ in v)) for c, v in by_c.items() if len(v) >= MIN_N}
    out = {"mode": "5v5 only" if a.only_5v5 else f"real mix (gap {a.gap} s)", "fights_per_game": a.fights, "trials": a.trials,
           "games": sum(1 for r in results if r and r != "error"), "errors": errors, "players": len(rows),
           "spearman": round(spearman([s for _, _, s in rows], [r for _, r, _ in rows]), 3),
           "mae_points": round(100 * st.mean(abs(s - r) for _, r, s in rows), 2),
           "champion_spearman": round(spearman([v[0] for v in cs.values()], [v[1] for v in cs.values()]), 3),
           "champion_mae_points": round(100 * st.mean(abs(v[0] - v[1]) for v in cs.values()), 2),
           "champions": len(cs)}
    print(json.dumps(out))
    if a.out:
        out["champion_gaps"] = {c: round(100 * (v[0] - v[1]), 1) for c, v in sorted(cs.items(), key=lambda kv: -(kv[1][0] - kv[1][1]))}
        json.dump(out, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
