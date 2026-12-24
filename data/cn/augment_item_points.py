"""Points an item gains or loses next to an augment, for the engine's close item calls (rule augmentCloseCall).

For each champion and augment, an item's win rate among the augment's holders against what the item's usual win rate on
the champion and the augment's own lift add up to (on the logit scale). Pooled over champions per augment and item, so a
row says "with this augment, this item does better or worse than usual", with the champion spread in its error.

    python3 data/cn/augment_items.py --raw raw.json                      # ~7,000 calls, half an hour
    python3 data/cn/augment_item_points.py raw.json                      # the live patch
    python3 data/cn/augment_item_points.py old.json:16.23 new.json:16.24  # patches pooled
    python3 data/cn/augment_item_points.py --champ-only old.json:16.23 new.json:16.24  # champion rows only, against
                                                                          # the pooled file as it stands

Also writes web/src/data/augment-item-champ.json: a champion's own row where its games move the pooled value (the one the
engine uses, 0 when not clear by two standard errors) by CHAMP_GAP points or more, after shrinking the champion's value
toward the pooled one by its noise (empirical Bayes; the champions' real spread around the pooled value, tau, is
measured from the rows). Read by rule ownedItemAugments. Held out 16.23 -> 16.24 the champion rows more than double the
pooled table's gain (research/augment-reactivity-2026-12-24/item_policy_champ.py in project files).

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
CHAMP_OUT = os.path.join(REPO, "web", "src", "data", "augment-item-champ.json")
CHAMP_GAP = 1.0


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


def champion_lifts(raw, perf, items):
    """(champion id, augment, item) -> (points above the two added up, variance) on one patch."""
    out = {}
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
                out[(cid, a, item)] = (100 * (wr - expected), 1e4 * wr * (1 - wr) / games)
    return out


def champion_rows(champ_tables, pooled, names):
    """champion key -> augment -> item -> points: the champion's value shrunk toward the pooled one, kept where it
    moves the engine's pooled value (0 unless clear by 2 SE) by CHAMP_GAP or more."""
    merged = {}
    for t in champ_tables:  # patches: inverse-variance mean
        for k, (m, v) in t.items():
            w0, s0 = merged.get(k, (0.0, 0.0))
            merged[k] = (w0 + 1 / v, s0 + m / v)
    rows = {k: (s / w, 1 / w) for k, (w, s) in merged.items()}
    def ref(a, i):
        return pooled.get(a, {}).get(str(i), [0.0, 0.0])
    dev = [(m - ref(a, i)[0]) ** 2 - v for (c, a, i), (m, v) in rows.items()]
    tau2 = max(sum(dev) / max(len(dev), 1), 0.01)
    out = defaultdict(lambda: defaultdict(dict))
    for (cid, a, i), (m, v) in sorted(rows.items(), key=lambda kv: (int(kv[0][0]), int(kv[0][1]), kv[0][2])):
        p = ref(a, i)
        used = p[0] if abs(p[0]) >= 2 * p[1] else 0.0
        shrunk = p[0] + (m - p[0]) * tau2 / (tau2 + v)
        if cid in names and abs(shrunk - used) >= CHAMP_GAP:
            out[names[cid]][a][str(i)] = int(round(shrunk))
    return out, math.sqrt(tau2)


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
    items, tables, champ_tables, patches = finished_items(), [], [], []
    champ_only = "--champ-only" in sys.argv
    for arg in [a for a in sys.argv[1:] if a != "--champ-only"]:
        path, _, version = arg.partition(":")
        raw = load(path)
        version = version or raw["version"]
        perf = load(os.path.join(REPO, "data", "cn", "augment_perf", f"{version}.json"))
        tables.append(lifts(raw, perf, items))
        champ_tables.append(champion_lifts(raw, perf, items))
        patches.append(version)
    if champ_only:
        out = load(OUT)
    else:
        out = {"about": "Win-rate points an item gains or loses next to an augment, pooled over champions, [points, se] (data/cn/augment_item_points.py)",
               "patches": "+".join(patches), "augments": points(tables)}
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))
            f.write("\n")
    ids = load(os.path.join(REPO, "web", "src", "data", "champion-ids.json"))
    names = {str(v): "".join(ch for ch in k.lower() if "a" <= ch <= "z") for k, v in ids.items() if not k.startswith("Jade_")}
    champ, tau = champion_rows(champ_tables, out["augments"], names)
    cout = {"about": "A champion's own augment x item points where they move the pooled value by %.0f+ points, shrunk toward it "
                     "by their noise (champion spread tau %.2f points), {champion: {augment: {item: whole points}}} "
                     "(data/cn/augment_item_points.py)" % (CHAMP_GAP, tau), "patches": "+".join(patches), "champions": champ}
    with open(CHAMP_OUT, "w", encoding="utf-8") as f:
        json.dump(cout, f, separators=(",", ":"))
        f.write("\n")
    print(f"augment_item_champ: {len(champ)} champions, {sum(len(r) for c in champ.values() for r in c.values())} rows, {os.path.getsize(CHAMP_OUT)} bytes")
    print(f"augment_item_points {out['patches']}: {len(out['augments'])} augments, {sum(map(len, out['augments'].values()))} rows, {os.path.getsize(OUT)} bytes")


if __name__ == "__main__":
    main()
