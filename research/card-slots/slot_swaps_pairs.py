"""Card slot swaps, step 1 of 3 (Nico 2026-12-04): real-data candidates.

A "later" option is a candidate for a 5th/6th card item's slot when the champion's own players win clearly more with
it than with that card item: lead 1+ pt, 3+ standard errors (both rows' sampling error), 1,000+ games and 0.5%+ pick.
Real data alone flags 143 champions (an item's win rate leans on when it's bought), so step 2 checks each candidate
in the simulator (slot_swaps_sim.py), and step 3 (slot_swaps_data.py) keeps those both agree on.

    cards.json: [{id, core, full, later}] item ids per champion from /data/overlay.json (the app feed)
    python research/card-slots/slot_swaps_pairs.py cards.json pairs.json
"""
import json, math, sys

cards = json.load(open(sys.argv[1]))
ids = json.load(open("web/src/data/champion-ids.json"))
out = []
for c in cards:
    try:
        d = json.load(open(f"data/cn/builds/{ids[c['id']]}.json"))
    except Exception:
        continue
    rows = {r["items"][0] % 10000: r for r in d["items"].get("other") or [] if r.get("games")}
    for f in c["full"]:
        rf = rows.get(f % 10000)
        if not rf:
            continue
        for l in c["later"]:
            rl = rows.get(l % 10000)
            if not rl or l in c["full"] or l in c["core"] or rl["games"] < 1000 or rl["pick_rate"] < 0.005:
                continue
            diff = rl["win_rate"] - rf["win_rate"]
            se = math.sqrt(rl["win_rate"] * (1 - rl["win_rate"]) / rl["games"] + rf["win_rate"] * (1 - rf["win_rate"]) / rf["games"])
            if diff >= 0.01 and diff / se >= 3:
                out.append(dict(champ=c["id"], core=c["core"], full=c["full"], f=f, l=l, diff=round(diff * 100, 2), z=round(diff / se, 1)))
json.dump(out, open(sys.argv[2], "w"))
print(len(out), "candidates")
