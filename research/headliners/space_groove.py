#!/usr/bin/env python3
"""Space Groove (+1,000 gold once out of base): is a Guardian start still worth it? (simulated, estimated)

At the first shop visit (first death, median 2:16, gold 2,372 + 1,000 from the disco ball: first_shop.json) a start
whose 1,400 all builds into the first Legendary can finish it; a Guardian start holds 950 that doesn't.
Fight at level 6 (Q3 W2 E1 R1 kits from early_kits.py) against teams of five where every enemy holds its own card
first item (everyone got the 1,000). Mine: (A) the first item finished, (B) the Guardian kept + the first item's
biggest parts that fit the median 2,422 gold left. Score = damage per life.

    OVERLAY=... python3 research/headliners/space_groove.py EARLY6_DIR [champ,...]
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
import sim_common as C
import debonair_starts as D

GUARDIAN = {"ad": "guardians_blade", "ap": "guardians_orb", "tank": "guardians_horn"}


def team_with_first_items(ov, exclude, n=2, seed=7):
    out = []
    for t in C.early_teams(ov, n=n, seed=seed, exclude=exclude):
        mem = []
        for m in t.split(","):
            name = m.split(":")[0]
            legs = D.legendaries(ov[name])
            mem.append(f"{name}:items={legs[0]}" if legs else m)
        out.append(",".join(mem))
    return out


def champ(args):
    name, ov, early = args
    legs = D.legendaries(ov[name])
    p1 = legs[0]
    start = [k for k in (C.sim_key(x) for x in ov[name]["start"]) if k]
    g = next((k for k in start if k.startswith("guardians_")), None)
    if not g:
        st = C.ITEMS[p1]["stats"]
        g = GUARDIAN["ap"] if st.get("ap", 0) > st.get("ad", 0) else GUARDIAN["ad"] if st.get("ad", 0) else GUARDIAN["tank"]
    left, parts = 2422, []
    for k in sorted(C.recipe(p1, 1), key=lambda k: -C.ITEMS[k]["cost"]):
        if C.ITEMS[k]["cost"] <= left:
            parts.append(k); left -= C.ITEMS[k]["cost"]
    teams = team_with_first_items(ov, name)
    a = [C.run(name, [p1], level=6, team=t, trials=2000, game_data=early) for t in teams]
    b = [C.run(name, [g] + parts, level=6, team=t, trials=2000, game_data=early) for t in teams]
    da = sum(x["damage_per_fight"] for x in a) / len(a); db = sum(x["damage_per_fight"] for x in b) / len(b)
    return name, {"first_item": p1, "cost": C.ITEMS[p1]["cost"], "guardian": g, "parts": parts,
                  "item_vs_guardian_parts": round(da / db - 1, 3)}


def main():
    early = sys.argv[1]
    ov = C.overlay()
    names = sys.argv[2].split(",") if len(sys.argv) > 2 else sorted(ov)
    with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        res = dict(ex.map(champ, [(n, ov, early) for n in names if n in ov and D.legendaries(ov[n])]))
    json.dump(res, open(os.path.join(C.HERE, "space_groove.json"), "w"), indent=1)
    print("| Champion | First item (cost) | Guardian start's level-6 kit | First item finished vs Guardian + parts (damage per life) |")
    print("|---|---|---|---|")
    for n, r in res.items():
        print(f"| {n} | {C.ITEMS[r['first_item']]['name']} ({r['cost']:,}) | {C.ITEMS[r['guardian']]['name']} + {', '.join(C.ITEMS[k]['name'] for k in r['parts']) or 'nothing'} | {r['item_vs_guardian_parts']:+.0%} |")


if __name__ == "__main__":
    main()
