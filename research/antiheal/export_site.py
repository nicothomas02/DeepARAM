# Writes web/src/data/build-who.json for the site's Best pick tab: each champion's anti-heal reach score (0-100,
# percentile), the Grievous Wounds item its players buy most, the Serpent's Fang score for AD champions, and the games
# each score is measured on (the full tables under Tier List > Champions > Anti-heal & anti-shield, 2026-12-11).
import json, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
R = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rankings.json")))
ITEM = {"Morellonomicon": 3165, "Mortal Reminder": 3033, "Chempunk Chainsword": 6609, "Thornmail": 3075, "Chemtech Putrifier": 3011}
names = json.load(open(ROOT + "/web/src/data/champion-names.json"))
ids = json.load(open(ROOT + "/web/src/data/champion-ids.json"))
alias = {}
for k, v in names.items():
    if k in ids and (v not in alias or alias[v] not in ids): alias[v] = k  # the site's alias (FiddleSticks)
# rank.py's Serpent's Fang group: AD champions, at least this share of their damage physical. Written out so the site
# says which champions the table leaves out and why (BuildWho.tsx), without its own copy of the rule.
FANG_MIN_PHYSICAL = 0.5
out = {"patch": "16.23", "antiheal": {}, "item": {}, "fang": {}, "games": {}, "fang_min_physical": FANG_MIN_PHYSICAL}
for x in R["rows"]:
    a = alias.get(x["name"]) or x["name"].replace(" ", "").replace("'", "").replace(".", "")
    assert a in ids, x["name"]
    out["antiheal"][a] = x["antiheal"]
    out["games"][a] = x["games"]
    if x.get("item"): out["item"][a] = ITEM[x["item"]]
    if x.get("fang_ad") is not None: out["fang"][a] = x["fang_ad"]
    assert (x.get("fang_ad") is not None) == (x["phys_share"] >= FANG_MIN_PHYSICAL), x["name"]
json.dump(out, open(ROOT + "/web/src/data/build-who.json", "w"), separators=(",", ":"), sort_keys=True)
print(len(out["antiheal"]), len(out["fang"]))
