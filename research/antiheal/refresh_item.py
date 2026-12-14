# Patch-day refresh of web/src/data/build-who.json (tools/patch-tables): the Grievous Wounds item each champion's players
# buy most, recounted on AramHex's latest patch the way rank.py counts it. The anti-heal and Serpent's Fang reach
# scores come from the owner's archive games (real.py, rank.py, export_site.py), not from a patch, and are kept as they
# are; rerun that pipeline on the XPS to refresh them.
import collections
import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "web/src/data/build-who.json")
GW = (3165, 3033, 6609, 3075, 3011)  # Morellonomicon, Mortal Reminder, Chempunk Chainsword, Thornmail, Chemtech Putrifier


def main():
    latest = json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))["latest"]
    items = json.load(open(os.path.join(ROOT, "data/aramhex/patches", latest, "items.json")))
    ids = json.load(open(os.path.join(ROOT, "web/src/data/champion-ids.json")))
    doc = json.load(open(OUT))
    changed = 0
    for alias in doc["item"]:
        h = items.get(str(ids[alias]))
        if not h:
            continue
        c = collections.Counter()
        for k, v in h["items"].items():
            k = int(k)
            c[k % 10000 if k >= 100000 else k] += v[0]
        best = max(GW, key=lambda i: c.get(i, 0))
        if c.get(best, 0) > 0 and best != doc["item"][alias]:
            doc["item"][alias] = best
            changed += 1
    doc["patch"] = latest
    with open(OUT, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
        f.write("\n")
    print(f"build-who.json: patch {latest}, {changed} Grievous Wounds items changed")


if __name__ == "__main__":
    main()
