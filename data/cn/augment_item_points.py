"""Points an item gains or loses next to an augment, for the engine's close item calls (rule augmentCloseCall).

For each champion and augment, an item's win rate among the augment's holders against what the item's usual win rate on
the champion and the augment's own lift add up to (on the logit scale). Pooled over champions per augment and item, so a
row says "with this augment, this item does better or worse than usual", with the champion spread in its error.

    python3 data/cn/augment_items.py --raw raw.json                      # ~7,000 calls, half an hour
    python3 data/cn/augment_item_points.py raw.json                      # the live patch
    python3 data/cn/augment_item_points.py old.json:16.23 new.json:16.24  # patches pooled

Writes web/src/data/augment-item-points.json: {"about", "patches", "augments": {augment: {item: [points, se]}}}, finished
items only, on MIN_CHAMPIONS or more champions. The engine reads both items' rows, so small ones stay in. Item keys are
the engine's base ids (its ownedId): Mayhem's own copies fold in (Hubris 126697 -> 6697).
"""
import json
import math
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from synergy_leads import load, logit, pool  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, "web", "src", "data", "augment-item-points.json")
MIN_GAMES = 300
MIN_CHAMPIONS = 5
MIN_COST = 2000


def base_id(item):
    """The id the engine knows an item by: Mayhem copies (126697) as the plain item (6697)."""
    return int(item) % 10000


def finished_items():
    items = load(os.path.join(REPO, "simulator", "data", "items.json"))["items"].values()
    return {base_id(i["id"]) for i in items if str(i.get("id", "")).isdigit() and i.get("slot") == "legendary" and (i.get("cost") or 0) >= MIN_COST}


def lifts(raw, perf, items):
    """augment -> item -> [(points above the two added up, variance, games)], one entry per champion."""
    out = defaultdict(lambda: defaultdict(list))
    for cid, c in raw["champions"].items():
        if cid not in perf["champions"]:
            continue
        p = perf["champions"][cid]
        base = p["win_rate"]
        own = {str(a): base + lift for a, _games, lift, *_ in p["augments"]}
        usual = {base_id(r[0]): r[3] for r in c["base"]}
        for a, rows in c["augments"].items():
            if a not in own:
                continue
            for raw_id, _share, games, wr in rows:
                item = base_id(raw_id)
                if item not in items or item not in usual or games < MIN_GAMES or not 0 < wr < 1:
                    continue
                expected = 1 / (1 + math.exp(logit(base) - logit(own[a]) - logit(usual[item])))
                out[a][item].append((100 * (wr - expected), 1e4 * wr * (1 - wr) / games, games))
    return out


def points(tables, min_champions=MIN_CHAMPIONS):
    """augment -> item -> [points, se], patches pooled. Each patch's rows are pooled over champions first."""
    out = {}
    for a in sorted({a for t in tables for a in t}, key=int):
        rows = {}
        for item in sorted({i for t in tables for i in t.get(a, {})}):
            got = [pool(t[a][item])[:2] for t in tables if len(t.get(a, {}).get(item, [])) >= min_champions]
            if not got:
                continue
            w = [1 / max(se * se, 1e-6) for _, se in got]
            m = sum(x * y[0] for x, y in zip(w, got)) / sum(w)
            rows[str(item)] = [round(m, 2) + 0.0, round(max(math.sqrt(1 / sum(w)), 0.01), 2)]
        if len(rows) > 1:
            out[a] = rows
    return out


def main():
    items, tables, patches = finished_items(), [], []
    for arg in sys.argv[1:]:
        path, _, version = arg.partition(":")
        raw = load(path)
        version = version or raw["version"]
        tables.append(lifts(raw, load(os.path.join(REPO, "data", "cn", "augment_perf", f"{version}.json")), items))
        patches.append(version)
    out = {"about": "Win-rate points an item gains or loses next to an augment, pooled over champions, [points, se] (data/cn/augment_item_points.py)",
           "patches": "+".join(patches), "augments": points(tables)}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"augment_item_points {out['patches']}: {len(out['augments'])} augments, {sum(map(len, out['augments'].values()))} rows, {os.path.getsize(OUT)} bytes")


if __name__ == "__main__":
    main()
