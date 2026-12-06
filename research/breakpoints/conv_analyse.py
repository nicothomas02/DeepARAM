"""Summarise conv_sweep.jsonl (conv_breakpoints.py) and check it against real augment holders' builds.

Per augment and item: how much the augment moves the item against the planned item (simulator, points of damage per
second, averaged over champions and decisions), how often it flips a clear loss (<= -2%) into a clear win (>= +2%),
and whether real holders lean the same way (web/src/data/augment-item-shift.json: build lift and its z).
Also Rabadon's Deathcap's earliest winning decision with and without each augment.
    python3 research/breakpoints/conv_analyse.py [conv_sweep.jsonl] > research/breakpoints/conv_flips.txt
"""
import gzip
import json, os, sys
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "conv_sweep.jsonl")
# a sweep too big for the repo comes as its run's gzipped artifact (<augs>_sweep.jsonl.gz)
rows = [json.loads(l) for l in (gzip.open(SRC, "rt") if SRC.endswith(".gz") else open(SRC)) if l.strip()]
names = json.load(open(os.path.join(ROOT, "web/src/data/augment-names.json")))
items = {int(k): v["name"] for k, v in json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"].items()}
shift = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
MARGIN = 2.0
by = defaultdict(list)
for r in rows: by[(r["aug"], r["item"])].append(r)
print(f"{len(rows)} comparisons, {len({r['champ'] for r in rows})} champions\n")
agree = disagree = quiet = 0
out = []
for (a, i), rs in by.items():
    if len(rs) < 3: continue
    d = sum(r["with"] - r["none"] for r in rs) / len(rs)
    up = sum(r["none"] <= -MARGIN and r["with"] >= MARGIN for r in rs)
    down = sum(r["none"] >= MARGIN and r["with"] <= -MARGIN for r in rs)
    v = shift.get(str(a), {}).get(str(i))
    z = v[4] if v and v[2] >= 50 else None
    verdict = "no archive signal" if z is None or abs(z) < 2 or abs(d) < 1 else "agrees" if (z > 0) == (d > 0) else "CONTRADICTS"
    if verdict == "agrees": agree += 1
    elif verdict == "CONTRADICTS": disagree += 1
    else: quiet += 1
    out.append((a, i, d, up, down, len(rs), z, verdict))
print(f"archive check (|sim move| >= 1 pt and holders' |z| >= 2): {agree} agree, {disagree} contradict, {quiet} no signal\n")
for a in sorted({x[0] for x in out}, key=lambda a: names.get(str(a), "")):
    rs = sorted([x for x in out if x[0] == a], key=lambda x: -x[2])
    print(f"## {names.get(str(a))}")
    for _, i, d, up, down, n, z, verdict in rs[:6] + [x for x in rs[6:] if x[2] <= -3][-3:]:
        zs = f"z {z:+.1f}" if z is not None else "z  n/a"
        print(f"  {items.get(i, i):28s} sim {d:+5.1f} pts  flips up {up:3d} down {down:3d} of {n:4d}  holders {zs}  {verdict}")
    print()
# Rabadon's earliest decision where it at least ties the planned item
print("## Rabadon's Deathcap: earliest decision (2-4) where it ties or beats the planned item")
rab = defaultdict(dict)
for r in rows:
    if r["item"] != 3089: continue
    k = (r["champ"], r["aug"])
    rab[k][r["slot"]] = r
for a in sorted({k[1] for k in rab}, key=lambda a: names.get(str(a), "")):
    earlier = later = same = 0
    for (c, aa), sl in rab.items():
        if aa != a: continue
        e0 = min([s for s, r in sl.items() if r["none"] >= 0], default=9)
        e1 = min([s for s, r in sl.items() if r["with"] >= 0], default=9)
        earlier += e1 < e0; later += e1 > e0; same += e1 == e0
    print(f"  {names.get(str(a)):22s} earlier {earlier:3d}  later {later:3d}  same {same:3d} (champions)")
