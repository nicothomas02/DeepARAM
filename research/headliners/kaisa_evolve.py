#!/usr/bin/env python3
"""Kai'Sa evolutions with and without one True Damage stat anvil (estimated math, not simulated).

Wiki (Kai'Sa abilities, read 2026-11-28): Q evolves at 100 bonus AD from items + stat growth, W at 100 AP from
items, E at 100% bonus attack speed from items + stat growth. Growth = per-level x (L-1) x (0.7025 + 0.0175 (L-1)).
Level at each finished Legendary = the archive median (archive_rates.json: 6, 10, 14, 16, 18, 18). Boots count
for their attack speed. Assumption to confirm in game: stat anvils count like items (the tooltip says "from
items"; the wiki only says adaptive force from items does not count). Checked in the archive
(kaisa_evolve_check.py, 2026-11-29): Q and E count non-item stats (a Bread and Jam Kai'Sa with 10 anvils and no AD or
attack speed augments evolved Q and E at items + growth 44 and 31), W counts items only (15 games with 115+ AP
from other sources and no W evolution). So anvils here add to Q and E, not W. Rabadon's 30% counts on item AP.

    python3 research/headliners/kaisa_evolve.py
"""
import json, os
import sim_common as C

STATS = [x for x in json.load(open(os.path.join(C.SIM, "data", "champions.json")))["champions"] if x["id"] == "Kaisa"][0]["stats"]
MAYHEM_AS = 0.025  # Kai'Sa's Mayhem attack speed bonus (wiki balance table); counted as bonus attack speed (assumed)
LEVELS = json.load(open(os.path.join(C.HERE, "archive_rates.json")))["legendary_level"]
PATHS = {
    "AP card path (site)": ["ludens", "sorcerers", "shadowflame", "rabadons", "dusk_and_dawn", "stormsurge"],
    "AP on-hit (archive)": ["dusk_and_dawn", "nashors", "sorcerers", "rabadons", "shadowflame", "stormsurge"],
    "AP card path, Berserker's instead of Sorcerer's": ["ludens", "berserkers", "shadowflame", "rabadons", "dusk_and_dawn", "stormsurge"],
    "AP card path, Nashor's instead of Stormsurge": ["ludens", "sorcerers", "shadowflame", "rabadons", "dusk_and_dawn", "nashors"],
    "On-hit (archive)": ["kraken", "berserkers", "rageblade", "botrk", "nashors", "terminus"],
}
SHARDS = {k: v for k, v in json.load(open(os.path.join(C.SIM, "data", "headliners.json")))["augments"].items()
          if v.get("headliner") == "anvil"}


def growth(per, lvl):
    return per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))


def state(items, lvl, shard=None):
    st = {"ad": 0, "ap": 0, "as": 0}
    amp = 0
    for k in items:
        for s in st:
            st[s] += C.ITEMS[k]["stats"].get(s, 0)
        amp += C.ITEMS[k]["effects"].get("ap_amp", 0)
    if shard:  # anvils count for Q and E only (archive check: kaisa_evolve_check.py); W counts items only
        for s in ("ad", "as"):
            st[s] += SHARDS[shard].get("stats", {}).get(s, 0)
    return {"Q": st["ad"] + growth(STATS["ad_per_level"], lvl), "W": st["ap"] * (1 + amp),
            "E": (st["as"] + MAYHEM_AS + growth(STATS["attack_speed_per_level"], lvl)) * 100}


def evolves(path, shard=None):
    """Item count at which each evolution lands (None = never on this path)."""
    out = {}
    legs = 0
    for i in range(1, len(path) + 1):
        if C.ITEMS[path[i - 1]]["slot"] == "legendary":
            legs += 1
        lvl = LEVELS[str(max(legs, 1))]
        s = state(path[:i], lvl, shard)
        for a in "QWE":
            if a not in out and s[a] >= 100:
                out[a] = i
    # at level 18 with the full path
    return {a: out.get(a) for a in "QWE"}, state(path, 18, shard)


def main():
    lines = ["| Path | Anvil | Q evolves at item | W at item | E at item | Full build: bonus AD / AP / AS% |", "|---|---|---|---|---|---|"]
    for name, path in PATHS.items():
        base, full = evolves(path)
        lines.append(f"| {name} | none | {base['Q'] or '-'} | {base['W'] or '-'} | {base['E'] or '-'} | {full['Q']:.0f} / {full['W']:.0f} / {full['E']:.0f} |")
        for sh in SHARDS:
            ev, fs = evolves(path, sh)
            if ev != base:
                lines.append(f"| | {SHARDS[sh]['name']} | {ev['Q'] or '-'} | {ev['W'] or '-'} | {ev['E'] or '-'} | {fs['Q']:.0f} / {fs['W']:.0f} / {fs['E']:.0f} |")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
