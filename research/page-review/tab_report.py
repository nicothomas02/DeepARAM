#!/usr/bin/env python3
"""Judge tab_optimize.py's simulator paths against real games and known simulator blind spots.

    python3 research/page-review/tab_report.py /tmp/page-review/pages.json /tmp/page-review/tabs [--json out.json]

Per tab, the items the search adds and drops, each with its real numbers on that champion (all its games: pick share,
games, win rate). Verdict:
  ship       simulator gain's lower bound >= MIN_GAIN, no added item clearly loses to the dropped ones in real games,
             and no dropped item is one the simulator is known to undervalue
  projected  as ship, but an added item is below the own-item bar (1,000 games and 0.5% of games), or is an on-hit item
             the simulator over-credits (BotRK, Kraken, Terminus, Rageblade): shown as Projected
  hold-real  real games point the other way (an added item's win rate below a dropped one's by 2+ SE): Nico's 12-04
             rule, a simulator-only change real games lean against stays unmerged
  hold-sim   a dropped item is one the simulator undervalues (items that grow while held / mana stacking, ally buffs)
  small      gain below MIN_GAIN
  not-judged tank and enchanter tabs: the search maximises damage, not their job
"""
import json, math, os, sys

MIN_GAIN = 5.0
OWN_MIN, OWN_SHARE = 1000, 0.005
# simulator blind spots (memory: slot-swaps, sim-calibration): stacks undercounted, ally effects unmodeled
UNDERVALUED = {"hubris", "heartsteel", "rod_of_ages", "archangels", "manamune", "winters_approach", "tear", "seraphs",
               "muramana", "fimbulwinter", "redemption", "ardent_censer", "shurelyas", "knights_vow", "zekes", "locket",
               "moonstone", "echoes_of_helia", "dawncore", "flowing_water", "mikaels", "bandlepipes", "imperial_mandate"}
# simulator over-credits on-hit holders (default-build-audit: BotRK +2.55, Kraken +1.54, Terminus +2.47, Rageblade +2.85)
OVERVALUED = {"botrk", "kraken", "terminus", "rageblade"}


def main():
    pages = {c["alias"]: c for c in json.load(open(sys.argv[1]))["champions"]}
    d = sys.argv[2]
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "research", "fun-builds"))
    import ceiling as cl
    id_of = {k: i["id"] for k, i in cl.ITEMS.items()}
    rows = []
    for f in sorted(os.listdir(d)):
        r = json.load(open(os.path.join(d, f)))
        p = pages.get(r["alias"])
        if not p:
            continue
        single = {x["items"][0] % 100000: x for x in p["items"] if len(x["items"]) == 1}
        real = lambda k: single.get(id_of.get(k, -1)) or single.get(id_of.get(k, -1) % 10000)
        for t in r["tabs"]:
            add = [k for k in t["opt"][1:] if k not in t["tab"][1:]]
            drop = [k for k in t["tab"][1:] if k not in t["opt"][1:]]
            info = lambda k: (lambda x: None if not x else {"pick": round(x["pickRate"], 4), "games": x["games"], "wr": round(x["winRate"], 4)})(real(k))
            A, D = {k: info(k) for k in add}, {k: info(k) for k in drop}
            def wr_se(xs):
                xs = [x for x in xs if x and x["games"]]
                if not xs: return None
                g = sum(x["games"] for x in xs)
                w = sum(x["wr"] * x["games"] for x in xs) / g
                return w, math.sqrt(w * (1 - w) / g)
            # Real check on same-style items only: an item's win rate is over all the champion's games, so a crit item
            # dropped from an AP tab carries crit players' results. Off-style items leave the tab by Nico's 12-04 rule
            # (each style's slots stay in that style, Seraphine's Moonstone), not by this comparison.
            ins = lambda k: t["style"] in cl.item_styles(cl.ITEMS[k].get("roles") or [cl.ITEMS[k].get("role")]) if k in cl.ITEMS else False
            off = [k for k in drop if not ins(k)]
            a, dd = wr_se([x for k, x in A.items() if ins(k)]), wr_se([x for k, x in D.items() if ins(k)])
            z = None if not a or not dd else (a[0] - dd[0]) / math.hypot(a[1], dd[1])
            thin = [k for k, x in A.items() if not x or x["games"] < OWN_MIN or x["pick"] < OWN_SHARE]
            blind = [k for k in drop if k in UNDERVALUED]
            over = [k for k in add if k in OVERVALUED]
            if t["style"] in ("tank", "enchanter"):
                v = "not-judged"  # the search maximises damage; a tank or enchanter tab's job (soak, ally buffs) isn't its aim
            elif t["lo"] < MIN_GAIN:
                v = "small"
            elif blind:
                v = "hold-sim"
            elif z is not None and z < 0:
                v = "hold-real"
            elif thin or over:
                v = "projected"
            else:
                v = "ship"
            rows.append({"alias": r["alias"], "id": r["id"], "style": t["style"], "niche": t["niche"], "gain": t["gain"], "lo": t["lo"],
                         "add": A, "drop": D, "z_real": None if z is None else round(z, 1), "thin": thin, "blind": blind, "over": over, "off_style_dropped": off,
                         "verdict": v, "tab": t["tab"], "opt": t["opt"], "augs": t["augs"]})
    if len(sys.argv) > 3:
        json.dump(rows, open(sys.argv[3], "w"), indent=1)
    nm = lambda ks: ", ".join(cl.NAME.get(k, k) for k in ks)
    for v in ("ship", "projected", "hold-real", "hold-sim", "small", "not-judged"):
        sub = [x for x in rows if x["verdict"] == v]
        print(f"\n## {v} ({len(sub)})")
        for x in sub:
            print(f"- {x['alias']} {x['style']}: {x['gain']:+.0f}% (lo {x['lo']:+.0f}) +[{nm(x['add'])}] -[{nm(x['drop'])}] real z {x['z_real']}"
                  + (f" thin {nm(x['thin'])}" if x['thin'] else "") + (f" blind {nm(x['blind'])}" if x['blind'] else "") + (f" over {nm(x['over'])}" if x['over'] else "") + (f" off-style out {nm(x['off_style_dropped'])}" if x['off_style_dropped'] else ""))


if __name__ == "__main__":
    main()
