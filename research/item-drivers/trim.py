"""Trim the "why this item" drivers (research/top-champ-findings/item-drivers-2026-12-06.json on the project share,
made by why.py beside it) into web/src/data/item-drivers.json for the champion page's situational items.

    python3 research/item-drivers/trim.py /mnt/project-files/research/top-champ-findings/item-drivers-2026-12-06.json

Kept per driver: kind (aug, magic, shields, marksmen, tanks, ally-*), augment id, rel (lift / the item's base buy rate:
1.0 = twice as likely) and z. Dropped: buyers' win rates split by driver (augment win rates stay off the site) and
buy points. Two drivers of one kind (enemy shield kits, enemy shield items) keep the first, the file's stronger one.
Order is the file's: rel * min(z, 6), strongest first.
"""
import json
import os
import sys

src = sys.argv[1]
d = json.load(open(src))
KIND = {"enemy magic share": "magic", "enemy shield kits": "shields", "enemy shield items / enemy": "shields",
        "enemy marksmen": "marksmen", "enemy tanks": "tanks", "ally marksmen": "ally-marksmen", "ally tanks": "ally-tanks",
        "ally supports": "ally-supports", "ally mages": "ally-mages"}
items = {}
for i, v in d["items"].items():
    out, seen = [], set()
    for x in v["drivers"]:
        if x["driver"].startswith("aug:"):
            k = ("aug", x["id"])
            row = {"aug": x["id"], "rel": x["rel"], "z": x["z"]}
        else:
            kind = KIND.get(x["driver"])
            if kind is None:
                print("unknown driver", x["driver"], file=sys.stderr)
                continue
            k = (kind, None)
            row = {"kind": kind, "rel": x["rel"], "z": x["z"]}
        if k in seen: continue
        seen.add(k)
        out.append(row)
    if out: items[i] = {"name": v["name"], "drivers": out}
res = {
    "source": "research/top-champ-findings/" + os.path.basename(src) + " (why.py), project share, 2026-12-06",
    "about": "Why players buy an item: " + d["method"].split("; buyers'")[0] + ". Pooled across champions, so an item's "
             "drivers apply on every champion that shows it. rel = lift / the item's base buy rate (1.0 = twice as "
             "likely). Correlation, not cause. Buyers' win rates are left out.",
    "games": d["games"], "decisions": d["decisions"], "items": items,
}
json.dump(res, open(os.path.join(os.path.dirname(__file__), "../../web/src/data/item-drivers.json"), "w"), indent=1)
print(len(items), "items", sum(len(v["drivers"]) for v in items.values()), "drivers")
