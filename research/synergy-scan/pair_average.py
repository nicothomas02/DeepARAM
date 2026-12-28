#!/usr/bin/env python3
"""Does a pair's result on other champions say what it does on a champion with too few games of it?

Held out: the average over every OTHER champion (pulled toward zero by its noise) against the champion's own result on
the newer patch. Slope 1 means the average can be used as it is. data/cn/pair_points.py fills champions without a result
of their own this way (2026-12-27).

    python3 research/synergy-scan/pair_average.py raw_old.json raw_new.json 16.23 16.24
(raw = data/cn/augment_pairs.py --raw)
"""
import math
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import NOT_PICKS, lifts, load, pool  # noqa: E402

tables = []
for raw, version in zip(sys.argv[1:3], sys.argv[3:5]):
    table = lifts(load(raw), load(os.path.join(ROOT, f"data/cn/augment_perf/{version}.json")), 300)
    tables.append({k: by for k, by in table.items() if not set(k) & NOT_PICKS})
old, new = tables
means = [(*pool(list(by.values())), len(by)) for by in old.values() if len(by) >= 4]
TAU2 = sum(t * t * n for *_, t, n in means) / sum(n for *_, n in means)  # one pair, champion to champion
SD2 = sum(m * m - s * s for m, s, *_ in means) / len(means)  # pair averages around zero


def average(by, but):
    rest = [(lift, 1 / (v + TAU2)) for c, (lift, v, _) in by.items() if c != but]
    if not rest:
        return None, 0
    w = sum(x for _, x in rest)
    return sum(lift * x for lift, x in rest) / w * SD2 / (SD2 + 1 / w), len(rest)


# (average on the old patch, the same with the new patch too, own result, its variance, games, champions, seen before)
cells = []
for key, by in new.items():
    before = old.get(key, {})
    for c, (lift, v, games) in by.items():
        a, n = average(before, c)
        both, m = average({**{("old", k): x for k, x in before.items() if k != c}, **{k: x for k, x in by.items() if k != c}}, None)
        cells.append((a, both, lift, v, games, n, m, c in before))


def report(name, picked, which=0):
    rows = [(r[which], r[2], r[3]) for r in cells if r[which] is not None and picked(r)]
    w = [1 / (v + TAU2) for *_, v in rows]
    den = sum(x * p * p for x, (p, *_) in zip(w, rows))
    line = f"{name:58s}{len(rows):7d} slope {sum(x * p * y for x, (p, y, _) in zip(w, rows)) / den:.2f} +- {den ** -0.5:.2f}"
    for label, side in (("<= -1", [r for r in rows if r[0] <= -1]), (">= +1", [r for r in rows if r[0] >= 1])):
        if len(side) >= 20:
            s = sum(1 / r[2] for r in side)
            line += f" | said {label}: {len(side)}, said {sum(r[0] / r[2] for r in side) / s:+.2f}, real {sum(r[1] / r[2] for r in side) / s:+.2f} +- {s ** -0.5:.2f}"
    print(line)


print(f"champion to champion sd {math.sqrt(TAU2):.2f}, pair averages sd {math.sqrt(SD2):.2f}")
print("The older patch's other champions (4+), against the newer patch")
for lo, hi in ((300, 400), (400, 1000), (1000, 3000), (3000, 1e12)):
    report(f"  own games {lo}+", lambda r: r[5] >= 4 and lo <= r[4] < hi)
report("  no result of its own on the older patch", lambda r: r[5] >= 4 and not r[7])
report("  only on the older patch, 1-3 champions", lambda r: 1 <= r[5] < 4 and not r[7])
print("Other champions of both patches, own games under 600")
for lo, hi in ((1, 1), (2, 3), (4, 6), (7, 15), (16, 999)):
    report(f"  {lo}-{hi} champion results", lambda r: r[4] < 600 and lo <= r[6] <= hi, 1)
