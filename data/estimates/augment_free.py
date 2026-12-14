#!/usr/bin/env python3
"""Each champion's augment-driven share of every start item and built item, and the win-rate points those players
carry (augment_free.json, estimated). Nico chose 2026-11-29 ("Yes, everywhere (estimated)"): the card scores single
items, starts and six-item builds without them (web/src/lib/champion-page.ts augmentFree), and must-haves count
holders without them (core_strictness.py). Shown numbers stay the real ones.

share(c, i) = sum over driver augments a (augment_drivers.json) of x_a / (1 + sum x), x_a = games(c, a) / games(c) (heroes.json, the augments' patch) x
(share of a's holders who took it before the decision) x (rise - 1), rise = (observed + 5) / (expected + 5): the augment
multiplies the champion's own rate, so a champion that rarely buys an item isn't credited with the pooled absolute rise.
Where augment_drivers.json's champion-level test found the augment driving the item on this champion (every augment
tested, Benjamini-Hochberg), the champion's own rise is used when it is larger than the pooled one.
points(c, i) = sum over a of share_a x (win rate of c with a - c's win rate), on the live AramHex patch.
Held-out check of the card without them (research/rule-audit, fair test on the archive): 0.0 +- 0.4 pts, augment-aware
+0.7 +- 0.3; 23 paths, 12 starts and situational picks on ~50 champions change.

    python3 data/estimates/augment_free.py
Standard library only; daily in fill.yml after the AramHex merge.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "augment_free.json")
SHRINK, MIN_SHARE = 5, 0.01


def patch_dir():
    idx = json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))
    return os.path.join(ROOT, "data/aramhex/patches", idx["patches"][-1]), idx["patches"][-1]


def tables():
    raw = json.load(open(os.path.join(HERE, "augment_drivers.json")))
    drivers, own = raw["augments"], raw.get("champions", {})
    P, patch = patch_dir()
    # Champion games and wins from the augments' own table (heroes.json): items.json can be carried from an earlier patch
    # (16.24 day one) and counts fewer games than the champion played (60-70%), which shrank or inflated x.
    A = json.load(open(os.path.join(P, "augments.json"))); H = json.load(open(os.path.join(P, "heroes.json")))
    out = {}
    for cid, (G, W) in H.items():
        if not G or cid not in A: continue
        wr_c, ca = W / G, A[cid]
        champ = {}
        for d in ("start", "hold"):
            parts = {}
            for a, dec in drivers.items():
                if a not in ca or d not in dec or not ca[a][0]: continue
                ga, wa = ca[a]
                for i, (n, obs, exp, before) in dec[d].items():
                    x = ga / G * before * ((obs + SHRINK) / (exp + SHRINK) - 1)
                    if x > 0: parts.setdefault(i, {})[a] = (x, wa / ga)
            for i, augs in own.get(cid, {}).get(d, {}).items():
                for a, (_, _, _, _, rise, before) in augs.items():
                    if a not in ca or not ca[a][0]: continue
                    ga, wa = ca[a]
                    x = ga / G * before * (rise - 1)
                    if x > parts.get(i, {}).get(a, (0,))[0]: parts.setdefault(i, {})[a] = (x, wa / ga)
            for i, byaug in parts.items():
                ps = list(byaug.values())
                tot = sum(x for x, _ in ps)
                share = tot / (1 + tot)
                if share < MIN_SHARE: continue
                pts = sum(x / (1 + tot) * (w - wr_c) for x, w in ps) * 100
                champ.setdefault(d, {})[i] = [round(share, 3), round(pts, 2)]
        if champ: out[cid] = champ
    return out, patch


def main():
    out, patch = tables()
    json.dump({"about": __doc__.split("\n\n")[0], "patch": patch,
               "format": "champion id -> start | hold -> item -> [augment-driven share of its players, win-rate points they carry]",
               "champions": out}, open(OUT, "w"), separators=(",", ":"))
    print("champions:", len(out), "patch:", patch)


if __name__ == "__main__":
    main()
