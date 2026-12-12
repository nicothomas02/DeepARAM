#!/usr/bin/env python3
"""How much better or worse an item does when it is bought in a given legendary slot (1st to 6th) than when it is bought
at all, in win-rate points (item-slot-lead.json; Nico 2026-12-12: "see if deepscore can be adjusted for item when taken
at certain slot like first", after Yun Tal scored below Infinity Edge and Runaan's overall yet is the right 1st item).

From the owner's archived games (purchase timelines, all ten players, no names): each player row's win minus its
champion's archive win rate (a residual). For item i bought in slot k:
  pooled(i, k) = mean residual of the slot-k buyers - mean residual of all its buyers, over every champion, shrunk by
                 n / (n + K_ALL);
  own(c, i, k) = pooled(i, k) + (the champion's own difference - pooled(i, k)) x n_c / (n_c + K_OWN).
K_ALL and K_OWN are picked on a held-out half of the games (odd/even game ids, both ways): the values that best
predict the other half's item-slot differences. The page adds the result to the item's own win rate (its live,
augment-free numbers) and scores the slot's items the same way it scores every item (DeepScore), so a thin slot sample
leaves the overall score as it is.

Only aggregates are written (item x slot, champion x item x slot; no players, no games).

    python3 data/estimates/item_slot_lead.py /path/to/timelines-compact.jsonl.gz

Standard library only.
"""
import collections, gzip, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from item_slots import REMAKE_SECONDS, SLOTS, legendaries, norm  # noqa: E402

OUT = os.path.join(ROOT, "web/src/data/item-slot-lead.json")
GRID = [25, 50, 100, 200, 400, 800, 1600, 3200, 10**9]


def rows(path):
    legend = legendaries()
    out = []
    for line in gzip.open(path, "rt"):
        g = json.loads(line)
        if (g.get("duration") or 0) < REMAKE_SECONDS: continue
        for p in g["players"]:
            order = []
            for _, kind, i in sorted(p["items"], key=lambda e: e[0]):
                i = norm(i)
                if kind == "purchased" and i in legend and i not in order: order.append(i)
            win = p["win"] in (True, "True", "true", 1)
            out.append((int(g["game"]), str(p["champ"]), 1.0 if win else 0.0, order[:SLOTS]))
    return out


def tables(rs):
    """Residual sums and counts: champion win rates, then per (item, slot), (item), (champion, item, slot), (champion, item)."""
    cw = collections.defaultdict(lambda: [0.0, 0])
    for _, c, w, _ in rs: cw[c][0] += w; cw[c][1] += 1
    # each champion's rate, shrunk toward 50% by 20 games
    rate = {c: (s + 10) / (n + 20) for c, (s, n) in cw.items()}
    T = {k: collections.defaultdict(lambda: [0.0, 0]) for k in ("ik", "i", "cik", "ci")}
    for _, c, w, order in rs:
        r = w - rate[c]
        for k, i in enumerate(order):
            for key, t in (((i, k), "ik"), (i, "i"), ((c, i, k), "cik"), ((c, i), "ci")):
                T[t][key][0] += r; T[t][key][1] += 1
    return T


def diffs(T, ka, ko):
    """Shrunk slot differences: (item, slot) -> pooled, (champion, item, slot) -> own."""
    mean = lambda t, k: T[t][k][0] / T[t][k][1]
    pooled = {}
    for (i, k), (s, n) in T["ik"].items():
        pooled[(i, k)] = (s / n - mean("i", i)) * n / (n + ka)
    own = {}
    for (c, i, k), (s, n) in T["cik"].items():
        p = pooled.get((i, k), 0.0)
        own[(c, i, k)] = p + ((s / n - mean("ci", (c, i))) - p) * n / (n + ko)
    return pooled, own


def held_out(rs):
    """Weighted squared error of each half's fitted differences against the other half's raw ones (lower is better)."""
    halves = [[r for r in rs if r[0] % 2 == h] for h in (0, 1)]
    Ts = [tables(h) for h in halves]
    res = {}
    for ka in GRID:
        for ko in GRID:
            err = base = 0.0
            for a, b in ((0, 1), (1, 0)):
                _, own = diffs(Ts[a], ka, ko)
                T = Ts[b]
                for (c, i, k), (s, n) in T["cik"].items():
                    raw = s / n - T["ci"][(c, i)][0] / T["ci"][(c, i)][1]
                    err += n * (raw - own.get((c, i, k), 0.0)) ** 2
                    base += n * raw ** 2
            res[(ka, ko)] = (err, base)
    return res


def main(path):
    rs = rows(path)
    res = held_out(rs)
    (ka, ko), (err, base) = min(res.items(), key=lambda kv: kv[1][0])
    gain = 1 - err / base
    print(f"{len(rs)} player rows; held-out best K_ALL={ka} K_OWN={ko}: error {err:.1f} vs {base:.1f} with no slot adjustment ({gain:+.2%})")
    T = tables(rs)
    pooled, own = diffs(T, ka, ko)
    r3 = lambda x: round(x, 4)
    allv = collections.defaultdict(lambda: [0.0] * SLOTS)
    for (i, k), v in pooled.items(): allv[str(i)][k] = r3(v)
    champs = collections.defaultdict(dict)
    for (c, i, k), v in own.items():
        if abs(v - pooled.get((i, k), 0.0)) < 0.002: continue
        champs[c].setdefault(str(i), list(allv[str(i)]))[k] = r3(v)
    json.dump({"_about": f"Win-rate change (fraction) when an item is bought in legendary slot 1 to 6 vs bought at all, from the "
                         f"owner's archived games ({len(rs):,} player rows, aggregates only), shrunk toward 0 (all champions, "
                         f"K={ka}) and toward that (a champion's own, K={ko}); held-out error {gain:+.1%} vs no adjustment. "
                         "Written by data/estimates/item_slot_lead.py; read by web/src/lib/slot-options.ts.",
               "all": {i: v for i, v in sorted(allv.items(), key=lambda kv: int(kv[0])) if any(v)},
               "champions": {c: v for c, v in sorted(champs.items(), key=lambda kv: int(kv[0]))}},
              open(OUT, "w"), separators=(",", ":"))
    return rs, T


if __name__ == "__main__":
    main(sys.argv[1])
