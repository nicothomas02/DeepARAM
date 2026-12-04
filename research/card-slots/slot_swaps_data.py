"""Card slot swaps, step 3 of 3: keep the swaps real data and the simulator agree on -> web/src/data/card-slot-swaps.json.

Simulator agrees: in the default fight mix, damage +1% or more and time alive down at most 2%; and in full 5v5 fights,
no team below -2% damage (the mix is the headline, the scale the shared calibration reads; forcing every fight to 5v5
inflates multi-target items, so the three teams only guard against a clear loss). Best real lead per card slot, one slot per replacement item. Enchanter ally-buff items are left out (the
simulator doesn't count ally buffs yet).

    python research/card-slots/slot_swaps_data.py sim.jsonl
"""
import json, sys

ALLY = {3504, 2065, 3109, 3107, 3222, 6617, 6616, 6620, 3190, 4005, 6621}
R = [json.loads(l) for l in open(sys.argv[1])]
ok = [r for r in R if "dmg" in r and r["dmg"][0] >= 1 and r["alive"][0] >= -2 and min(r["dmg"][1:]) > -2 and r["f"] % 10000 not in ALLY]
best = {}
for r in ok:
    k = (r["champ"], r["f"])
    if k not in best or r["diff"] > best[k]["diff"]:
        best[k] = r
seen, final = set(), []
for r in sorted(best.values(), key=lambda r: -r["diff"]):
    if (r["champ"], r["l"]) in seen:
        continue
    seen.add((r["champ"], r["l"]))
    final.append(r)
ids = json.load(open("web/src/data/champion-ids.json"))
path = "web/src/data/card-slot-swaps.json"
out = {"about": json.load(open(path))["about"], "champions": {}}
for r in sorted(final, key=lambda r: r["champ"]):
    out["champions"].setdefault(str(ids[r["champ"]]), {})[str(r["f"] % 10000)] = r["l"] % 10000
json.dump(out, open(path, "w"), indent=0)
print(len(final), "slots on", len(out["champions"]), "champions")
