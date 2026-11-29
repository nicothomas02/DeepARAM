"""Counterfactual: take the augment-driven players (augment_skew.py) out of the card's inputs in another tree, so its
cards can be dumped and compared (dump-cards.ts, research/build-path/card_fair.py).
    python3 research/rule-audit/apply_augment_free.py <tree> must,items,starts,full
must:   core-strictness.json holds without augment-driven holders; must-have = still 50%+.
items:  single items (data/cn/builds/*.json other): win rate without the driven holders' win rate, games cut.
starts: starting rows the same, by the start item most driven.
full:   six-item builds: win rate moved by the most driven item it holds (its hold points).
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
tree, parts = sys.argv[1], set(sys.argv[2].split(","))
T = json.load(open(os.path.join(HERE, "augment_free_table.json")))
ids = json.load(open(os.path.join(tree, "web/src/data/champion-ids.json")))
B = lambda i: i % 10000
if "must" in parts:
    p = os.path.join(tree, "web/src/data/core-strictness.json"); cs = json.load(open(p)); moved = 0
    for alias, v in cs["champions"].items():
        t = T.get(str(ids.get(alias)), {}).get("hold", {})
        for i, h in list(v["hold"].items()):
            s = t.get(str(B(int(i))), [0, 0])[0]
            v["hold"][i] = round(h * (1 - s) / (1 - h * s), 3)
        new = [int(i) for i, h in sorted(v["hold"].items(), key=lambda x: -x[1]) if h >= 0.5]
        moved += set(new) != set(v["must"]); v["must"] = new
    json.dump(cs, open(p, "w"), separators=(",", ":")); print("must lists changed:", moved)
for alias, cid in ids.items():
    p = os.path.join(tree, f"data/cn/builds/{cid}.json")
    if not os.path.exists(p): continue
    b = json.load(open(p)); t = T.get(str(cid), {}); its = b.get("items", {})
    def fix(r, d, keys):
        best = max(((t.get(d, {}).get(str(B(i)), [0, 0])) for i in keys), key=lambda x: x[0], default=[0, 0])
        s, pts = best
        if not s: return
        if r.get("win_rate") is not None: r["win_rate"] = round(r["win_rate"] - pts / 100, 4)
        if r.get("pooled"): r["pooled"]["win_rate"] = round(r["pooled"]["win_rate"] - pts / 100, 4)
        if r.get("games"): r["games"] = int(r["games"] * (1 - s))
    if "items" in parts:
        for r in its.get("other", []): fix(r, "hold", r["items"])
    if "starts" in parts:
        for r in its.get("starting", []): fix(r, "start", r["items"])
    if "full" in parts:
        for r in its.get("full_builds", []):
            s0 = r.get("games"); fix(r, "hold", r["items"])
            if not s0: r.pop("games", None)
    json.dump(b, open(p, "w"), separators=(",", ":"))
