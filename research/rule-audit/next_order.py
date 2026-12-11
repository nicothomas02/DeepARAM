"""Reads next_order.ts output (JSON lines) and answers two questions, both within champion x k cells:
1. Each rule: in moments where switching it off changes the engine's next legendary, did players who bought the
   rule's pick win more than players who bought the item the engine would pick without it? (lead in win points, SE)
2. The apps' Next list: how often does score order (DeepScore on the champion) put a different item first than
   today's order, and did players who bought the score-first item win more than those who bought today's first?
   python3 research/rule-audit/next_order.py next0.jsonl [next1.jsonl ...] > out.json
"""
import json, sys, math
from collections import defaultdict

def h2h(pairs):
    """pairs: (cell, group 'a'|'b', win). Pooled within-cell difference a - b, weighted n_a n_b/(n_a+n_b)."""
    cells = defaultdict(lambda: {"a": [], "b": []})
    for cell, g, w in pairs: cells[cell][g].append(1 if w else 0)
    num = den = var = 0.0; na = nb = 0
    for c in cells.values():
        a, b = c["a"], c["b"]
        if not a or not b: continue
        w = len(a) * len(b) / (len(a) + len(b))
        ma, mb = sum(a) / len(a), sum(b) / len(b)
        num += w * (ma - mb); den += w
        p = (sum(a) + sum(b)) / (len(a) + len(b))
        var += w * w * p * (1 - p) * (1 / len(a) + 1 / len(b))
        na += len(a); nb += len(b)
    if not den: return None
    return {"lead_pts": round(100 * num / den, 1), "se": round(100 * math.sqrt(var) / den, 1), "on_buyers": na, "off_buyers": nb}

def main():
    rows = [json.loads(l) for f in sys.argv[1:] for l in open(f)]
    out = {"states": len(rows), "rules": {}}
    rules = sorted({r for x in rows for r in x["off"]})
    for rule in rules:
        pairs = []
        changed = 0
        for x in rows:
            o = x["off"].get(rule)
            if o is None or o == x["next"]: continue
            changed += 1
            cell = f'{x["champ"]} {x["k"]}'
            if x["real"] == x["next"]: pairs.append((cell, "a", x["win"]))
            elif x["real"] == o: pairs.append((cell, "b", x["win"]))
        out["rules"][rule] = {"next_changed": changed, "rule_pick_vs_without": h2h(pairs)}

    # Next list: today's order vs DeepScore order among the same candidates (unscored items keep their place at the end)
    diff = 0; pairs = []; moved = []
    for x in rows:
        site, sc = x["site"], x["sc"]
        if len(site) < 2: continue
        order = sorted(range(len(site)), key=lambda i: (-(sc[i] if sc[i] is not None else -1e9), i))
        first_score = site[order[0]]
        moved.append(sum(1 for i, j in enumerate(order) if i != j))
        if first_score == site[0]: continue
        diff += 1
        cell = f'{x["champ"]} {x["k"]}'
        if x["real"] == first_score: pairs.append((cell, "a", x["win"]))
        elif x["real"] == site[0]: pairs.append((cell, "b", x["win"]))
    lists = sum(1 for x in rows if len(x["site"]) >= 2)
    out["next_list"] = {
        "lists": lists, "first_differs": diff, "first_differs_share": round(diff / max(1, lists), 3),
        "mean_items_moved": round(sum(moved) / max(1, len(moved)), 2),
        "score_first_vs_today_first": h2h(pairs),
    }
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
