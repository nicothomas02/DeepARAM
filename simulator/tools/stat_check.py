#!/usr/bin/env python3
"""In-game stat check: the Simulator's stat sheet against the stats the game itself reports, for the same champion,
level, items and augments.

Live Client Data (activePlayer.championStats) and match timelines (per-minute championStats) are the game's own
numbers: every stat conversion and multiplier (escAPADe, ADAPt, Rabadon's, % AD and % AP boosts, health-to-AD,
crit past 100%, ...) shows up in them. This tool asks the Simulator for the same sheet (mayhem_sim --sheets) and
reports, per stat, how far apart the two are, and which items and augments the misses gather on.

Input: JSON lines, one reading each, as the overlay's stats.jsonl writes them (PR #967):
  {"champ": "Ahri", "level": 13, "items": [3089, ...], "augments": [1205, ...], "stats": {championStats}}
Items and augments may be game ids or Simulator keys. Trinkets, wards and consumables are ignored; a reading with
any other item or augment the Simulator doesn't model is skipped (and counted).

Usage:
  python3 tools/stat_check.py READINGS.jsonl [...] [--out report.md] [--min-readings 3] [--tol 0.03]

Known differences that are not model errors: Glass Cannon caps current Health at 70% (the game's maxHealth stays
whole; the sheet carries the cap), stacking and out-of-combat effects (Outlaw's Grit, Titan's Resolve, Homeguard,
Hubris) the sheet holds at their fight values, augments the Simulator gives no effect, and small real AP on AD
builds (-100% abilityPower rows).

Prints and writes aggregates only (per stat and per item or augment), never a reading, so it can run on private
game logs. Readings mid-fight carry temporary buffs and in-fight stacks the sheet leaves out (it is the start of a
fight), so misses are judged on medians over several readings, not one.
"""
import argparse
import collections
import json
import os
import shlex
import statistics
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SIM_DIR = os.path.join(HERE, "..")
DATA = os.path.join(SIM_DIR, "data")

# Compared stats (Live Client Data names) and how a miss is measured: relative, or absolute for shares.
STATS = {
    "attackDamage": "rel", "abilityPower": "rel", "attackSpeed": "rel", "critChance": "abs", "critDamage": "rel",
    "maxHealth": "rel", "armor": "rel", "magicResist": "rel", "abilityHaste": "abs", "physicalLethality": "abs",
    "lifeSteal": "abs", "omnivamp": "abs", "moveSpeed": "rel",
}
# Items the Simulator leaves out on purpose: trinkets, wards, consumables (no stats in a fight), and Mayhem's
# Stat Bonus anvil (6032: its hat stays in the slot; the stat it rolled is unknown, so such readings carry noise) and
# Cappa Juice (2141, does nothing).
IGNORED_ITEMS = {3340, 3363, 3364, 2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3513, 6032, 2141}


def key_maps():
    with open(os.path.join(DATA, "items.json"), encoding="utf-8") as f:
        items = json.load(f)["items"]
    with open(os.path.join(DATA, "augments.json"), encoding="utf-8") as f:
        augs = json.load(f)["augments"]
    item_by_id = {v["id"]: k for k, v in items.items() if v.get("id")}
    aug_by_id = {v["id"]: k for k, v in augs.items() if v.get("id")}
    return item_by_id, set(items), aug_by_id, set(augs)


def to_request(r, maps):
    """A reading -> (sheet request, None) or (None, why it is skipped)."""
    item_by_id, item_keys, aug_by_id, aug_keys = maps
    items, augs = [], []
    for i in r.get("items") or []:
        if isinstance(i, int) or (isinstance(i, str) and i.isdigit()):
            i = int(i)
            if i in IGNORED_ITEMS or i == 0:
                continue
            if i not in item_by_id:
                return None, "an item the Simulator doesn't model"
            items.append(item_by_id[i])
        elif i in item_keys:
            items.append(i)
        else:
            return None, "an item the Simulator doesn't model"
    for a in r.get("augments") or []:
        k = aug_by_id.get(int(a)) if isinstance(a, int) or str(a).isdigit() else (a if a in aug_keys else None)
        if not k:
            return None, "an augment the Simulator doesn't model"
        augs.append(k)
    if not r.get("champ") or not r.get("stats"):
        return None, "no champion or stats"
    return {"champ": r["champ"], "level": int(r.get("level") or 18), "items": items, "augs": augs}, None


def sheets(requests, sim, extra=()):
    text = "".join(json.dumps(q) + "\n" for q in requests)
    out = subprocess.run([sim, *extra, "--sheets", "-"], input=text, capture_output=True, text=True, cwd=SIM_DIR, check=True)
    return [json.loads(line) for line in out.stdout.splitlines()]


def miss(stat, game, sim):
    if STATS[stat] == "abs":
        return sim - game
    return (sim - game) / game if game else None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("readings", nargs="+")
    ap.add_argument("--sim", default=os.path.join(SIM_DIR, "mayhem_sim"))
    ap.add_argument("--out", help="also write the report here (Markdown)")
    ap.add_argument("--min-readings", type=int, default=3, help="readings an item or augment needs to be judged")
    ap.add_argument("--tol", type=float, default=0.03, help="relative miss that counts as a mismatch (abs: x100)")
    ap.add_argument("--sim-args", default="", help='extra mayhem_sim options for a variant, e.g. '
                    '"--rules data/variant.json" or "--game-data DIR"')
    ap.add_argument("--all", action="store_true", help="also list every item and augment's medians, misses or not")
    args = ap.parse_args()

    maps = key_maps()
    readings, skipped = [], collections.Counter()
    for path in args.readings:
        with open(path, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    readings.append(json.loads(line))
    pairs = []
    for r in readings:
        q, why = to_request(r, maps)
        if q:
            pairs.append((r, q))
        else:
            skipped[why] += 1
    answers = sheets([q for _, q in pairs], args.sim, shlex.split(args.sim_args)) if pairs else []

    per_stat = collections.defaultdict(list)
    per_object = collections.defaultdict(lambda: collections.defaultdict(list))
    for (r, q), s in zip(pairs, answers):
        if "error" in s:
            skipped["Simulator error: " + s["error"][:60]] += 1
            continue
        for stat in STATS:
            g = r["stats"].get(stat)
            if g is None or stat not in s:
                continue
            m = miss(stat, float(g), float(s[stat]))
            if m is None:
                continue
            per_stat[stat].append(m)
            for obj in [f"item {i}" for i in q["items"]] + [f"augment {a}" for a in q["augs"]] + ["(none)"] * (not q["items"] and not q["augs"]):
                per_object[obj][stat].append(m)

    lines = [f"# In-game stat check", "",
             f"{len(readings)} readings, {len(pairs)} compared; skipped: "
             + (", ".join(f"{n} with {w}" for w, n in skipped.most_common()) or "none"), "",
             "| Stat | Readings | Median miss | Share within tolerance |", "|---|---|---|---|"]
    for stat, ms in per_stat.items():
        tol = args.tol * (100 if STATS[stat] == "abs" and stat == "abilityHaste" else 1)
        within = sum(abs(m) <= tol for m in ms) / len(ms)
        unit = "%" if STATS[stat] == "rel" else ""
        med = statistics.median(ms) * (100 if STATS[stat] == "rel" else 1)
        lines.append(f"| {stat} | {len(ms)} | {med:+.2f}{unit} | {within:.0%} |")
    lines += ["", "## Items and augments whose readings miss (median past tolerance)", "",
              "| Item or augment | Stat | Readings | Median miss |", "|---|---|---|---|"]
    flagged = []
    for obj, by in per_object.items():
        for stat, ms in by.items():
            if len(ms) < args.min_readings:
                continue
            med = statistics.median(ms)
            tol = args.tol * (100 if stat == "abilityHaste" else 1)
            if abs(med) > tol:
                flagged.append((abs(med), obj, stat, len(ms), med))
    for _, obj, stat, n, med in sorted(flagged, reverse=True):
        lines.append(f"| {obj} | {stat} | {n} | {med * (100 if STATS[stat] == 'rel' else 1):+.2f}"
                     f"{'%' if STATS[stat] == 'rel' else ''} |")
    if not flagged:
        lines.append("| (none) | | | |")
    if args.all:
        lines += ["", "## Every item and augment", "", "| Item or augment | Readings | " + " | ".join(STATS) + " |",
                  "|---|---|" + "---|" * len(STATS)]
        for obj in sorted(per_object):
            by = per_object[obj]
            n = max(len(v) for v in by.values())
            if n < args.min_readings:
                continue
            cells = []
            for stat in STATS:
                ms = by.get(stat) or []
                cells.append("" if len(ms) < args.min_readings else
                             f"{statistics.median(ms) * (100 if STATS[stat] == 'rel' else 1):+.1f}")
            lines.append(f"| {obj} | {n} | " + " | ".join(cells) + " |")
    report = "\n".join(lines) + "\n"
    print(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
