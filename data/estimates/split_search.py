#!/usr/bin/env python3
"""Generic search for split skill orders: every champion, every early order players actually use (split_search.json).

Nico 2026-11-30: keep split cues only where data backs them, with one test for every champion instead of a hand list
(Katarina, Kayn), and "look at more permutations beyond 3 points in 1 first".

Each archived player (all ten in a lobby; the archive owner reported apart and left out of the test, house rule) gets
an early shape: their first EARLY basic-ability points (Q, W, E; R left out), with the abilities renamed by the order
they end up maxed by level 15: M (maxed first), S (second), T (third). "MSTMMMSM" is the plain max order (one point
each, then M every time); "SSMSM..." puts two points into S first; "MSMSMS" alternates. A shape is the same idea on
any champion, so every champion is tested the same way and no shape is written by hand.

Test: within a champion and its max order, each shape with MIN_PLAYERS or more players against the champion's most
common shape for that max order. Leading indicators, as in split_check.py (calibrated 2026-11-27: kill participation
minus deaths per minute tracks the public win-rate gap between max orders; the win alone barely does): lead z = mean
of the KP z and the flipped deaths z (Welch, indicators standardised within the champion). Wins are reported too.
Every test of every champion goes into one Benjamini-Hochberg pass at FDR 10%: a shape passes only if it is clearly
ahead (lead z >= 2 and still significant after the correction) and its win rate is not clearly behind (win z > -2).

Usage: python3 data/estimates/split_search.py /path/to/DeepARAM-PC/archive
Standard library only. Only aggregate counts are written (champion x shape cells with MIN_PLAYERS or more players).
"""

import collections
import gzip
import json
import math
import os
import sys

import common as cm
from skill_orders import owner_of

OUT = os.path.join(cm.HERE, "split_search.json")
EARLY = 8          # basic points through level 9 (level 6 is R)
LATE = 13          # basic points through level 15 (R takes levels 6 and 11)
MIN_PLAYERS = 12
FDR = 0.10
Z_LEAD = 2.0


def players(archive):
    names = {v: k for k, v in json.load(open(os.path.join(cm.REPO, "web", "src", "data", "champion-ids.json"))).items()}
    tdir, gdir = os.path.join(archive, "timelines"), os.path.join(archive, "games")
    me = owner_of(gdir)
    out = []
    for f in sorted(os.listdir(tdir)):
        try:
            t = json.load(gzip.open(os.path.join(tdir, f)))
            g = json.load(gzip.open(os.path.join(gdir, f)))
        except (OSError, ValueError):
            continue
        t = t.get("info", t)
        frames = t.get("frames", [])
        ids = {pi["participantId"]: pi.get("player", {}).get("puuid") for pi in g.get("participantIdentities", [])}
        sk = collections.defaultdict(list)
        for fr in frames:
            for e in fr.get("events", []):
                if e["type"] == "SKILL_LEVEL_UP" and e.get("levelUpType", "NORMAL") == "NORMAL" and e.get("skillSlot") in (1, 2, 3):
                    sk[e["participantId"]].append("QWE"[e["skillSlot"] - 1])
        mins = max(1.0, g.get("gameDuration", 0) / 60)
        team_kills = collections.Counter()
        for p in g["participants"]:
            team_kills[p["teamId"]] += p["stats"].get("kills", 0)
        for p in g["participants"]:
            pid, ch = p["participantId"], names.get(p["championId"])
            seq = sk[pid]
            if not ch or len(seq) < LATE:
                continue
            # max order: abilities by points at the end of the late window; two at the same count (both maxed) rank by
            # which reached that count first, so a plain "max E, then Q" order isn't read as a split of Q
            late = seq[:LATE]
            cnt = collections.Counter(late)

            def reached(x):
                n = 0
                for i, s in enumerate(late):
                    n += s == x
                    if n == cnt[x] and n:
                        return i
                return 99
            rank = sorted("QWE", key=lambda x: (-cnt[x], reached(x)))
            rel = {rank[0]: "M", rank[1]: "S", rank[2]: "T"}
            out.append({"champ": ch, "max": "".join(rank), "shape": "".join(rel[s] for s in seq[:EARLY]),
                        "own": ids.get(pid) == me and me is not None, "win": 1 if p["stats"].get("win") else 0,
                        "kp": (p["stats"].get("kills", 0) + p["stats"].get("assists", 0)) / (team_kills[p["teamId"]] or 1),
                        "deaths": p["stats"].get("deaths", 0) / mins})
    return out


def welch(a, b):
    if len(a) < 2 or len(b) < 2:
        return None
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    va = sum((x - ma) ** 2 for x in a) / (len(a) - 1)
    vb = sum((x - mb) ** 2 for x in b) / (len(b) - 1)
    se = math.sqrt(va / len(a) + vb / len(b))
    return (ma - mb) / se if se > 0 else None


def p_one_sided(z):
    return 0.5 * math.erfc(z / math.sqrt(2))


def describe(shape, max_order):
    """Plain words for a shape: 'Q 2, W 1, E 1, then max Q' style, from the points before M takes over."""
    ab = {"M": max_order[0], "S": max_order[1], "T": max_order[2]}
    lead = []
    for i, s in enumerate(shape):
        rest = shape[i:]
        if rest == "M" * len(rest):
            break
        lead.append(s)
    pts = collections.Counter(lead)
    head = ", ".join(f"{ab[k]} {pts[k]}" for k in "MST" if pts[k])
    return f"{head}, then max {ab['M']}" if head else f"max {ab['M']} from the start"


def main():
    archive = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("DEEPARAM_ARCHIVE", os.path.expanduser("~/deeparam-pc/archive"))
    rows = [r for r in players(archive)]
    test_rows = [r for r in rows if not r["own"]]
    by = collections.defaultdict(list)
    for r in test_rows:
        by[r["champ"]].append(r)
    for ch, rs in by.items():
        for key in ("kp", "deaths"):
            m = sum(r[key] for r in rs) / len(rs)
            sd = math.sqrt(sum((r[key] - m) ** 2 for r in rs) / max(1, len(rs) - 1)) or 1
            for r in rs:
                r[key + "_z"] = (r[key] - m) / sd
    tests = []
    shapes_seen = collections.Counter()
    for ch, rs in sorted(by.items()):
        for mx in sorted({r["max"] for r in rs}):
            grp = [r for r in rs if r["max"] == mx]
            cells = collections.defaultdict(list)
            for r in grp:
                cells[r["shape"]].append(r)
            base_shape, base = max(cells.items(), key=lambda kv: len(kv[1]))
            for shape, cell in cells.items():
                shapes_seen[shape] += len(cell)
                if shape == base_shape or len(cell) < MIN_PLAYERS or len(base) < MIN_PLAYERS:
                    continue
                zk = welch([r["kp_z"] for r in cell], [r["kp_z"] for r in base])
                zd = welch([r["deaths_z"] for r in cell], [r["deaths_z"] for r in base])
                zw = welch([r["win"] for r in cell], [r["win"] for r in base])
                lead = (zk - zd) / math.sqrt(2) if zk is not None and zd is not None else None
                tests.append({"champion": ch, "max": mx, "shape": shape, "vs": base_shape, "cue": describe(shape, mx),
                              "players": len(cell), "base_players": len(base),
                              "win": round(sum(r["win"] for r in cell) / len(cell), 3),
                              "base_win": round(sum(r["win"] for r in base) / len(base), 3),
                              "z_lead": round(lead, 2) if lead is not None else None,
                              "z_win": round(zw, 2) if zw is not None else None})
    # Benjamini-Hochberg over every test (one-sided: the shape is ahead)
    ps = sorted(((p_one_sided(t["z_lead"]) if t["z_lead"] is not None else 1.0), i) for i, t in enumerate(tests))
    m = len(ps)
    cut = 0
    for k, (p, _) in enumerate(ps, 1):
        if p <= FDR * k / m:
            cut = k
    passing = {i for _, i in ps[:cut]}
    for i, t in enumerate(tests):
        t["passes"] = i in passing and (t["z_lead"] or 0) >= Z_LEAD and (t["z_win"] is None or t["z_win"] > -2)
    res = {"early_points": EARLY, "min_players": MIN_PLAYERS, "fdr": FDR, "players": len(test_rows),
           "owner_players_left_out": len(rows) - len(test_rows), "tests": len(tests),
           "passing": sum(t["passes"] for t in tests),
           "shapes": {s: n for s, n in shapes_seen.most_common() if n >= MIN_PLAYERS},
           "cells": sorted(tests, key=lambda t: -(t["z_lead"] or -9))}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, indent=1)
        f.write("\n")
    print(f"{len(test_rows)} players, {len(tests)} champion x shape tests, {res['passing']} pass (BH FDR {FDR})")
    for t in res["cells"][:15]:
        print(f"{t['champion']:12} {t['cue']:32} n {t['players']:3} vs {t['base_players']:3}  lead z {t['z_lead']}  win z {t['z_win']}  {'PASS' if t['passes'] else ''}")


if __name__ == "__main__":
    main()
