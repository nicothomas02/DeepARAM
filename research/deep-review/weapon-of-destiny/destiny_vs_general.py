#!/usr/bin/env python3
"""Weapon of Destiny lift vs the same item's general lift on the same champions (AramHex latest patch).

WoD lift: wins of champion c's Weapon of Destiny holders whose Weapon was item i, over c's Weapon of Destiny average
(augments.json "3081", as the site uses). General lift: wins of c's players who built item i at all (items.json),
over c's overall win rate. Both weighted by the WoD games of (c, i). If an item's WoD edge is mostly its general edge,
the item is good (or picked in good games) anyway; the gap is what the augment adds. Aggregates only."""
import json, os
P = os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "aramhex", "patches")
v = json.load(open(os.path.join(P, "index.json")))["latest"]
L = lambda n: json.load(open(os.path.join(P, v, n + ".json")))
des, aug, items = L("destiny"), L("augments"), L("items")
it = json.load(open(os.path.join(P, "..", "..", "..", "simulator", "data", "items.json")))["items"]
name = {int(x["id"]): x["name"] for x in it.values() if str(x.get("id", "")).isdigit()}
acc = {}
for c, d in des.items():
    b = aug.get(c, {}).get("3081")
    gen = items.get(c)
    if not b or not b[0] or b[1] is None or not gen:
        continue
    for i, (n, k) in d["items"].items():
        gi = gen["items"].get(i)
        if not gi or gi[0] < 200 or not n:
            continue
        a = acc.setdefault(int(i), [0, 0.0, 0.0])
        a[0] += n
        a[1] += k - n * b[1] / b[0]
        a[2] += n * (gi[1] / gi[0] - gen["all"][1] / gen["all"][0])
print(f"AramHex {v}: item, WoD games, WoD lift, general lift on the same champions, gap (points)")
for i, (n, w, g) in sorted(acc.items(), key=lambda kv: -kv[1][1] / kv[1][0]):
    if n >= 1000:
        print(f"{name.get(i, i):28} {n:7d} {100*w/n:+6.1f} {100*g/n:+6.1f} {100*(w-g)/n:+6.1f}")
