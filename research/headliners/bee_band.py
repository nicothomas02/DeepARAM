#!/usr/bin/env python3
"""The Bee Band: what honey adds, and whether Circle of Death gets more from it (simulated, estimated).

Wiki (ARAM: Mayhem, read 2026-11-28): every 3-10 s a bee or honey flies across the map; champions in its path
are hit. Honey heals 15% max Health (+25 gold), Giga Honey 30% (+100 gold); bees deal 10% / 20% max Health true
damage. How often one champion is hit is not published: the sims assume one honey every HONEY_S seconds of fight
(20 and 40 tested), as a timer heal of 15% max Health. Circle of Death (sim: 70% of healing as magic damage to the
nearest enemy). Each champion uses its site card build, no other augments, default enemy pool, level 18.

    OVERLAY=... SIMBUILDS=sim-builds.json python3 research/headliners/bee_band.py OUT_DIR
"""
import json, os, shutil, sys
from concurrent.futures import ThreadPoolExecutor
import sim_common as C

CHAMPS = ["Sion", "Chogath", "DrMundo", "Malphite", "Sejuani", "Darius", "Garen", "Volibear", "Vladimir", "Swain",
          "Aurora", "Lux", "Karthus", "Jinx", "Ezreal", "Soraka", "Sona", "Zed", "Nilah", "Yasuo"]


def main(out):
    if os.path.exists(out):
        shutil.rmtree(out)
    shutil.copytree(os.path.join(C.SIM, "data"), out)
    hl = json.load(open(os.path.join(out, "headliners.json")))
    for s in (20, 40):
        hl["augments"][f"honey_{s}"] = {"name": f"Honey every {s} s (stand-in)", "headliner": "anvil",
                                        "effects": {"trig_on": 7, "trig_cd": s, "trig_type": 1, "trig_heal_own_hp": 0.15}}
    json.dump(hl, open(os.path.join(out, "headliners.json"), "w"), indent=1)
    sb = json.load(open(os.environ["SIMBUILDS"]))["champions"]
    jobs = []
    for ch in CHAMPS:
        items = [C.BY_ID[i] for i in sb[ch.lower()]["items"] if i in C.BY_ID][:6]
        for honey in (None, "honey_20", "honey_40"):
            for cod in (False, True):
                jobs.append((ch, items, honey, cod))

    def go(j):
        ch, items, honey, cod = j
        s = C.run(ch, items, augs=["circle_of_death"] if cod else [], extra=[honey] if honey else [], trials=3000,
                  game_data=out, sets=None)
        return ch, honey, cod, s
    with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        res = list(ex.map(go, jobs))
    tab = {(ch, honey, cod): s for ch, honey, cod, s in res}
    print("| Champion | Damage taken per life | Honey /20 s: damage per life | Honey /40 s | Circle of Death, no honey | CoD + honey /20 s | CoD's extra gain from honey |")
    print("|---|---|---|---|---|---|---|")
    for ch in CHAMPS:
        g = lambda h, cod: tab[(ch, h, cod)]["damage_per_fight"]
        b, h, h4, cd, chh = g(None, False), g("honey_20", False), g("honey_40", False), g(None, True), g("honey_20", True)
        print(f"| {ch} | {tab[(ch, None, False)]['damage_taken']:.0f} | {h / b - 1:+.1%} | {h4 / b - 1:+.1%} | {cd / b - 1:+.1%} | {chh / b - 1:+.1%} | {(chh / h - 1) - (cd / b - 1):+.1%} pts |")
    json.dump({f"{k[0]}|{k[1]}|{k[2]}": v for k, v in tab.items()}, open(os.path.join(C.HERE, "bee_band_runs.json"), "w"), indent=0)


if __name__ == "__main__":
    main(sys.argv[1])
