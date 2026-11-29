#!/usr/bin/env python3
"""True Damage: does a crit anvil let Nilah drop crit items (Hubris / Death's Dance / Ravenous)? (simulated, estimated)

The simulator has no Nilah passive, so this adds it per build as a hidden augment (wiki, read 2026-11-28):
armor penetration 0.3% per 1% crit chance; attacks and Formless Blade heal 0.2% per 1% crit (as life steal here);
Formless Blade +0-70% damage by crit chance, scaled by crit damage (here 0.7 x crit x crit multiplier / 2.0).
Crit counts items + anvil, capped at 100%. Level 18 full builds, no augments, default enemy pool.

    python3 research/headliners/nilah_anvil.py OUT_DIR
"""
import json, os, shutil, sys
from concurrent.futures import ThreadPoolExecutor
import sim_common as C

BUILDS = {
    "Card crit path": ["collector", "gluttonous", "infinity_edge", "lord_dominiks", "bloodthirster", "navori"],
    "Crit, Shieldbow": ["collector", "gluttonous", "infinity_edge", "shieldbow", "lord_dominiks", "bloodthirster"],
    "2 crit + DD + Ravenous": ["collector", "gluttonous", "infinity_edge", "deaths_dance", "ravenous", "bloodthirster"],
    "Hubris + 2 crit + DD + Ravenous": ["hubris", "gluttonous", "collector", "infinity_edge", "deaths_dance", "ravenous"],
    "Hubris, no crit (DD, Ravenous, Serylda's, BT)": ["hubris", "gluttonous", "deaths_dance", "ravenous", "seryldas", "bloodthirster"],
    "Hubris, no crit (DD, Ravenous, Sterak's, Serylda's)": ["hubris", "gluttonous", "ravenous", "deaths_dance", "steraks", "seryldas"],
}
ANVILS = [None, "shard_s_crit", "shard_g_crit", "shard_p_critdmg", "shard_g_ad", "shard_g_might"]
BASE_MULT = 2.0


def main(out):
    if os.path.exists(out):
        shutil.rmtree(out)
    shutil.copytree(os.path.join(C.SIM, "data"), out)
    hl = json.load(open(os.path.join(out, "headliners.json")))
    shards = hl["augments"]
    jobs = []
    for bname, items in BUILDS.items():
        for anv in ANVILS:
            crit = sum(C.ITEMS[k]["stats"].get("crit", 0) for k in items) + (shards[anv]["stats"].get("crit", 0) if anv else 0)
            cd = sum(C.ITEMS[k]["stats"].get("crit_damage", 0) for k in items) + (shards[anv]["stats"].get("crit_damage", 0) if anv else 0)
            c = min(crit, 1.0)
            key = f"nilah_p_{bname[:6]}_{anv}".replace(" ", "_").replace("'", "").replace(",", "")
            shards[key] = {"name": "Nilah passive (sim stand-in)", "headliner": "anvil",
                           "stats": {"armor_pen": round(0.3 * c, 4), "lifesteal": round(0.2 * c, 4)},
                           "effects": {"amp_q": round(0.7 * c * (BASE_MULT + cd) / BASE_MULT, 4)}}
            jobs.append((bname, anv, items, key, crit))
    json.dump(hl, open(os.path.join(out, "headliners.json"), "w"), indent=1)

    def go(j):
        bname, anv, items, key, crit = j
        extra = [key] + ([anv] if anv else [])
        s = C.run("Nilah", items, extra=extra, trials=3000, game_data=out)
        return bname, anv, crit, s["mean_dps"], s["ci95"], s["time_alive"]

    with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        res = list(ex.map(go, jobs))
    best = {}
    for bname, anv, crit, dps, ci, alive in res:
        best.setdefault(anv, []).append((dps, bname))
    print("| Build | crit | " + " | ".join(a or "no anvil" for a in ANVILS) + " |")
    print("|---|---|" + "---|" * len(ANVILS))
    for bname in BUILDS:
        row = [r for r in res if r[0] == bname]
        print(f"| {bname} | {row[0][2]:.0%} | " + " | ".join(f"{r[3]:.0f} ±{r[4]:.0f}" for r in row) + " |")
    for anv, v in best.items():
        v.sort(reverse=True)
        print(anv, "best:", v[0][1], f"{v[0][0]:.0f}", "| next:", v[1][1], f"{v[1][0]:.0f}")


if __name__ == "__main__":
    main(sys.argv[1])
