#!/usr/bin/env python3
"""Write web/src/data/style-tab-sim.json from tab_report.py's judged rows (Nico 2026-12-05: "each build tab default to
DeepScore recommended (win rate and simulator tested) but also have option to show most popular").

Per champion and style tab, the item swaps (popular item -> simulator item, matched by base id) of rows judged
  ship       real games agree and the simulator gains past noise: the tab's recommended (DeepBuild) path
  projected  the simulator gains but real games are too thin to test: shown only behind the Popular toggle, labeled
Swaps pair each dropped item with an added one in the tab's own order, so the path keeps its buy order; the site
applies them to the tab's live path (lib/champion-page.ts styleTabSim) and skips any whose item left the path.

    python3 research/page-review/tab_sim_data.py report.json pages.json web/src/data/style-tab-sim.json
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), "research", "fun-builds"))
import ceiling as cl  # noqa: E402


def main():
    rows = json.load(open(sys.argv[1]))
    pages = {c["alias"]: c for c in json.load(open(sys.argv[2]))["champions"]}
    out = {}
    for r in rows:
        if r["verdict"] not in ("ship", "projected"):
            continue
        p = pages[r["alias"]]
        # the champion's own item ids (Mayhem variants) where it has rows, else the sim's
        own = {x["items"][0] % 10000: x["items"][0] for x in p["items"] if len(x["items"]) == 1}
        rid = lambda k: own.get(cl.ITEMS[k]["id"] % 10000, cl.ITEMS[k]["id"])
        tab, opt = r["tab"][1:], r["opt"][1:]
        drop = [k for k in tab if k not in opt]
        add = [k for k in opt if k not in tab]
        swaps = [[cl.ITEMS[d]["id"] % 10000, rid(a)] for d, a in zip(drop, add)]
        extra = [rid(a) for a in add[len(drop):]]
        out.setdefault(str(r["id"]), {})[r["style"]] = {
            "verdict": r["verdict"], "gain": round(r["gain"], 1), "lo": round(r["lo"], 1),
            "swaps": swaps, **({"extra": extra} if extra else {}),
            "real_z": r["z_real"],
        }
    doc = {
        "about": "Style tab DeepBuilds (Nico 2026-12-05, AP Zeri: Nashor's over Malignance). research/page-review/tab_optimize.py "
                 "searches each non-main build tab's best items within its style in the simulator (same augments, 30 enemy "
                 "teams x skirmish + 5v5); tab_report.py judges them: ship = gain's 95% lower bound 5%+, the added items have "
                 "1,000+ games and 0.5%+ of the champion's games and win at least as often as the dropped same-style items, "
                 "no dropped item the simulator undervalues (stacking, mana, ally buffs) and no on-hit item it over-credits; "
                 "projected = as ship but real games too thin or an over-credited item. Tank and enchanter tabs not judged. "
                 "swaps: [popular base id, simulator item id] applied in the tab's order.",
        "champions": out,
    }
    json.dump(doc, open(sys.argv[3], "w"), indent=1)
    n = sum(len(v) for v in out.values())
    print(f"{n} tabs on {len(out)} champions ({sum(1 for v in out.values() for x in v.values() if x['verdict'] == 'ship')} ship)")


if __name__ == "__main__":
    main()
