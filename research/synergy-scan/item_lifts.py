#!/usr/bin/env python3
"""Items that win more, or less, than usual next to an augment: the item's win rate among the augment's holders against
the two added up (logit scale), pooled over champions, on each patch given.

    python3 research/synergy-scan/item_lifts.py raw_items.json:16.24 [raw_items_old.json:16.23] [--augment "Tooth Fairy"]
"""
import argparse, collections, json, math, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import load, logit, pool

ap = argparse.ArgumentParser(); ap.add_argument("tables", nargs="+"); ap.add_argument("--augment", action="append", default=[]); ap.add_argument("--top", type=int, default=30)
args = ap.parse_args()
names = {int(k): v for k, v in load(os.path.join(ROOT, "web/src/data/augment-names.json")).items()}
champs = {str(v): k for k, v in load(os.path.join(ROOT, "web/src/data/champion-ids.json")).items()}
items = {}
for k, v in load(os.path.join(ROOT, "simulator/data/items.json")).get("items", {}).items():
    if str(v.get("id", "")).isdigit(): items[int(v["id"])] = v.get("name", k)
tabs = []
for spec in args.tables:
    path, version = spec.rsplit(":", 1)
    perf, tab = load(os.path.join(ROOT, f"data/cn/augment_perf/{version}.json"))["champions"], collections.defaultdict(dict)
    for cid, c in load(path)["champions"].items():
        base = perf[cid]["win_rate"]; own = {a: base + l for a, _g, l, *_ in perf[cid]["augments"]}; usual = {r[0]: r[3] for r in c["base"]}
        for a, rows in c["augments"].items():
            for i, _s, n, w in rows:
                if int(a) in own and i in usual and i in items and n >= 500 and 0 < w < 1:
                    e = 1 / (1 + math.exp(logit(base) - logit(own[int(a)]) - logit(usual[i])))
                    tab[(int(a), i)][cid] = (100 * (w - e), 1e4 * w * (1 - w) / n, n)
    tabs.append(tab)
out = []
for k in set.intersection(*(set(t) for t in tabs)):
    if any(len(t[k]) < 5 for t in tabs): continue
    got = [pool(list(t[k].values())) for t in tabs]
    w = [s ** -2 for _, s, _ in got]; m = sum(x[0] * y for x, y in zip(got, w)) / sum(w)
    if any(x[0] * m <= 0 for x in got): continue
    out.append((m, 1.96 * sum(w) ** -0.5, [round(x[0], 1) for x in got], k, tabs[0][k]))
show = lambda o: f"{o[0]:+.1f}±{o[1]:.1f} {o[2]} ch{len(o[4])} {sum(r[2] for r in o[4].values()) // 1000}k {names.get(o[3][0])} x {items[o[3][1]]}"
if args.augment:
    for a in args.augment:
        rows = sorted((o for o in out if names.get(o[3][0]) == a), key=lambda o: -o[0]); print("==", a); print("\n".join(map(show, rows[:14] + rows[-14:])))
else:
    print(len(out), "augment x item pairs"); out.sort(key=lambda o: -(o[0] - o[1])); print("\n".join(map(show, out[:args.top])))
    out.sort(key=lambda o: o[0] + o[1]); print("WORSE"); print("\n".join(map(show, out[:args.top])))
