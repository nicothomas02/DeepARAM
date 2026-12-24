"""Held-out test of the engine's augmentCloseCall rule: item points learned on one patch, swaps scored on the next.

    python3 data/cn/augment_item_points.py old_raw.json:16.23        # points from the older patch only (copy it aside)
    node research/synergy-scan/close_call_swaps.mjs <feeds> <old points.json> swaps.json
    python3 research/synergy-scan/close_call_test.py swaps.json new_raw.json new_perf.json [out.json]

Each swap is scored on the newer patch: the item's win rate with the augment on that champion, new item minus planned
item. Augments are judged on their own swaps (enough games) and all together. Control: the same swaps for the
champion's players overall, where the augment plays no part.
"""
import json
import math
import os
import random
import sys
from collections import defaultdict

swaps, raw, perf = (json.load(open(p, encoding="utf-8")) for p in sys.argv[1:4])
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
lead = json.load(open(os.path.join(REPO, "web/src/data/item-real-lead.json"), encoding="utf-8"))["keys"]
key = lambda s: "".join(ch for ch in s.lower() if ch.isalpha())  # noqa: E731
names = json.load(open(os.path.join(REPO, "web/src/data/augment-names.json"), encoding="utf-8"))


def boot(rows, n=2000):
    """Mean gain, weighted by the smaller item's games, resampling champions."""
    by = defaultdict(list)
    for r in rows:
        by[r["champ"]].append((r["gain"], r["games"]))
    cells = [(sum(g * w for g, w in v), sum(w for _, w in v)) for v in by.values()]
    mean = sum(a for a, _ in cells) / sum(b for _, b in cells)
    rng = random.Random(1)
    got = sorted(sum(a for a, _ in s) / sum(b for _, b in s) for s in ([rng.choice(cells) for _ in cells] for _ in range(n)))
    return round(mean, 2), round(got[int(n * .025)], 2), round(got[int(n * .975)], 2)


rows, skipped = [], 0
for s in swaps["rows"]:
    c = raw["champions"].get(lead.get(key(s["champ"]), ""))
    aug = c and (c["augments"].get(s["augment"]))
    if not aug or not s["out"] or len(s["out"]) != len(s["in"]):
        skipped += 1
        continue
    # the engine's swaps name base ids, the raw tables Mayhem's copies (Hubris 126697)
    have, usual = {r[0] % 10000: r for r in aug}, {r[0] % 10000: r for r in c["base"]}
    for old, new in zip(s["out"], s["in"]):
        if old not in have or new not in have or old not in usual or new not in usual:
            skipped += 1
            continue
        a, b = have[new], have[old]
        se = 100 * math.sqrt(sum(r[3] * (1 - r[3]) / r[2] for r in (a, b)))
        rows.append({"champ": s["champ"], "augment": s["augment"], "old": old, "new": new, "gain": 100 * (a[3] - b[3]), "se": se,
                     "games": min(a[2], b[2]), "usual": 100 * (usual[new][3] - usual[old][3])})
print(f"{swaps['plans']} plans, {len(swaps['rows'])} change; {len(rows)} swaps scored, {skipped} without games on the newer patch")
print("all swaps: gain %.2f [%.2f, %.2f]" % boot(rows), f"better {100 * sum(r['gain'] > 0 for r in rows) / len(rows):.0f}% of swaps")
print("control, same items without the augment: %.2f" % (sum(r["usual"] * r["games"] for r in rows) / sum(r["games"] for r in rows)))
by = defaultdict(list)
for r in rows:
    by[r["augment"]].append(r)
table = []
for a, rs in by.items():
    w = [1 / (r["se"] ** 2 + 0.25) for r in rs]
    m, se = sum(x * r["gain"] for x, r in zip(w, rs)) / sum(w), 1 / math.sqrt(sum(w))
    table.append({"augment": names.get(a, a), "swaps": len(rs), "gain": round(m, 2), "se": round(se, 2), "right": sum(r["gain"] > 0 for r in rs),
                  "verdict": "pass" if m > 2 * se else "fail" if m < -2 * se else "unclear"})
for v in ("pass", "unclear", "fail"):
    got = sorted((t for t in table if t["verdict"] == v), key=lambda t: -t["swaps"])
    print(f"\n{v}: {len(got)} augments, {sum(t['swaps'] for t in got)} swaps")
    print("; ".join(f"{t['augment']} {t['gain']:+} ({t['right']}/{t['swaps']})" for t in got))
if len(sys.argv) > 4:
    json.dump({"rows": rows, "augments": table}, open(sys.argv[4], "w", encoding="utf-8"))
