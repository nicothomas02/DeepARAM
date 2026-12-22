#!/usr/bin/env python3
"""Fetch how each augment does against each enemy augment (the station lists only its clearest rows per augment)."""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data/cn"))
from augment_perf import odp

version, dest = sys.argv[1:3]
perf = json.load(open(os.path.join(ROOT, f"data/cn/augment_perf/{version}.json")))["champions"]
ids = sorted({a for c in perf.values() for a, *_ in c["augments"]})
def ask(x):
    a, order = x
    try:
        _, r = odp("hex_station_augment_confront", {"version_id": version, "augmentid": a, "championid": 255, "sort_metric": 1, "sort_order": order})
        return a, [[int(p[0]), int(p[1])] + [float(v) for v in p[2:5]] for p in (s.split("_") for s in (r or {}).get("datadetails", "").split("#") if s)]
    except Exception as e:
        return a, str(e)[:80]
with ThreadPoolExecutor(4) as ex: got = list(ex.map(ask, [(a, o) for a in ids for o in (1, 2)]))
out, bad = {}, 0
for a, rows in got:
    if isinstance(rows, str): bad += 1; continue
    out.setdefault(a, {}).update({r[0]: r for r in rows})
json.dump({"version": version, "fields": ["enemy_augment", "games", "win_rate", "expected", "diff"], "augments": {a: list(v.values()) for a, v in out.items()}}, open(dest, "w"))
print(len(ids), "augments", sum(map(len, out.values())), "rows", bad, "failed")
