#!/usr/bin/env python3
"""Does the app pick better cards with real pair results (data/cn/pair_points.py) than with the hand pair rules?

Held-out test: everything the policies know comes from the older patch; what a pick was worth comes from the newer one
(win rate of real players who held both augments). For each champion and held augment, draw three-card screens of one
rarity from the augments its holders really took next to it (weighted by how often), and let each policy pick:
  own    the card with the best own lift
  rules  own lift + the hand rules' points (augment_synergy.json) without the ones a champion's own clear pairs
         contradict (augment_pairs/), the app until 2026-12-22
  real   own lift + the shipped points: pair_points.py on the older patch, hand rules where it has no pair
  best   the card that really won most (the ceiling)

    python3 research/synergy-scan/pair_policy.py raw_old.json raw_new.json 16.23 16.24
(raw = data/cn/augment_pairs.py --raw; four processes, about a minute)
"""
import collections, math, multiprocessing, os, random, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
import pair_points as P
from synergy_leads import lifts, load

old_raw, new_raw, vo, vn = sys.argv[1:5]
SHOWS = [float(x) for x in os.environ.get("SHOWS", str(P.SHOW_POINTS)).split(",")]
po = load(os.path.join(ROOT, f"data/cn/augment_perf/{vo}.json"))
rar = {int(v["id"]): v.get("rarity") for v in load(os.path.join(ROOT, "simulator/data/augments.json"))["augments"].values() if v.get("id")}
hand = collections.defaultdict(dict)
for cid, rows in load(os.path.join(ROOT, "data/estimates/augment_synergy.json"))["champions"].items():
    for p in rows:
        hand[cid][(min(p["a"], p["b"]), max(p["a"], p["b"]))] = p.get("points") or max(p.get("a_first") or 0, p.get("b_first") or 0)
hand_all = {cid: dict(t) for cid, t in hand.items()}
for cid, rows in load(os.path.join(ROOT, f"data/cn/augment_pairs/{vo}.json"))["champions"].items():
    for a, b, _n, _w, _e, lift in rows:
        if hand[cid].get((a, b), 0) * lift < 0:
            del hand[cid][(a, b)]
by, average = P.points(lifts(load(old_raw), po, P.MIN_GAMES))
new = load(new_raw)["champions"]


def tables(cid):
    out = {"own": {}, "rules": hand[cid]}
    for show in SHOWS:
        got = {(a, b): p if abs(p) >= 0.3 else 0 for a, b, p in P.rows(by.get(cid, {}), average, set(hand_all.get(cid, {})), show)}
        out["real" if len(SHOWS) == 1 else f"real {show}"] = {**hand[cid], **got}
    return out


def champion(cid):
    """{policy: average win rate of its picks}, share of screens where real and rules pick apart."""
    c, rng, pts = po["champions"][cid], random.Random(int(cid)), tables(cid)
    own = {a: 100 * lift for a, _g, lift, *_ in c["augments"]}
    share = {a: g / c["games"] for a, g, *_ in c["augments"]}
    held = collections.defaultdict(list)
    for a, b, n, wr, *_ in new[cid]:
        for x, y in ((a, b), (b, a)):
            if x in own and y in own and rar.get(y):
                held[x].append((y, n, wr))
    val, total, apart, last = collections.Counter(), 0.0, 0.0, list(pts)[-1]
    for a, cand in held.items():
        if share[a] < 0.03:
            continue
        for tier in ("silver", "gold", "prismatic"):
            cs = [t for t in cand if rar[t[0]] == tier]
            if len(cs) < 6:
                continue
            score = {k: {t[0]: own[t[0]] + tab.get((min(a, t[0]), max(a, t[0])), 0) for t in cs} for k, tab in pts.items()}
            draws = iter(rng.choices(cs, [n for _, n, _ in cs], k=400))
            for _ in range(20):
                s = {}
                while len(s) < 3:
                    t = next(draws, None) or rng.choice(cs)
                    s[t[0]] = t
                pick = {k: max(s.values(), key=lambda t: sc[t[0]]) for k, sc in score.items()}
                pick["best"] = max(s.values(), key=lambda t: t[2])
                total += share[a]
                for k, t in pick.items():
                    val[k] += share[a] * 100 * t[2]
                apart += share[a] * (pick[last][0] != pick["rules"][0])
    return ({k: v / total for k, v in val.items()}, apart / total) if total else None


if __name__ == "__main__":
    with multiprocessing.get_context("fork").Pool(4) as pool:
        got = [r for r in pool.map(champion, [c for c in new if c in po["champions"]], chunksize=4) if r]
    n = len(got)
    for k in got[0][0]:
        d = [v[k] - v["rules"] for v, _ in got]
        m = sum(d) / n
        se = math.sqrt(sum((x - m) ** 2 for x in d) / n / (n - 1))
        print(f"{k:9s} {sum(v[k] for v, _ in got) / n:.3f}  vs rules {m:+.3f} +- {1.96 * se:.3f} pts, better on {sum(x > 0 for x in d)} of {n} champions")
    print(f"screens where real picks another card than rules: {sum(x for _, x in got) / n:.1%}")
