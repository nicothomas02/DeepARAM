#!/usr/bin/env python3
"""Do ranged casters' basic attacks depend on how far their abilities reach past their attack range?
(Nico 2026-11-29: "simulator isn't accounting for some characters using abilities to poke or having more
ability range than auto attack. Some, like Ahri, can build lich bane ... closer range allowing aa's to be woven
between abilities".)

Every ranged champion whose abilities deal no physical damage uses Rules::casterAttackRate (0.4) of its attack
windows in Realistic fights. This replays the archived games once (simulator/tools/archive_check.py) and, per
such champion with MIN_N+ players, compares the real physical share of its damage (its basic attacks, for these
kits) with the simulated one. implied_rate = current rate x real / simulated physical share. It then checks
whether implied rates follow the champion's reach: the median range of its damaging basic abilities (Q/W/E,
range plus the area's radius), and reach minus attack range.

Writes AGGREGATES ONLY (per champion with MIN_N+ players), never a game or a player:
    python3 research/deep-review/sim-vs-real/caster_range.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE [--set k=v] --out caster-range.json
"""
import argparse
import json
import math
import os
import statistics as st
import sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from archive_check import replay  # noqa: E402

MIN_N = 12
# Casters whose rate came from this check (kit attack_rate), kept in so a rerun shows them at their fitted rate.
CASTER_FITS = {"Seraphine", "Swain", "Vladimir", "Xerath", "Sona", "Rakan"}


def reach(c):
    """Median reach of the champion's damaging basic abilities (no ultimate)."""
    out = []
    for a in c["abilities"]:
        if a["slot"] == "R" or not a.get("hits"):
            continue
        g = a.get("geometry") or {}
        r = g.get("radius", 0) if g.get("on_self") else (g.get("range") or 0) + (g.get("radius") or 0 if g.get("shape") == "circle" else 0)
        if r > 0:
            out.append(r)
    return st.median(out) if out else None


def corr(x, y):
    mx, my = st.mean(x), st.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x))
    sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sx * sy) if sx and sy else 0.0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--out")
    a = ap.parse_args()
    champs = {c["id"]: c for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}
    rules = json.load(open(os.path.join(SIM, "data", "mayhem_rules.json")))
    rules = rules.get("model", rules)

    def rate(c):
        return (c.get("kit") or {}).get("effects", {}).get("attack_rate") or rules.get("caster_attack_rate", 0.4)

    def caster(c):
        # Ranged, no physical ability hits; a kit attack_rate of 0.6 or more is a marksman-style kit (Kog'Maw).
        if rate(c) >= 0.6 and (c.get("kit") or {}).get("effects", {}).get("attack_rate") and c["id"] not in CASTER_FITS:
            return False
        phys = any(h["type"] == "physical" for ab in c["abilities"] for h in ab.get("hits", []))
        return c["ranged"] and not phys

    rows, games, errors, _ = replay(a.players, a.damage, a.trials, [x for kv in a.set for x in ("--set", kv)])
    by = {}
    for r in rows:
        c = champs.get(r["c"])
        if c and caster(c) and r["st"]:
            by.setdefault(r["c"], []).append(r)
    out = {}
    for n, rs in by.items():
        if len(rs) < MIN_N:
            continue
        pr = st.mean(r["rt"][0] for r in rs)
        ps = st.mean(r["st"][0] for r in rs)
        ba = st.mean(r["src"].get("Basic attacks", 0) for r in rs)
        # Attack damage as a share of the TEAM's damage, which doesn't move when the champion's own abilities
        # deal too little or too much in the simulator (a kit gap would otherwise read as an attack gap).
        c = champs[n]
        tr = st.mean(r["real"] * r["rt"][0] for r in rs)
        ts = st.mean(r["sim"] * r["st"][0] for r in rs)
        tse = st.pstdev([r["real"] * r["rt"][0] - r["sim"] * r["st"][0] for r in rs]) / math.sqrt(len(rs))
        # Noise of the real-minus-simulated physical share, from the per-player differences.
        se = st.pstdev([r["rt"][0] - r["st"][0] for r in rs]) / math.sqrt(len(rs))
        out[n] = {"players": len(rs), "rate": rate(c), "attack_range": c["stats"]["attack_range"], "reach": reach(c),
                  "physical_real": round(pr, 4), "physical_sim": round(ps, 4), "z": round((pr - ps) / se, 2) if se else None, "basic_attack_share_sim": round(ba, 4),
                  "share_gap_points": round(100 * st.mean(r["sim"] - r["real"] for r in rs), 2),
                  "implied_rate": round(rate(c) * pr / ps, 3) if ps > 0 else None,
                  "team_physical_real": round(tr, 4), "team_physical_sim": round(ts, 4),
                  "team_z": round((tr - ts) / tse, 2) if tse else None,
                  "implied_rate_team": round(rate(c) * tr / ts, 3) if ts > 0 else None}
    ok = [v for v in out.values() if v["implied_rate"] and v["reach"]]
    y = [math.log(max(v["implied_rate"], 1e-3)) for v in ok]
    w = [v["players"] for v in ok]
    summary = {"games": games, "errors": errors, "champions": len(out), "set": a.set,
               "physical_real_mean": round(st.mean(v["physical_real"] for v in out.values()), 4),
               "physical_sim_mean": round(st.mean(v["physical_sim"] for v in out.values()), 4),
               "corr_log_rate_vs_attack_range": round(corr([v["attack_range"] for v in ok], y), 3),
               "corr_log_rate_vs_reach": round(corr([v["reach"] for v in ok], y), 3),
               "corr_log_rate_vs_reach_minus_attack_range": round(corr([v["reach"] - v["attack_range"] for v in ok], y), 3),
               "players_weighted_mean_implied_rate": round(sum(v["implied_rate"] * n for v, n in zip(ok, w)) / sum(w), 3)}
    print(json.dumps(summary, indent=1))
    for n, v in sorted(out.items(), key=lambda kv: kv[1]["implied_rate"] or 0):
        print(f"  {n:14s} n={v['players']:4d} AR {v['attack_range']:.0f} reach {v['reach'] or 0:.0f}  phys real {v['physical_real']:.3f} sim {v['physical_sim']:.3f}  implied {v['implied_rate']}  z {v['z']}  team-based {v['implied_rate_team']} z {v['team_z']}  share gap {v['share_gap_points']:+.1f}")
    if a.out:
        json.dump({"summary": summary, "champions": out}, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
