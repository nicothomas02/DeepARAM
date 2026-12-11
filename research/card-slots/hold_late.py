"""Hold the 24 card swaps whose new item is bought later than the card item (why-1211.json "buy slot +"),
reverting those slots to main's value. Nico 2026-12-11 "Merge" -> the other swaps ship now; these follow
in a separate PR (late-slot test: all 24 still clear after the per-slot correction)."""
import json, subprocess, sys
P = "web/src/data/card-slot-swaps.json"
data = json.load(open(P)); new = data["champions"]
old = json.loads(subprocess.check_output(["git", "show", "origin/main:" + P]))["champions"]
cids = {k.lower(): str(v) for k, v in json.load(open("web/src/data/champion-ids.json")).items()}
items = json.load(open("web/public/assets/dd/16.24.1/data/en_US/item.json"))["data"]
ids = {}
for i in sorted(items, key=int, reverse=True):
    ids[items[i]["name"]] = str(int(i) % 10000) if int(i) >= 10000 else i
why = json.load(open("research/card-slots/why-1211.json"))
late = [r for r in why if any(x.startswith("buy slot +") for x in r["diffs"])]
held = []
for r in late:
    cid = cids[r["champ"]]; card = ids[r["card"]]; it = ids[r["item"]]
    row = new.get(cid, {})
    assert str(row.get(card)) == it or row.get(card) == int(it), (r, row)
    if card in old.get(cid, {}): row[card] = old[cid][card]
    else: del row[card]
    if not row: new.pop(cid, None)
    held.append([r["champ"], r["card"], r["item"]])
json.dump(data, open(P, "w"), indent=0)
json.dump(held, open("research/card-slots/held-late-1211.json", "w"), indent=1)
print(len(held), "held")
