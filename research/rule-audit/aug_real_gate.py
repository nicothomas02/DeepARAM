"""Prototype: augment adds gated by real games instead of holder popularity / the kit-fit list (Nico 2026-12-10: "For
augment adds make sure data/sim back up instead of most popular").
The archive's own augment x item win shifts don't replicate between halves of the games (aug_win_shift.py: split-half
correlation -0.002 on 580 pairs, 0.12 on 128), so the real evidence is the champion's real lead per item
(item-real-lead.json: AramHex, shrunk, selection-corrected; independent of the archive's results).
At each replayed moment where a rule changes the next item (next_order.ts with that rule off):
  - augmentShift / augmentItemsEarly / augmentRush / augmentOpens / augmentItems (an add): keep the augment's pick
    unless the item it displaces leads it on this champion by more than 2 combined SE (lean into augments: Nico
    2026-11-30); no lead row (under 300 games) keeps it (simulator filler later).
  - kitFit (a filter): let the blocked item through when its own real lead is not clearly worse (2 SE) than the
    kit-fit pick; no lead row keeps it blocked.
Then: how many moments the gate changes, and the head-to-head (players who bought the gated pick minus players who
bought the rule's pick, within champion x k).
   python3 aug_real_gate.py item-real-lead.json aug0.jsonl ... > out.json
"""
import json, sys, math
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from next_order import h2h  # noqa: E402

L = json.load(open(sys.argv[1]))
import os
MARGIN = float(os.environ.get("MARGIN", "0"))
rows = [json.loads(l) for f in sys.argv[2:] for l in open(f)]

def lead(champ, item):
    cid = L["keys"].get(champ.lower())
    v = L["champions"].get(cid, {}).get(str(item)) if cid else None
    return v  # [lead, se] or None

out = {"states": len(rows)}
for rule in sorted({r for x in rows for r in x["off"]}):
    changed = gated = 0; pairs = []; why = {"kept_no_row": 0, "vetoed": 0, "let_through": 0, "kept": 0}
    for x in rows:
        off = x["off"].get(rule)
        if off is None or off == x["next"]: continue
        changed += 1
        on = x["next"]
        a, b = lead(x["champ"], on), lead(x["champ"], off)
        if rule == "kitFit":
            # on = kit-fit pick, off = the item kitFit blocks
            ok = b is not None and a is not None and (a[0] - b[0]) <= MARGIN + 2 * math.hypot(a[1], b[1])
            pick = off if ok else on
            why["let_through" if ok else "kept"] += 1
        else:
            if a is None or b is None:
                pick = on; why["kept_no_row"] += 1
            elif b[0] - a[0] > MARGIN + 2 * math.hypot(a[1], b[1]):
                pick = off; why["vetoed"] += 1
            else:
                pick = on; why["kept"] += 1
        if pick == on: continue
        gated += 1
        cell = f'{x["champ"]} {x["k"]}'
        if x["real"] == pick: pairs.append((cell, "a", x["win"]))
        elif x["real"] == on: pairs.append((cell, "b", x["win"]))
    out[rule] = {"rule_changes_next": changed, "gate_changes_pick": gated, "why": why, "gated_pick_vs_rule_pick": h2h(pairs)}
print(json.dumps(out, indent=1))
