"""Summarise upgrade_timing.jsonl and compare with real holders (augment-item-shift.json: holders' build and early
pulls on the upgraded item). python3 research/breakpoints/upgrade_analyse.py > research/breakpoints/upgrade_timing.txt"""
import json, os, collections, statistics as st
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
rows = [json.loads(l) for l in open(os.path.join(HERE, "upgrade_timing.jsonl"))]
AUG = json.load(open(os.path.join(ROOT, "simulator/data/augments.json")))["augments"]
ITEMS = json.load(open(os.path.join(ROOT, "simulator/data/items.json")))["items"]
SHIFT = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
by = collections.defaultdict(list)
for r in rows: by[r["aug"]].append(r)
key = lambda x: (x is None, x or 0)
for a, rs in sorted(by.items()):
    aid = AUG[a]["id"]
    print(f"\n## {AUG[a]['name']} ({len(rs)} champions with it in their pool who build the item)")
    bp = collections.Counter(r["breakpoint"] for r in rs); bn = collections.Counter(r["breakpoint_none"] for r in rs)
    earlier = [r for r in rs if r["breakpoint"] and (r["breakpoint_none"] is None or r["breakpoint"] < r["breakpoint_none"])]
    print("first slot the item wins, with the augment:", dict(sorted(bp.items(), key=lambda x: key(x[0]))))
    print("                          without it:      ", dict(sorted(bn.items(), key=lambda x: key(x[0]))))
    print(f"augment moves it earlier for {len(earlier)} of {len(rs)}:",
          ", ".join(f"{r['champ']} {r['item']} {r['breakpoint_none'] or '-'}->{r['breakpoint']}" for r in earlier[:25]))
    d = collections.defaultdict(list)
    for r in rs:
        for s, v in r["slots"].items():
            if isinstance(v, dict) and v["with"] is not None and v["none"] is not None: d[int(s)].append(v["with"] - v["none"])
    print("augment's gain on the item, % damage per second by slot (median):", {s: round(st.median(v), 1) for s, v in sorted(d.items())})
    items = collections.Counter(r["item"] for r in rs)
    for k, n in items.most_common(5):
        iid = str(ITEMS[k]["id"]); p = SHIFT.get(str(aid), {}).get(iid)
        if p: print(f"archive, {ITEMS[k]['name']}: holders build it {p[0]*100:+.0f} pts (z {p[4]}), early {p[1]*100:+.0f} pts (z {p[5]}), {p[2]} holders")
        else: print(f"archive, {ITEMS[k]['name']}: no pull recorded")
