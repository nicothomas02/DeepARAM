#!/usr/bin/env python3
"""Which augments make players start or build each item (augment_drivers.json), from the owner's archived lobbies.

Nico chose 2026-11-29 ("Yes, everywhere (estimated)"): the card scores items, starts and six-item builds, and counts
must-haves, without the players an augment made buy them, as starts already were (merge.py mark_augment_starts). An
augment's win effect isn't the item's (correlation, not causation), and copying an augment build without the augment
does worse: in the archive, players who put a 30%+ augment-driven item in their first three legendaries without its
augment win 0.8 +- 1.1 pp less than the same champions' players who don't (+1.0 +- 0.9 with it), against +1.8 +- 1.0 for
other items
(research/rule-audit/blind_followers.py).

For every augment and outcome (start holds item X; X among the legendaries built), over all ten players of each lobby,
pooled over champions but within champion: holders who took the augment BEFORE the decision (a start is bought after
the first augment) against the expected count if each had done what the same champion's players do (smoothed toward
all players by 5). Kept: z >= 3 and at least 3 more than expected. Written per augment x decision x item:
[holders before, observed, expected, share of the augment's holders who took it that early]. augment_free.py turns
them into each champion's shares with the live patch's augment picks.

Only aggregates are written (no players, no games). Rerun after the archive grows:

    python3 data/estimates/augment_drivers.py /path/to/timelines-compact.jsonl.gz

Standard library only.
"""
import collections, gzip, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "augment_drivers.json")
START_S, MIN_HOLDERS, PRIOR, Z = 60, 15, 5, 3.0


def item_sets():
    import glob
    dd = json.load(open(sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/item.json")))[-1]))["data"]
    B = lambda i: int(i) % 10000
    fin = {B(k) for k, v in dd.items() if v.get("gold", {}).get("total", 0) >= 2000 and not v.get("into") and "Boots" not in v["tags"]}
    skip = {B(k) for k, v in dd.items() if {"Consumable", "Trinket"} & set(v.get("tags", []))} | {2003, 2031, 2055, 2138, 2139, 2140, 3340, 3363, 3364}
    return fin, skip


def read(path, fin, skip):
    out = []
    for line in gzip.open(path, "rt"):
        g = json.loads(line)
        for p in g["players"]:
            buys, start = [], set()
            for t, kind, i in p["items"]:
                i %= 10000
                if kind == "purchased":
                    buys.append((t, i))
                    if t < START_S and i not in skip: start.add(i)
                elif kind == "undo":
                    for k in range(len(buys) - 1, -1, -1):
                        if buys[k][1] == i: buys.pop(k); break
                    if i in start and not any(b == i and t2 < START_S for t2, b in buys): start.discard(i)
            legs, seen = [], set()
            for t, i in buys:
                if i in fin and i not in seen: seen.add(i); legs.append(i)
            augs = [(a["augment"], a["t_est"] if a.get("t_est") is not None else (0.0 if a.get("slot") == 1 else 1e8))
                    for a in p["augments"] if a.get("augment")]
            out.append({"c": p["champ"], "augs": augs, "start": start, "hold": set(legs)})
    return out


def main(path):
    fin, skip = item_sets()
    players = read(path, fin, skip)
    when = {"start": 1.0, "hold": 1e9}
    pos = {d: collections.Counter() for d in when}; den = collections.Counter()
    allpos = {d: collections.Counter() for d in when}
    for p in players:
        den[p["c"]] += 1
        for d in when:
            for i in p[d]: pos[d][(p["c"], i)] += 1; allpos[d][i] += 1
    n_all = len(players)
    base = lambda d, c, i: (pos[d][(c, i)] + PRIOR * allpos[d][i] / n_all) / (den[c] + PRIOR)
    held = collections.Counter(a for p in players for a, _ in p["augs"])
    out = {}
    for d, t in when.items():
        hold = collections.defaultdict(list)
        for p in players:
            for a, ta in p["augs"]:
                if ta <= t: hold[a].append(p)
        for a, ps in hold.items():
            if len(ps) < MIN_HOLDERS: continue
            seen = collections.Counter(i for p in ps for i in p[d])
            for i, obs in seen.items():
                ex = [base(d, p["c"], i) for p in ps]
                e = sum(ex); var = sum(x * (1 - x) for x in ex)
                if var > 0 and (obs - e) / math.sqrt(var) >= Z and obs - e >= 3:
                    out.setdefault(str(a), {}).setdefault(d, {})[str(i)] = [len(ps), obs, round(e, 1), round(len(ps) / held[a], 3)]
    json.dump({"about": __doc__.split("\n\n")[0], "players": n_all,
               "format": "augment -> decision (start | hold) -> item -> [holders before the decision, observed, expected, share of holders that early]",
               "augments": out}, open(OUT, "w"), separators=(",", ":"))
    print("augments with drivers:", len(out), "pairs:", sum(len(v) for x in out.values() for v in x.values()))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files/private/owner-games/timelines-compact.jsonl.gz")
