#!/usr/bin/env python3
"""Write data/augment_pools.json: the augments each champion can be offered.

Mayhem's augment pool differs per champion (champion-specific augments, and
ones a champion can never roll). The pool is every augment seen picked on that
champion in the per-champion build stats under ../data/cn/builds/. Champions
without stats fall back to the whole pool in the simulator.

Also writes data/pbe/augment_pools.json for the PBE patch (--game-data data/pbe):
each champion's live pool, less the augments the PBE takes out, plus every
augment new on the PBE (no one has picked those yet, so every champion gets
them and the build search decides). --pbe writes only that file, from the
committed live pools, for the daily PBE refresh (tools/refresh_pbe.sh).

A champion keeps the augments its players picked on the last patch before the live one, while the augment is still
in the game (someone picks it on the live patch): the pool is what a champion can be offered, which only patches
change, but the builds list only augments with 100+ games on the champion, so a patch's first day of AramHex games
(16.24, 2026-12-11: 4.8M matches) emptied 253 champion-augment pairs out of the pools, e.g. Bard's Hellbent, Akali's
Gift of the Drowned, and the simulator's builds that use them failed tests/simulator/test_sim_outputs_in_pool.py.

The hourly Mayhem stats Action re-runs this with each new set of builds, and
tests/simulator/test_sim_data_integrity.py fails when the committed pools no
longer match what this would write.
"""
import csv
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
BUILDS = os.path.join(HERE, "..", "..", "data", "cn", "builds")
ARAMHEX = os.path.join(HERE, "..", "..", "data", "aramhex", "patches")
PATCHES_CSV = os.path.join(HERE, "..", "..", "data", "cn", "history", "patches.csv")
# Rows the champion builds list (data/aramhex/merge.py MIN_AUG_GAMES), and the Pentakill headliner's own Empower
# screen, never offered on a regular augment screen (merge.py PENTAKILL_PICKS).
MIN_AUG_GAMES = 100
PENTAKILL_PICKS = {3170, 3171, 3172, 3173}


def augment_keys():
    """Augment id -> the simulator's key for it (data/augments.json)."""
    with open(os.path.join(DATA, "augments.json"), encoding="utf-8") as f:
        return {a["id"]: k for k, a in json.load(f)["augments"].items()}


def live_pools(key_of):
    """Champion id -> every augment the simulator models that's been picked on that champion."""
    seen_by = {}
    for path in sorted(glob.glob(os.path.join(BUILDS, "*.json"))):
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        if "augments" not in doc:
            continue
        seen = set()
        for tier in doc["augments"].values():
            seen |= {a["id"] for a in tier}
        seen_by[str(doc["id"])] = seen
    # Still in the game: picked on the live patch by anyone (AramHex's live table), or listed in a live build.
    earlier, offered = previous_patch_picks()
    live_any = set().union(*seen_by.values()) if seen_by else set()
    still = live_any | (offered or set())
    pools = {}
    for cid, seen in seen_by.items():
        keep = seen | {a for a in earlier.get(cid, ()) if a in still}
        pools[cid] = sorted(key_of[i] for i in keep if i in key_of)
    return pools


def vkey(p):
    return [int(x) for x in p.split(".")]


def previous_patch_picks():
    """{champion id: augment ids with MIN_AUG_GAMES+ games} on the newest AramHex patch before the live one, and every
    augment id with games on the live patch in AramHex (None without AramHex's live patch); ({}, None) without data."""
    try:
        with open(os.path.join(ARAMHEX, "index.json"), encoding="utf-8") as f:
            patches = json.load(f)["patches"]
        with open(PATCHES_CSV, encoding="utf-8") as f:
            live = list(csv.DictReader(f))[-1]["patch"]
    except (OSError, KeyError, IndexError, ValueError):
        return {}, None

    def table(p):
        path = os.path.join(ARAMHEX, p, "augments.json")
        if not os.path.exists(path):
            return None
        with open(path, encoding="utf-8") as f:
            return json.load(f)

    before = [p for p in patches if vkey(p) < vkey(live) and table(p)]
    prev = table(max(before, key=vkey)) if before else {}
    now = table(live) if live in patches else None
    picks = {cid: {int(a) for a, (g, _) in rows.items() if g >= MIN_AUG_GAMES} - PENTAKILL_PICKS for cid, rows in prev.items()}
    offered = {int(a) for rows in now.values() for a, (g, _) in rows.items() if g > 0} if now is not None else None
    return picks, offered


def pbe_pools(pools, live):
    """The PBE pools from the live ones, or None without PBE data."""
    pbe_path = os.path.join(DATA, "pbe", "augments.json")
    if not os.path.exists(pbe_path):
        return None
    with open(pbe_path, encoding="utf-8") as f:
        pbe = set(json.load(f)["augments"])
    new = pbe - live
    return {cid: sorted((set(p) & pbe) | new) for cid, p in pools.items()}, len(new)


def main():
    key_of = augment_keys()
    if "--pbe" in sys.argv[1:]:
        with open(os.path.join(DATA, "augment_pools.json"), encoding="utf-8") as f:
            write_pbe(json.load(f)["pools"], set(key_of.values()))
        return
    pools = live_pools(key_of)
    out = {
        "_note": "Augments each champion can be offered in Mayhem, by champion id. "
                 "Generated by tools/build_augment_pools.py.",
        "pools": pools,
    }
    with open(os.path.join(DATA, "augment_pools.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    sizes = [len(p) for p in pools.values()]
    print(f"{len(pools)} champions, {min(sizes)}-{max(sizes)} augments each")
    write_pbe(pools, set(key_of.values()))


def write_pbe(pools, live):
    made = pbe_pools(pools, live)
    if made is None:
        return
    pbe, new = made
    out = {
        "_note": "Augments each champion can be offered on the PBE patch, by champion id: the live pool less the "
                 "augments the PBE takes out, plus every augment new on the PBE. Generated by "
                 "tools/build_augment_pools.py.",
        "pools": pbe,
    }
    with open(os.path.join(DATA, "pbe", "augment_pools.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    sizes = [len(p) for p in pbe.values()]
    print(f"PBE: {new} new augments, {min(sizes)}-{max(sizes)} augments each")


if __name__ == "__main__":
    main()
