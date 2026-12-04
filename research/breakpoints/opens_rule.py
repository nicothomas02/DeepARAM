"""Items a held augment opens for a champion (Nico 2026-11-29: "Infinity edge for karthus and twisted fate likely means
they have adapt and jeweled gauntlet, so other ad items shouldn't be rejected immediately. Also consider other augments
like purist caster opening more options like experimental hexplate").

From opens_sweep.jsonl (conv_breakpoints.py --augs opens): an item the augment opens (it carries the stat the augment
converts, and the champion's players don't build it) is kept for a champion when, at a legendary decision (2nd-4th
item), it clearly loses to the planned item without the augment (<= -2% damage per second) and clearly wins with it
(>= +2%), the same "flip" conv_analyse.py counts. The augment/item pair is dropped wherever real holders contradict the
simulator (conv_analyse.py's archive check: holders' build lift z <= -2 while the simulator moves it up 1+ pt).
Per champion and augment: the earliest decision with a flip, and there the item with the biggest gain; the rest are
listed as alternatives. Estimated (simulator: damage only, five-enemy fight against the archive's median target).
    python3 research/breakpoints/opens_rule.py [opens_sweep.jsonl] > web/src/data/augment-opens.json
"""
import json, os, re, sys
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
rows = [json.loads(l) for l in open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "opens_sweep.jsonl")) if l.strip()]
shift = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
MARGIN = 2.0
by = defaultdict(list)
for r in rows: by[(r["aug"], r["item"])].append(r)
contra = set()
for (a, i), rs in by.items():
    d = sum(r["with"] - r["none"] for r in rs) / len(rs)
    v = shift.get(str(a), {}).get(str(i))
    z = v[4] if v and v[2] >= 50 else None
    if z is not None and abs(z) >= 2 and abs(d) >= 1 and (z > 0) != (d > 0): contra.add((a, i))
out = defaultdict(dict)
flips = defaultdict(list)
for r in rows:
    if r.get("opened") and r["none"] <= -MARGIN and r["with"] >= MARGIN and (r["aug"], r["item"]) not in contra:
        flips[(r["aug"], re.sub("[^a-z]", "", r["champ"].lower()))].append(r)
for (a, c), rs in sorted(flips.items()):
    slot = min(r["slot"] for r in rs)
    at = sorted([r for r in rs if r["slot"] == slot], key=lambda r: -r["with"])
    out[str(a)][c] = {"slot": slot, "item": at[0]["item"], "vs": at[0]["vs"], "gain": at[0]["with"], "alts": [r["item"] for r in at[1:4]]}
# augments whose opened items another script finds (crit_heal_opens.py: Critical Healing re-prices crit as heal power)
for f in ("crit_heal_opens.json",):
    if os.path.exists(os.path.join(HERE, f)):
        x = json.load(open(os.path.join(HERE, f)))
        out[str(x["augment"])] = x["entries"]
# wide_opens.py's projected entries (any augment, from the wide sweep) fill the augment/champion pairs nothing above has
if os.path.exists(os.path.join(HERE, "wide_opens.json")):
    for a, v in json.load(open(os.path.join(HERE, "wide_opens.json")))["entries"].items():
        for c, o in v.items(): out[a].setdefault(c, o)
print(json.dumps({"about": "Items a held augment opens on a champion: off its players' builds, a clear loss without the augment "
                  "and a clear win with it at that legendary decision (simulator, estimated; research/breakpoints/opens_rule.py). "
                  "Pairs real holders contradict are left out.", "contradicted": sorted([list(x) for x in contra]),
                  "augments": out}, indent=0, sort_keys=True))
