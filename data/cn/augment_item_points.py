"""Points an item gains or loses next to an augment, for the engine's close item calls (rule augmentCloseCall).

For each champion and augment, an item's win rate among the augment's holders against what the item's usual win rate on
the champion and the augment's own lift add up to (on the logit scale). Pooled over champions per augment and item, so a
row says "with this augment, this item does better or worse than usual", with the champion spread in its error.

    python3 data/cn/augment_items.py --raw raw.json --ask-games 50000    # ~12,000 calls, an hour
    python3 data/cn/augment_item_points.py raw.json                      # the live patch
    python3 data/cn/augment_item_points.py old.json:16.23 new.json:16.24  # patches pooled
    python3 data/cn/augment_item_points.py --champ-only old.json:16.23 new.json:16.24  # champion rows only, against
                                                                          # the pooled file as it stands

Also writes web/src/data/augment-item-champ.json: a champion's own row where its games move the pooled value (the one the
engine uses, 0 when not clear by two standard errors) by CHAMP_GAP points or more, after shrinking the champion's value
toward the pooled one by its noise (empirical Bayes; the champions' real spread around the pooled value, tau, is
measured from the rows). Read by rule ownedItemAugments. Held out 16.23 -> 16.24 the champion rows more than double the
pooled table's gain (research/augment-reactivity-2026-12-24/item_policy_champ.py in project files).

Writes web/src/data/augment-item-points.json: {"about", "patches", "augments": {augment: {item: [points, se]}},
"champions": {champion: {augment: {item: [points, se]}}}, "boots": ..., "bootsOwn": ...}, finished items only, on MIN_CHAMPIONS or more champions. The
engine reads both items' rows, so small ones stay in. Item keys are the engine's base ids (its ownedId): Mayhem's own
copies fold in (Hubris 126697 -> 6697).

Why two champion tables: a close item call compares two items under one augment, so the "champions" rows leave out how
well the champion does with that augment overall; augment-item-champ.json compares augments, so its rows keep it. Using
the first for cards scored +0.099 points a screen against +0.131 (research/thin-data-2026-12-24/shared.py).

"champions" holds the rows a champion's own list moves OWN_MOVE+ points off the pooled one; the engine reads those first.
About half of what an augment does to an item is the champion's own (sd 0.63 points beside 0.63 pooled) and it repeats on
the next patch (correlation 0.67 at 3-10k item games, 0.87 at 10-100k), so a champion's row is its own result pulled
toward the pooled one by how few games it has (OWN_SD).

"boots" and "bootsOwn" are the same two tables for finished boots, compared with each other only: a champion's own level
is its boots' own, so what an augment does to boots as a whole never reads as a gain for one pair. Between boots
that do different things the engine reads only the champion's own list, because the pooled row mixes in champions the
augment moves to a tank build, so "bootsOwn" keeps a list whole: Mercury's Treads and Plated Steelcaps on every champion,
the rest on champions built one way (item-real-lead.json kinds, ONE_KIND+; run research/calibration/real_lead.py first),
for boots bought in 2%+ of its games. A list whose boots lie within BOOTS_SPREAD points of each other says nothing and
is left out, unless its Mercury's against Steelcaps differs from the pooled row's, which the engine would read instead.
"boots", the pooled table, holds only those two.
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
OWN_SD = 0.63  # points a champion's own effect strays from the pooled one (16.23, research/synergy-scan/README.md)
OWN_MOVE = 1  # a champion's row closer than this to the pooled one is left out: half the rows for 93% of the gain at 0.7
ONE_KIND = 0.85  # the engine's ONE_BUILD_SHARE
BOOTS_SPREAD = 1
RESIST_BOOTS = {"3047", "3111"}
REAL_LEAD = os.path.join(REPO, "web", "src", "data", "item-real-lead.json")
CHAMPION_IDS = os.path.join(REPO, "web", "src", "data", "champion-ids.json")


def base_id(item):
    """The id the engine knows an item by: Mayhem copies (126697) as the plain item (6697)."""
    return int(item) % 10000


def finished_items():
    items = load(os.path.join(REPO, "simulator", "data", "items.json"))["items"].values()
    return {base_id(i["id"]) for i in items if str(i.get("id", "")).isdigit() and i.get("slot") == "legendary" and (i.get("cost") or 0) >= MIN_COST}


def finished_boots():
    items = load(os.path.join(REPO, "simulator", "data", "items.json"))["items"].values()
    return {base_id(i["id"]) for i in items if str(i.get("id", "")).isdigit() and i.get("slot") == "boots" and i.get("name") != "Boots"}


def lifts(raw, perf, items):
    """augment -> item -> [(points above the two added up, variance, games, champion id)], one entry per champion."""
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
                out[a][item].append((100 * (wr - expected), 1e4 * wr * (1 - wr) / games, games, cid))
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
            got = [pool([r[:3] for r in t[a][item]])[:2] for t in tables if len(t.get(a, {}).get(item, [])) >= min_champions]
            if not got:
                continue
            w = [1 / max(se * se, 1e-6) for _, se in got]
            m = sum(x * y[0] for x, y in zip(w, got)) / sum(w)
            rows[str(item)] = [round(m, 2) + 0.0, round(max(math.sqrt(1 / sum(w)), 0.01), 2)]
        if len(rows) > 1:
            out[a] = rows
    return out


def own_points(tables, pooled, names, least=OWN_MOVE):
    """champion -> augment -> item -> [points, se] where the champion's own list moves OWN_MOVE+ points off `pooled`.
    The list's own level (its holders winning more or less than the augment's lift says, on every item) is taken out."""
    lists = defaultdict(lambda: defaultdict(list))
    for t in tables:
        for a, items in t.items():
            for item, rows in items.items():
                if str(item) in pooled.get(a, {}):
                    for y, v, _games, cid in rows:
                        lists[cid, a][str(item)].append((y, v))
    out, t2 = {}, OWN_SD**2
    for (cid, a), items in sorted(lists.items(), key=lambda x: (names.get(x[0][0], ""), int(x[0][1]))):
        if cid not in names or len(items) < 3:
            continue
        rows = {}
        for item, got in items.items():
            var = 1 / sum(1 / v for _, v in got)
            rows[item] = (var * sum(y / v for y, v in got) - pooled[a][item][0], var)
        level = sum(d / (t2 + v) for d, v in rows.values()) / sum(1 / (t2 + v) for _, v in rows.values())
        kept = {}
        for item, (d, v) in sorted(rows.items(), key=lambda x: int(x[0])):
            move = (d - level) * t2 / (t2 + v)
            if abs(move) >= least:
                m, se = pooled[a][item]
                kept[item] = [round(m + move, 1) + 0.0, round(math.sqrt(t2 * v / (t2 + v) + se * se), 1)]
        if kept:
            out.setdefault(names[cid], {})[a] = kept
    return out


def own_boots(tables, pooled, names):
    """own_points for boots: whole lists, only the boots and champions the engine asks about (rule augmentCloseCall)."""
    lead = load(REAL_LEAD)
    out = {}
    for name, augments in own_points(tables, pooled, names, 0).items():
        cid = lead["keys"].get(name)
        bought = set(lead["boots"].get(cid, {}))
        if lead["kinds"].get(cid, ["", 0])[1] < ONE_KIND:
            bought &= RESIST_BOOTS
        for a, rows in augments.items():
            rows = {i: r for i, r in rows.items() if i in bought}
            if len(rows) < 2:
                continue
            spread = max(r[0] for r in rows.values()) - min(r[0] for r in rows.values())
            merc, steel = sorted(RESIST_BOOTS)[::-1]
            apart = RESIST_BOOTS <= set(rows) and abs((rows[merc][0] - rows[steel][0]) - (pooled[a][merc][0] - pooled[a][steel][0]))
            if max(spread, apart) >= BOOTS_SPREAD:
                out.setdefault(name, {})[a] = rows
    return out


def main():
    items, boots, tables, boot_tables, champ_tables, patches = finished_items(), finished_boots(), [], [], [], []
    champ_only = "--champ-only" in sys.argv
    for arg in [a for a in sys.argv[1:] if a != "--champ-only"]:
        path, _, version = arg.partition(":")
        raw = load(path)
        version = version or raw["version"]
        perf = load(os.path.join(REPO, "data", "cn", "augment_perf", f"{version}.json"))
        tables.append(lifts(raw, perf, items))
        boot_tables.append(lifts(raw, perf, boots))
        champ_tables.append(champion_lifts(raw, perf, items))
        patches.append(version)
    # the engine's champKey: lower-case letters only
    names = {str(v): "".join(ch for ch in k.lower() if "a" <= ch <= "z") for k, v in load(CHAMPION_IDS).items() if not k.startswith("Jade_")}
    if champ_only:
        out = load(OUT)
    else:
        pooled, boots_pooled = points(tables), points(boot_tables)
        out = {"about": "Win-rate points an item gains or loses next to an augment, pooled over champions and, where they differ, on the champion's own, [points, se] (data/cn/augment_item_points.py)",
               "patches": "+".join(patches), "augments": pooled, "champions": own_points(tables, pooled, names),
               "boots": {a: r for a, rows in boots_pooled.items() if len(r := {i: v for i, v in rows.items() if i in RESIST_BOOTS}) > 1},
               "bootsOwn": own_boots(boot_tables, boots_pooled, names)}
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))
            f.write("\n")
    champ, tau = champion_rows(champ_tables, out["augments"], names)
    cout = {"about": "A champion's own augment x item points where they move the pooled value by %.0f+ points, shrunk toward it "
                     "by their noise (champion spread tau %.2f points), {champion: {augment: {item: whole points}}} "
                     "(data/cn/augment_item_points.py)" % (CHAMP_GAP, tau), "patches": "+".join(patches), "champions": champ}
    with open(CHAMP_OUT, "w", encoding="utf-8") as f:
        json.dump(cout, f, separators=(",", ":"))
        f.write("\n")
    print(f"augment_item_champ: {len(champ)} champions, {sum(len(r) for c in champ.values() for r in c.values())} rows, {os.path.getsize(CHAMP_OUT)} bytes")
    print(f"augment_item_points {out['patches']}: {len(out['augments'])} augments, {sum(map(len, out['augments'].values()))} rows, {sum(len(r) for c in out['champions'].values() for r in c.values())} of champions' own, {os.path.getsize(OUT)} bytes")


if __name__ == "__main__":
    main()
