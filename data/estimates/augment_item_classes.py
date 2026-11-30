#!/usr/bin/env python3
"""Do the augment -> item follow patterns hold on each kind of champion? Adds `classes` to web/src/data/augment-items.json.

The patterns (Dual Wield -> Blade of the Ruined King, Purist - Caster -> Nashor's Tooth...) were measured over all
champions, then shown on every champion whose players could have built the item. Champion deep review 2026-11-28:
some don't hold for one kind of champion. Purist - Caster -> Nashor's Tooth: 11% of magic-damage holders vs 3% without,
but 0 of 58 physical-damage holders. Dual Wield -> Blade of the Ruined King does hold on mages: 12 of 37 vs 14% without.

Kinds, by the share of a champion's typed legendary buys that are magic damage (the live overlay's typeShare, as the
site computes it): "ap" at 80%+, "ad" at 20% or less, "mixed" between. Per pattern and kind, in the owner's archived
lobbies (all ten players; final items): holders, how many built the item, and the rate the same champions' players
without the augment built it. fits = true when the one-sided 95% lower bound of the holders' rate clears that base,
false when the kind contradicts it with at least MIN_HOLDERS holders (the one-sided 95% upper bound of the holders'
rate is under the pattern's pooled rate, or the holders build it no more than the base), null otherwise (too few, or
a lift that isn't proven either way: Armored Impact -> Thornmail on mixed tanks, 10 of 17 vs 40%, was read as "doesn't
hold" and kept Thornmail off Leona, Gnar, Shen and Braum; Nico 2026-11-29: "Armored impact makes sense with thornmail"). The site and the build engine
hide a pattern on a kind where fits is false (lib/engine pairFits); null keeps the earlier damage-type guard.

Usage: python3 data/estimates/augment_item_classes.py /path/to/DeepARAM-PC/archive [overlay.json]
       python3 data/estimates/augment_item_classes.py --rejudge     (re-apply the verdict rule to the stored counts)
"""

import collections
import glob
import gzip
import json
import math
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
PAIRS = os.path.join(REPO, "web", "src", "data", "augment-items.json")
MIN_HOLDERS = 10
Z = 1.645


def kind(ap):
    return "ap" if ap >= 0.8 else "ad" if ap <= 0.2 else "mixed"


def wilson_low(k, n):
    if not n:
        return 0.0
    p = k / n
    d = 1 + Z * Z / n
    c = p + Z * Z / (2 * n)
    r = Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))
    return (c - r) / d


def wilson_high(k, n):
    if not n:
        return 1.0
    p = k / n
    d = 1 + Z * Z / n
    c = p + Z * Z / (2 * n)
    r = Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))
    return (c + r) / d


def verdict(built, n, base, pooled):
    """true: the lift holds on this kind; false: the kind contradicts the pattern; None: too few or unproven."""
    if n < MIN_HOLDERS:
        return None
    if wilson_low(built, n) > base:
        return True
    if wilson_high(built, n) < pooled or built / n <= base:
        return False
    return None


def rejudge():
    """Re-apply verdict() to the stored counts (no archive needed): only the entries the old rule judged false change."""
    data = json.load(open(PAIRS, encoding="utf-8"))
    for pr in data["pairs"]:
        for k, c in (pr.get("classes") or {}).items():
            if c["fits"] is False:
                c["fits"] = verdict(c["built"], c["holders"], c["base"], pr["rate"])
                if c["fits"] is not False:
                    print(f"{pr['augmentName']} -> {pr['itemName']}: {k} {c['built']}/{c['holders']} vs {c['base']:.0%} now {c['fits']}")
    data["classes_note"] = NOTE
    with open(PAIRS, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")


NOTE = ("classes: per kind of champion (ap = 80%+ of typed legendary buys magic damage, ad = 20% or "
        "less, mixed between), holders, how many built the item, the same champions' rate without the "
        "augment, and fits (true: one-sided 95% lower bound above that base, also without the champion with the most builders; "
        "false: the 95% upper bound under the pattern's pooled rate, or no lift over the base; null under "
        f"{MIN_HOLDERS} holders, when one champion carries it, or when neither is shown). data/estimates/augment_item_classes.py, 2026-11-28, false rule 2026-11-30.")


def main():
    if "--rejudge" in sys.argv:
        return rejudge()
    archive = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/deeparam-pc/archive")
    if len(sys.argv) > 2:
        ov = json.load(open(sys.argv[2], encoding="utf-8"))
    else:
        with urllib.request.urlopen("https://deeparam.com/data/overlay.json", timeout=60) as r:
            ov = json.load(r)
    ids = json.load(open(os.path.join(REPO, "web", "src", "data", "champion-ids.json")))
    kinds = {ids[c["id"]]: kind(c["typeShare"]["ap"]) for c in ov["champions"]
             if c.get("typeShare") and (c["typeShare"]["ap"] + c["typeShare"]["ad"]) > 0 and c["id"] in ids}
    base = lambda i: i % 10000 if i and i > 100000 else i
    rows = []
    for f in sorted(glob.glob(os.path.join(archive, "games", "*.json.gz"))):
        try:
            g = json.load(gzip.open(f))
        except (OSError, ValueError):
            continue
        for p in g["participants"]:
            k = kinds.get(p["championId"])
            if not k:
                continue
            s = p["stats"]
            rows.append((k, p["championId"], {s.get(f"playerAugment{i}") for i in range(1, 7)} - {0, None},
                         {base(s.get(f"item{i}") or 0) for i in range(7)}))
    by_champ = collections.defaultdict(list)
    for r in rows:
        by_champ[r[1]].append(r)
    data = json.load(open(PAIRS, encoding="utf-8"))
    for pr in data["pairs"]:
        a, item = pr["augment"], pr["item"]
        augs = {a, a - 1000} if 1000 <= a < 2000 else {a}
        out = {}
        def judge(h):
            built = sum(1 for r in h if item in r[3])
            exp = 0.0
            for ch, n in collections.Counter(r[1] for r in h).items():
                rest = [r for r in by_champ[ch] if not r[2] & augs]
                if rest:
                    exp += n * sum(1 for r in rest if item in r[3]) / len(rest)
            b = exp / len(h) if h else 0.0
            return built, b, verdict(built, len(h), b, pr["rate"])

        for k in ("ap", "mixed", "ad"):
            h = [r for r in rows if r[0] == k and r[2] & augs]
            built, b, fits = judge(h)
            # One champion can't carry a kind (Items thread 2026-11-28: 11 of the 12 mages building BotRK with Dual
            # Wield were Kai'Sa, ap 0.82 but 18% AD): a "holds" must survive leaving out the champion with the most
            # builders; if it doesn't, or too few holders are left, the kind has no verdict (null).
            top = collections.Counter(r[1] for r in h if item in r[3]).most_common(1)
            if fits and top:
                _, _, without = judge([r for r in h if r[1] != top[0][0]])
                if not without:
                    fits = None
            out[k] = {"holders": len(h), "built": built, "base": round(b, 3), "fits": fits,
                      "top_builder_share": round(top[0][1] / built, 2) if top and built else 0}
        pr["classes"] = out
    data["classes_note"] = NOTE
    with open(PAIRS, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    for pr in data["pairs"]:
        bad = [k for k, v in pr["classes"].items() if v["fits"] is False]
        if bad:
            print(f"{pr['augmentName']} -> {pr['itemName']}: doesn't hold on {', '.join(bad)} "
                  + "; ".join(f"{k} {v['built']}/{v['holders']} vs {v['base']:.0%}" for k, v in pr["classes"].items() if k in bad))


if __name__ == "__main__":
    main()
