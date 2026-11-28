"""Summary of new_aug_sweep.jsonl (new_aug_breakpoints.py): for each newly modeled augment, how much each candidate item
gains or loses against the planned item when the augment is held (with - none, points of damage per second %), and
the flips (x loses by MARGIN without the augment and wins by MARGIN with it, or the reverse).
    python3 research/breakpoints/new_aug_analyse.py   -> new_aug_flips.txt
Estimated (simulator, five-enemy fights).
"""
import json, os
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__))
rows = [json.loads(l) for l in open(os.path.join(HERE, "new_aug_sweep.jsonl"))]
out = [f"# Newly modeled augments: item breakpoints ({len(rows)} item-slot comparisons, {len({r['champ'] for r in rows})} champions)", ""]
augs = sorted({a for r in rows for a in r["with"]})
for a in augs:
    rs = [r for r in rows if a in r["with"] and r["with"][a] is not None and r["none"] is not None]
    if not rs: continue
    shift = defaultdict(list)
    for r in rs: shift[r["item"]].append(r["with"][a] - r["none"])
    flips = [r for r in rs if a in r["flips"]]
    up = [r for r in flips if r["with"][a] > r["none"]]
    out.append(f"## {a}: {len({r['champ'] for r in rs})} champions, {len(rs)} comparisons, {len(flips)} flips "
               f"({len(up)} toward the candidate, {len(flips) - len(up)} away)")
    ranked = sorted(((sum(v) / len(v), k, len(v)) for k, v in shift.items() if len(v) >= 5), reverse=True)
    out.append("Gains most with it (mean shift vs the planned item, pts): " +
               ", ".join(f"{k} {m:+.1f} (n {n})" for m, k, n in ranked[:6]))
    out.append("Loses most with it: " + ", ".join(f"{k} {m:+.1f} (n {n})" for m, k, n in ranked[-4:][::-1]))
    for r in sorted(flips, key=lambda r: -abs(r["with"][a] - r["none"]))[:8]:
        out.append(f"  flip {r['champ']} slot {r['slot']}: {r['item']} vs {r['vs']} {r['none']:+.1f} -> {r['with'][a]:+.1f}")
    out.append("")
open(os.path.join(HERE, "new_aug_flips.txt"), "w").write("\n".join(out) + "\n")
print("\n".join(out))
