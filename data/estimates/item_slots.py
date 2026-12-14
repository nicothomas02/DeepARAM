"""Which legendary slot (1st to 6th) players buy each item in, per champion. Counts from the owner's cached timelines.

The stats feeds list six-item builds as sets (sorted by item id), so they can't say whether an item is usually a 4th,
5th or 6th buy. The purchase timelines can. For every player row (all ten players, no names) this takes the
ITEM_PURCHASED events, keeps the first purchase of each legendary item (an item in any feed core, single-item or
six-item build list under data/cn/builds, boots left out), and counts the order they came in.

Only the slot comes from here; which items to show and their DeepScore still come from the stats feeds (Nico
2026-11-20: the owner's games only where no other data exists). Read by web/src/lib/champion-page.ts.

    python data/estimates/item_slots.py <archive.json> [--timelines <DeepARAM-PC archive/timelines>]

Reads the timeline cache timeline_signals.py keeps (%APPDATA%/Mayhem Stats/timelines); nothing is downloaded.
Writes data/estimates/item_slots.json: {"champions": {champion id: {item id: [count at slot 1..6]}}, "all": {...}}.
"""
from __future__ import annotations

import argparse
import glob
import gzip
import json
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BOOTS = {2422, 3005, 3006, 3009, 3010, 3013, 3020, 3047, 3111, 3117, 3158}
REMAKE_SECONDS = 300
SLOTS = 6


def norm(i):
    i = int(i or 0)
    return i % 10000 if i >= 100000 else i


def legendaries():
    out = set()
    for path in glob.glob(os.path.join(ROOT, "data", "cn", "builds", "*.json")):
        with open(path, encoding="utf-8") as f:
            items = (json.load(f).get("items") or {})
        for name in ("core", "other", "full_builds"):
            for row in items.get(name) or []:
                out.update(norm(i) for i in row["items"])
    return out - BOOTS


TIMELINES = None  # --timelines: DeepARAM-PC's archive/timelines (the weekly job); else the app's cache


def cached(game_id):
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    path = os.path.join(TIMELINES, f"{game_id}.json.gz") if TIMELINES else os.path.join(base, "Mayhem Stats", "timelines", f"{game_id}.json.gz")
    try:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--out", default=os.path.join(HERE, "item_slots.json"))
    ap.add_argument("--timelines", help="folder of <gameId>.json.gz timelines (DeepARAM-PC archive/timelines)")
    args = ap.parse_args()
    global TIMELINES
    TIMELINES = args.timelines
    legend = legendaries()
    with open(args.archive, encoding="utf-8") as f:
        data = json.load(f)
    games = data.get("games", data) if isinstance(data, dict) else data
    per = defaultdict(lambda: defaultdict(lambda: [0] * SLOTS))
    used, rows, dates = 0, 0, []
    for g in games:
        dur = g.get("gameDuration") or 0
        dur = dur / 1000 if dur > 10_000 else dur
        if dur < REMAKE_SECONDS:
            continue
        tl = cached(g.get("gameId"))
        if not tl:
            continue
        used += 1
        if g.get("gameCreation"):
            dates.append(g["gameCreation"])
        events = sorted((e for fr in tl.get("frames") or [] for e in fr.get("events") or []
                         if e.get("type") == "ITEM_PURCHASED"), key=lambda e: e.get("timestamp") or 0)
        for p in g.get("participants") or []:
            pid, champ = p["participantId"], str(p.get("championId"))
            order = []
            for e in events:
                i = norm(e.get("itemId"))
                if e.get("participantId") == pid and i in legend and i not in order:
                    order.append(i)
            rows += 1
            for slot, i in enumerate(order[:SLOTS]):
                per[champ][str(i)][slot] += 1
    every = defaultdict(lambda: [0] * SLOTS)
    for items in per.values():
        for i, c in items.items():
            every[i] = [a + b for a, b in zip(every[i], c)]
    import datetime as dt
    span = [dt.datetime.utcfromtimestamp(t / 1000).date().isoformat() for t in (min(dates), max(dates))] if dates else []
    out = {
        "_about": f"Legendary slot (1st to 6th) each item is first bought in, per champion: counts from the purchase "
                  f"timelines of all ten players in the owner's archived Mayhem games ({used:,} games, {rows:,} player "
                  f"rows{', ' + span[0] + ' to ' + span[1] if span else ''}). Legendary = any non-boots item in a feed "
                  f"build list. Only the slot comes from here; item choice and DeepScore come from the stats feeds. "
                  f"Read by web/src/lib/champion-page.ts.",
        "all": {i: c for i, c in sorted(every.items(), key=lambda kv: int(kv[0]))},
        "champions": {ch: {i: c for i, c in sorted(items.items(), key=lambda kv: int(kv[0]))}
                      for ch, items in sorted(per.items(), key=lambda kv: int(kv[0]))},
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"{used} games, {rows} player rows, {len(per)} champions -> {args.out}")
    write_buy_slot(out)


BUY_SLOT_OUT = os.path.join(ROOT, "web", "src", "data", "item-buy-slot.json")
BUY_SLOT_MIN = 30
# buyers of one build style (champions whose players mostly build it) a style's own median needs
STYLE_SLOT_MIN = 10


def median_slot(c):
    n, run = sum(c), 0
    for s, x in enumerate(c):
        run += x
        if run * 2 >= n:
            return s + 1
    return None


def champ_keys():
    """Riot champion id -> the engine's champion key (Data Dragon id, lowercase letters only: monkeyking)."""
    with open(os.path.join(ROOT, "champions", "tags.json"), encoding="utf-8") as f:
        tags = json.load(f)["champions"]
    return {str(v["id"]): "".join(ch for ch in k.lower() if "a" <= ch <= "z") for k, v in tags.items()}


def main_styles():
    """Riot champion id -> the build style its players mostly build (data/estimates/build_archetypes.json, by items)."""
    with open(os.path.join(HERE, "build_archetypes.json"), encoding="utf-8") as f:
        arch = json.load(f)["champions"]
    return {ch: v[0]["style"] for ch, v in arch.items() if v}


def write_buy_slot(slots):
    """The legendary slot buyers usually take each item in (median, 30+ buyers): where the build engine places a swap
    in the path (swapsInPath). The champion's own median where its own players bought the item 30+ times (listed only
    where it differs from all champions'), else all champions'. Leave-one-out on the archive (Nico 2026-12-11: no
    class or all-champion generalizations where the champion's own data is enough): the own median misses a buyer's
    real slot by 0.647 slots on average vs 0.713 for the all-champion median (494 champion-item pairs, 24,802 buys).
    Between the two, styles: the median among buyers on champions whose players mostly build the same style (crit,
    tank, AP...: what they build, not their class) where 10+ of them bought it and it differs from all champions'.
    Counter items are bought late in some builds and early in others (Nico 2026-12-13, Xayah: Kaenic Rookern's
    all-champion median, slot 3, is its tank buyers'; crit champions' buyers take it 6th, 16 of them). Leave-one-out on
    the buys that fall back past the champion's own median: 0.939 slots off for all champions' median vs 0.923 for the
    style's (28,516 buys; counter items 0.902 vs 0.896); the bar (5, 10, 15, 20 or 30 buyers) barely moves it.
    Small enough for the apps' engine bundle."""
    med = {i: median_slot(c) for i, c in slots["all"].items() if sum(c) >= BUY_SLOT_MIN}
    keys = champ_keys()
    own = {}
    for ch, items in slots["champions"].items():
        row = {i: median_slot(c) for i, c in items.items() if sum(c) >= BUY_SLOT_MIN and i in med and median_slot(c) != med[i]}
        if row and ch in keys:
            own[keys[ch]] = row
    mains = main_styles()
    by_style = defaultdict(lambda: defaultdict(lambda: [0] * SLOTS))
    for ch, items in slots["champions"].items():
        if ch in mains:
            for i, c in items.items():
                by_style[mains[ch]][i] = [a + b for a, b in zip(by_style[mains[ch]][i], c)]
    styles = {}
    for st, items in sorted(by_style.items()):
        row = {i: median_slot(c) for i, c in sorted(items.items(), key=lambda kv: int(kv[0]))
               if sum(c) >= STYLE_SLOT_MIN and i in med and median_slot(c) != med[i]}
        if row:
            styles[st] = row
    with open(BUY_SLOT_OUT, "w", encoding="utf-8") as f:
        json.dump({"_about": "Median legendary slot (1st to 6th) buyers first buy each item in, all champions, items with "
                             f"{BUY_SLOT_MIN}+ buyers (from data/estimates/item_slots.json: " + slots["_about"].split(": counts from ")[-1].split(". Legendary")[0]
                             + f"). champions: a champion's own median where its own players bought the item {BUY_SLOT_MIN}+ times and it differs. "
                             f"styles: the median among buyers on champions whose players mostly build that style (build_archetypes.json) "
                             f"where {STYLE_SLOT_MIN}+ bought it and it differs. Read by the build engine to place a swap in the path "
                             "(swapsInPath).", "items": med, "champions": own, "styles": styles}, f, separators=(",", ":"))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--buy-slot-only"]:  # rewrite item-buy-slot.json from the committed item_slots.json
        with open(os.path.join(HERE, "item_slots.json"), encoding="utf-8") as f:
            write_buy_slot(json.load(f))
    else:
        main()
