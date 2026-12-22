#!/usr/bin/env python3
"""Would the app pick better cards if it used real pair results instead of hand pair rules?

Held-out test: everything the policies know comes from the older patch; what a pick was worth comes from the newer
one (win rate of real players who held both augments). For each champion and held augment, draw three-card screens of
one rarity from the augments its holders really took next to it (weighted by how often), and let each policy pick:
  own    the card with the best own lift
  rules  own lift + the app's pair points (augment_synergy.json, what rankAugments adds)
  real   own lift + the older patch's real pair lift, shrunk toward the pair's average over champions
"""
import collections, json, math, os, random, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import lifts, load, pool

old_raw, new_raw, vo, vn = sys.argv[1:5]
po, pn = (load(os.path.join(ROOT, f"data/cn/augment_perf/{v}.json")) for v in (vo, vn))
old, raw_new = lifts(load(old_raw), po, 300), load(new_raw)
names = load(os.path.join(ROOT, "web/src/data/augment-names.json"))
rar = {}
for k, v in load(os.path.join(ROOT, "simulator/data/augments.json"))["augments"].items():
    if v.get("id"): rar[int(v["id"])] = v.get("rarity")
pts = collections.defaultdict(dict)
for cid, rows in load(os.path.join(ROOT, "data/estimates/augment_synergy.json"))["champions"].items():
    for p in rows:
        pts[cid][(min(p["a"], p["b"]), max(p["a"], p["b"]))] = p.get("points") or max(p.get("a_first") or 0, p.get("b_first") or 0)

# shrink each champion's pair lift toward the pair's own pooled mean, spread estimated over all pairs
prior, taus = {}, []
for key, by in old.items():
    rows = list(by.values())
    if len(rows) >= 4:
        m, s, t = pool(rows); prior[key] = (m, s); taus.append((t, len(rows)))
tau2 = sum(t * t * n for t, n in taus) / sum(n for _, n in taus)
m2 = sum(m * m - s * s for m, s in prior.values()) / len(prior)
print(f"between-champion spread {math.sqrt(tau2):.2f} pts, spread of pair means {math.sqrt(max(m2, 0)):.2f} pts")
def shrunk(cid, key):
    m, s = prior.get(key, (0.0, math.sqrt(m2)))
    m *= m2 / (m2 + s * s)
    if cid not in old.get(key, {}): return m
    l, v, _ = old[key][cid]
    pv = tau2 + 1 / (1 / m2 + 1 / (s * s))
    return (l * pv + m * v) / (pv + v)

rng = random.Random(1)
tot = collections.Counter(); val = collections.defaultdict(float); diff = []; same = 0
per = collections.defaultdict(list)
for cid, rows in raw_new["champions"].items():
    if cid not in po["champions"]: continue
    c = po["champions"][cid]; own = {a: 100 * l for a, _g, l, *_ in c["augments"]}
    share = {a: g / c["games"] for a, g, *_ in c["augments"]}
    held = collections.defaultdict(list)
    for a, b, n, wr, *_ in rows:
        for x, y in ((a, b), (b, a)):
            if x in own and y in own and rar.get(y): held[x].append((y, n, wr))
    for a, cand in held.items():
        if share[a] < 0.03: continue
        for tier in ("silver", "gold", "prismatic"):
            cs = [t for t in cand if rar[t[0]] == tier]
            if len(cs) < 6: continue
            w = [n for _, n, _ in cs]
            for _ in range(20):
                s = {}
                while len(s) < 3:
                    t = rng.choices(cs, w)[0]; s[t[0]] = t
                s = list(s.values()); k = lambda b: (min(a, b), max(a, b))
                pick = {"own": max(s, key=lambda t: own[t[0]]), "rules": max(s, key=lambda t: own[t[0]] + pts[cid].get(k(t[0]), 0)),
                        "real": max(s, key=lambda t: own[t[0]] + shrunk(cid, k(t[0]))), "best": max(s, key=lambda t: t[2])}
                ww = share[a]
                tot["n"] += ww
                for p, t in pick.items(): val[p] += ww * 100 * t[2]
                val["avg"] += ww * 100 * sum(t[2] for t in s) / 3
                d = 100 * (pick["real"][2] - pick["rules"][2]); per[cid].append((d, ww))
                tot["change"] += ww * (pick["real"][0] != pick["rules"][0]); tot["rulechange"] += ww * (pick["own"][0] != pick["rules"][0])
for p, v in val.items(): print(f"{p:6s} {v / tot['n']:.3f}")
g = [sum(d * w for d, w in v) / sum(w for _, w in v) for v in per.values()]
m = sum(g) / len(g); se = math.sqrt(sum((x - m) ** 2 for x in g) / len(g) / (len(g) - 1))
print(f"real - rules per screen: {m:+.3f} +- {1.96 * se:.3f} pts over {len(g)} champions, better on {sum(x > 0 for x in g)}")
print(f"screens where real picks another card than rules: {tot['change'] / tot['n']:.1%}; rules vs own: {tot['rulechange'] / tot['n']:.1%}; gain when changed {m / (tot['change'] / tot['n']):+.2f} pts")
