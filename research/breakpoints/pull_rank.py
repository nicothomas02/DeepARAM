"""Rank wide_opens.py --pull results (pull_opens.json) for review: one line per augment and item, summed shift first.

    python3 research/breakpoints/pull_rank.py [N]

shift = the augment's own gain in role-scored five-enemy fights (with minus without), at the decision the item takes.
Upgrade augments are listed apart: their own item already goes through the upgrade rules.
"""
import collections
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
WEB = os.path.join(ROOT, "web")
items = {str(i["id"]): i["name"] for i in json.load(open(os.path.join(
    WEB, "public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1/items.json")))}
names = json.load(open(os.path.join(WEB, "src/data/augment-names.json")))
ent = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "pull_opens.json")))["entries"]
flat = [(a, c, v) for a, m in ent.items() for c, v in m.items()]
up = lambda a: names.get(a, "").lower().startswith("upgrade")
print(f"{len(flat)} entries, {len({a for a, _, _ in flat})} augments, {len({c for _, c, _ in flat})} champions "
      f"({sum(1 for a, _, _ in flat if up(a))} from Upgrade augments)")
by = collections.defaultdict(list)
for a, c, v in flat: by[(a, v["item"])].append((c, v))
n = int(sys.argv[1]) if len(sys.argv) > 1 else 40
print("| augment | item | champions | median shift | usual slot | biggest |\n|---|---|---|---|---|---|")
for (a, i), rows in sorted(by.items(), key=lambda kv: (up(kv[0][0]), -sum(v["shift"] for _, v in kv[1])))[:n]:
    sh = sorted(v["shift"] for _, v in rows)
    slot = collections.Counter(v["slot"] for _, v in rows).most_common(1)[0][0]
    top = ", ".join(f"{c} {v['shift']:.1f}" for c, v in sorted(rows, key=lambda x: -x[1]["shift"])[:3])
    print(f"| {names.get(a, a)} | {items.get(str(i), i)} | {len(rows)} | {sh[len(sh) // 2]:.1f} | {slot} | {top} |")
