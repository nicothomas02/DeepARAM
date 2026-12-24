#!/usr/bin/env python3
"""Which first Legendary a start's buyers nearly all finish (start_leads.json).

A start's parts can fit a build its buyers don't play: Dagger + Vampiric Scepter goes into Yun Tal Wildarrows and
Bloodthirster by its parts, but all 65 of its archived buyers finished Blade of the Ruined King first. The app's "Other
starts" list (Nico 2026-12-24) says which item a start leads into, so where the buyers agree it names theirs, and calls
it another build's start when this build doesn't have the item.

From the other players in the owner's archived lobbies, all champions together: a start's buyers bought all of it in the
first minute (first_item_starts.py's starts and first Legendaries). Listed only with MIN_BUYERS+ who finished a
Legendary and MIN_SHARE+ of them the same one, so a start many builds share (Long Sword + Pickaxe) keeps the arrow its
parts give. Counts only, no win rates. Rerun after the archive grows:

    python3 data/estimates/start_leads.py /path/to/DeepARAM-PC/archive

Standard library only.
"""

import collections
import json
import os
import sys

import augment_starts as AS
import first_item_starts as FS

OUT = os.path.join(FS.HERE, "start_leads.json")
MIN_BUYERS = 10
MIN_SHARE = 0.9


def leads(rows):
    """[start, first item, its buyers who finished it first, all buyers who finished a Legendary], from (start, item)."""
    exact = collections.defaultdict(collections.Counter)
    for start, item in rows:
        if start:
            exact[tuple(sorted(set(start)))][item] += 1
    out = []
    for key in sorted(exact):
        got = collections.Counter()
        for start, c in exact.items():
            if set(key) <= set(start):
                got.update(c)
        n = sum(got.values())
        item, k = max(got.items(), key=lambda x: (x[1], -x[0]))
        if n >= MIN_BUYERS and k >= MIN_SHARE * n:
            out.append([list(key), item, k, n])
    return out


def main(archive):
    skip = {r["id"] for r in json.load(open(AS.ITEMS)) if AS.SKIP & set(r.get("categories") or [])}
    groups = json.load(open(FS.GROUPS))
    legendary = {int(i) for i, v in groups.items() if v.get("e") == 5 and "Boots" not in (v.get("g") or [])}
    out = leads(([i for i in s if i not in skip], item) for _, s, item in FS.first_legendaries(archive, legendary))
    with open(OUT, "w") as f:
        json.dump({"min_buyers": MIN_BUYERS, "min_share": MIN_SHARE, "starts": out}, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(out)} starts whose buyers agree on the first item -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(FS.ROOT, "..", "deeparam-pc", "archive"))
