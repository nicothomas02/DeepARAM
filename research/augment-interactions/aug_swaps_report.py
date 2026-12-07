"""Summarize aug_swaps.py confirm rows: per champion, the usual build's augment value and each confirmed swap's gain,
none, shift (team-frame win points, mean of seeds, with seed noise). Usage: aug_swaps_report.py rows.jsonl aug [real.json]"""
import json, sys, statistics as stt
from collections import defaultdict
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
aug = sys.argv[2]
ct = max(r["trials"] for r in rows)
R = defaultdict(dict)  # champ -> tag -> {aug|none: [wins by seed]}
for r in rows:
    if r["trials"] != ct or not r["res"]: continue
    R[r["champ"]].setdefault(r["tag"], {}).setdefault(r["aug"] or "none", {})[r["seed"]] = r["res"]["win"] * 100
out = {}
for c, tags in R.items():
    u = tags.get("usual")
    if not u or aug not in u or "none" not in u: continue
    seeds = sorted(set(u[aug]) & set(u["none"]))
    augv = stt.mean(u[aug][s] - u["none"][s] for s in seeds)
    sw = []
    for t, v in tags.items():
        if t == "usual" or aug not in v or "none" not in v: continue
        ss = sorted(set(v[aug]) & set(v["none"]) & set(seeds))
        if not ss: continue
        g = [v[aug][s] - u[aug][s] for s in ss]; n = [v["none"][s] - u["none"][s] for s in ss]; sh = [a - b for a, b in zip(g, n)]
        se = (stt.pstdev(g) / max(1, len(g) - 1) ** 0.5) if len(g) > 1 else 0
        sw.append({"swap": t, "gain": stt.mean(g), "none": stt.mean(n), "shift": stt.mean(sh), "se": se, "with": stt.mean(v[aug][s] for s in ss)})
    sw.sort(key=lambda x: -x["gain"])
    out[c] = {"usual_with": stt.mean(u[aug][s] for s in seeds), "usual_none": stt.mean(u["none"][s] for s in seeds), "aug": augv, "swaps": sw}
json.dump(out, open(sys.argv[1].replace(".jsonl", "-report.json"), "w"), indent=1)
for c, v in sorted(out.items(), key=lambda kv: -(kv[1]["swaps"][0]["gain"] if kv[1]["swaps"] else -99)):
    b = v["swaps"][0] if v["swaps"] else None
    print(f"{c:12s} aug {v['aug']:+5.1f} | " + (f"{b['swap']:32s} gain {b['gain']:+5.1f} none {b['none']:+5.1f} shift {b['shift']:+5.1f} se {b['se']:.1f}" if b else "-"))
