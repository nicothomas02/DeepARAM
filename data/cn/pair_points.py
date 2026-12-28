"""What holding one augment adds to another on each champion, from real games (Nico 2026-12-22, card "Real results
first": real pair results set the app's pair bonuses, hand rules only where games are thin).

One champion's games with a pair are few, so each result is pulled toward the pair's own average over champions, and
that average toward zero, by how noisy each is (empirical Bayes; the spreads are fitted on the same table). Lifts are
synergy_leads.lifts: win-rate points over the two augments added up, centered on the champion's mean pair lift.
The pair's average also counts the previous patch (synergy_leads/<version>.json).

A champion with too few games of a pair gets the pair's average (2026-12-27: Don't Blink was the top card on Ekko
holding Heavy Is The Crown, which slows its holder; the six champions with games lose 2 to 4 points with the two, Ekko
had too few games, and no row read as no effect). Predicting a champion from the others comes out one to one, also
where it has 300 to 400 games or none on the patch before (research/synergy-scan/pair_average.py).

    python3 data/cn/augment_pairs.py --raw raw.json && python3 data/cn/pair_points.py raw.json

Writes pair_points/<version>.json:

    {"version", "date", "judged", "fields": ["a", "b", "points"], "champions": {champion_id: [[a, b, points], ...]}}

with a < b and points to a tenth. It holds every pair worth SHOW_POINTS or more either way, plus every pair with a hand
rule that games can speak for, even at 0 (web/src/lib/pair-points.ts then drops the rule's own points). A pair that is
missing is worth little or has too few games on every champion; only then does a hand rule keep its points. `judged`
counts the champion pairs with games of their own: a new patch's file waits until it has half as many as the last one, so
the site keeps the old one through a patch's first days. Checked by research/synergy-scan/pair_policy.py.
"""
import glob
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from synergy_leads import MIN_CHAMPIONS, NOT_PICKS, ROOT, lifts, load, pool  # noqa: E402

OUT = os.path.join(HERE, "pair_points")
MIN_GAMES = 300  # per champion and pair, all augment_pairs.py --raw has
SHOW_POINTS = 1.0  # 0.5 keeps 13% more of the gain for 2.6 times the pairs (held-out test, 16.23 -> 16.24)
NEW_PATCH_SHARE = 0.5
FIELDS = ["a", "b", "points"]


def points(table, before=()):
    """({champion: {(a, b): points}}, {(a, b): average}): each champion's own result pulled toward the pair's average,
    and the averages of pairs MIN_CHAMPIONS+ champions have, for champions with too few games of their own. `before`:
    the previous patch's averages, [a, b, lift, se, ...] (synergy_leads/<version>.json)."""
    table = {k: by for k, by in table.items() if not set(k) & NOT_PICKS}
    means, spread = {}, []
    for key, by in table.items():
        if len(by) >= MIN_CHAMPIONS:
            mean, se, tau = pool(list(by.values()))
            means[key] = (mean, se)
            spread.append((tau, len(by)))
    if not means:
        return {}, {}
    for a, b, lift, se, *_ in before:
        if not {a, b} & NOT_PICKS:
            mean, now = means.get((a, b), (0.0, math.inf))
            w, w0 = now ** -2, se ** -2
            means[a, b] = ((mean * w + lift * w0) / (w + w0), (w + w0) ** -0.5)
    tau2 = sum(t * t * n for t, n in spread) / sum(n for _, n in spread)  # one pair, champion to champion
    sd2 = max(1e-6, sum(m * m - s * s for m, s in means.values()) / len(means))  # pair averages around zero
    average = {}
    for key in {**table, **means}:
        if key in means:
            mean, se = means[key]
            average[key] = (mean * sd2 / (sd2 + se * se), sd2 * se * se / (sd2 + se * se))
        else:
            average[key] = (0.0, sd2)
    out = {}
    for key, by in table.items():
        mean, var = average[key]
        prior = var + tau2
        for cid, (lift, v, _) in by.items():
            out.setdefault(cid, {})[key] = (lift * prior + mean * v) / (prior + v)
    return out, {key: average[key][0] for key in means}


def rows(champion, average, ruled, show=SHOW_POINTS, pool=()):
    """One champion's [a, b, points]: clear enough to matter, or answering a hand rule. A pair of augments its players
    take (`pool`) with too few games of its own has the pair's average."""
    all_pairs = {k: p for k, p in average.items() if k in ruled or (k[0] in pool and k[1] in pool)} | champion
    return sorted([a, b, round(p, 1) + 0.0] for (a, b), p in all_pairs.items() if abs(p) >= show or (a, b) in ruled)


def earlier(folder, version):
    """The versions before `version` with a file in data/cn/<folder>, oldest first."""
    number = lambda v: [int(x) for x in v.split(".")]
    found = [os.path.basename(f)[:-5] for f in glob.glob(os.path.join(HERE, folder, "[0-9]*.json"))]
    return sorted((v for v in found if number(v) < number(version)), key=number)


def main():
    raw = load(sys.argv[1])
    version = raw["version"]
    perf = load(os.path.join(HERE, "augment_perf", f"{version}.json"))
    leads = earlier("synergy_leads", version)
    old = load(os.path.join(HERE, "synergy_leads", f"{leads[-1]}.json"))["pairs"] if leads else ()
    by, average = points(lifts(raw, perf, MIN_GAMES), old)
    rules = load(os.path.join(ROOT, "data/estimates/augment_synergy.json"))["champions"]
    ruled = {cid: {(min(p["a"], p["b"]), max(p["a"], p["b"])) for p in r} for cid, r in rules.items()}
    judged = sum(len(c) for c in by.values())
    before = earlier("pair_points", version)
    if before and judged < NEW_PATCH_SHARE * load(os.path.join(OUT, f"{before[-1]}.json"))["judged"]:
        print(f"pair_points {version}: only {judged} pairs have games yet, keeping {before[-1]}")
        return
    out = {"version": version, "date": raw.get("date", ""), "judged": judged, "fields": FIELDS,
           "champions": {cid: rows(c, average, ruled.get(cid, set()), pool={a for a, *_ in perf["champions"][cid]["augments"]})
                         for cid, c in sorted(by.items(), key=lambda x: int(x[0]))}}
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f"{version}.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = [len(r) for r in out["champions"].values()]
    print(f"pair_points {version}: {sum(n)} pairs on {len(n)} champions, {judged} with games")


if __name__ == "__main__":
    main()
