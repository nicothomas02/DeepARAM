"""Next-item list orders compared on the archive replay (next_order.ts without rules + slot_scores.ts):
today (site order), plain DeepScore, slot-aware DeepScore (the card's cores for slots 2-3, its later-slot rows for
4-6, else the item's DeepScore). For each: how often its first item differs from today's, the fair test (players who
bought the list's first item minus the rest, within champion x k), and head-to-head vs today's first where they differ.
   python3 next_variants.py slot-scores.json nextb0.jsonl ... > out.json
"""
import json, sys, math
from collections import defaultdict
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from next_order import h2h  # noqa: E402

S = json.load(open(sys.argv[1]))
rows = [json.loads(l) for f in sys.argv[2:] for l in open(f)]

def plain(x, i):
    v = S.get(x["champ"], {}).get("items", {}).get(str(i))
    return v[0] if v else None

def slot_aware(x, i):
    c = S.get(x["champ"], {})
    own = set(x["owned"])
    k = x["k"]
    if k <= 2:
        best = [co["ds"] for co in c.get("cores", []) if co["ds"] is not None and own | {i} <= set(co["items"])]
        if best: return max(best)
    else:
        for co in c.get("cores", []):
            if set(co["items"]) <= own:
                for sl in co["slots"]:
                    if sl["slot"] == k + 1:
                        for it, ds, g in sl["items"]:
                            if it == i and ds is not None: return ds
    return plain(x, i)

def order(x, f):
    sc = [f(x, i) for i in x["site"]]
    return [x["site"][j] for j in sorted(range(len(sc)), key=lambda j: (-(sc[j] if sc[j] is not None else -1e9), j))]

def fair(firsts):
    cells = defaultdict(lambda: [[], []])
    for x, f in zip(rows, firsts):
        if f is None: continue
        cells[f'{x["champ"]} {x["k"]}'][1 if x["real"] == f else 0].append(1 if x["win"] else 0)
    num = den = 0.0; foll = 0
    for a, b in cells.values():
        foll += len(b)
        if a and b:
            w = len(a) * len(b) / (len(a) + len(b)); num += w * (sum(b) / len(b) - sum(a) / len(a)); den += w
    return {"fair_pp": round(100 * num / (den or 1), 2), "followers": foll}

out = {"states": len(rows)}
today = [x["site"][0] if x["site"] else None for x in rows]
out["today"] = fair(today)
for name, f in [("plain_deepscore", plain), ("slot_aware", slot_aware)]:
    firsts = [order(x, f)[0] if x["site"] else None for x in rows]
    pairs = []
    differ = 0
    for x, a, t in zip(rows, firsts, today):
        if a is None or a == t: continue
        differ += 1
        cell = f'{x["champ"]} {x["k"]}'
        if x["real"] == a: pairs.append((cell, "a", x["win"]))
        elif x["real"] == t: pairs.append((cell, "b", x["win"]))
    out[name] = {**fair(firsts), "first_differs": differ, "vs_today_where_differs": h2h(pairs)}
print(json.dumps(out, indent=1))
