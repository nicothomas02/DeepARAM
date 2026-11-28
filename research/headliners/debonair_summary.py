#!/usr/bin/env python3
"""Markdown table from debonair_starts.py's per-champion files.

    python3 research/headliners/debonair_summary.py OUT_DIR
"""
import json, os, sys
import sim_common as C

nm = lambda c: " + ".join(C.ITEMS[k]["name"] for k in c)


def main(d):
    rows = {f[:-5]: json.load(open(os.path.join(d, f))) for f in sorted(os.listdir(d)) if f.endswith(".json")}
    print("| Champion | Card start | Gold | Best start (sim) | vs card start | Best start that stays on the path | vs card start | Current rule (card start + first item's parts) | vs card start |")
    print("|---|---|---|---|---|---|---|---|---|")
    agg = {}
    for n, r in rows.items():
        for b, v in r["budgets"].items():
            first = b == "1400"
            print(f"| {n if first else ''} | {nm(r['start']) if first else ''} | {int(b):,} | {nm(v['best'])} | {v['best_gain']:+.0%} | "
                  f"{nm(v['best_onpath']) if v['best_onpath'] else '-'} | {v['onpath_gain']:+.0%} | "
                  f"{nm(v['rule']) if v.get('rule') else '-'} | {v['rule_gain']:+.0%} |" if v.get("rule") else
                  f"| {n if first else ''} | {nm(r['start']) if first else ''} | {int(b):,} | {nm(v['best'])} | {v['best_gain']:+.0%} | "
                  f"{nm(v['best_onpath']) if v['best_onpath'] else '-'} | {(v['onpath_gain'] or 0):+.0%} | - | - |")
            a = agg.setdefault(b, {"best": [], "onpath": [], "rule": [], "guardian": 0, "n": 0})
            a["best"].append(v["best_gain"]); a["onpath"].append(v["onpath_gain"] or 0); a["n"] += 1
            a["guardian"] += any(k.startswith("guardians_") for k in v["best"])
            if v.get("rule_gain") is not None:
                a["rule"].append(v["rule_gain"])
    print()
    print("| Gold | Champions | Best start: median gain | On-path best: median | Current rule: median | Best start holds a Guardian item |")
    print("|---|---|---|---|---|---|")
    med = lambda v: sorted(v)[len(v) // 2] if v else 0
    for b, a in agg.items():
        print(f"| {int(b):,} | {a['n']} | {med(a['best']):+.0%} | {med(a['onpath']):+.0%} | {med(a['rule']):+.0%} | {a['guardian']} of {a['n']} |")


if __name__ == "__main__":
    main(sys.argv[1])
