"""Lolalytics-style extrapolated item sets on the Mayhem archive (Nico 2026-12-10: "see if Lolalytics build methodology
like extrapolated builds can improve our systems"). Methods only, our own archive data.
A 3-item core's win rate, per champion, three ways:
  built     players whose first three finished items are the core (Lolalytics "Actually Built Sets")
  combined  built + players who ended with fewer items, credited fractionally to the cores their items were heading to
            (by how often players with the same first one or two items went on to each core: "Extrapolated" + "Combined")
Split-half by game: pick each champion's best core on half A (empirical-Bayes shrunk win rate, as DeepScore), score it on
half B's win rate of that core (both definitions), vs the champion's average core. Also: win rate by finished-item count.
   python3 extrapolated_sets.py archive-players.json
"""
import json, sys, random
from collections import defaultdict

P = [r for r in json.load(open(sys.argv[1])) if r.get("items_in_order")]

def tables(rows):
    by = defaultdict(list)
    for r in rows: by[r["champion_id"]].append(r)
    out = {}
    for c, rs in by.items():
        built = defaultdict(lambda: [0.0, 0.0])
        nxt = defaultdict(lambda: defaultdict(float))   # prefix set -> core -> count (players with 3+ items)
        for r in rs:
            it = [i % 10000 for i in r["items_in_order"]]
            if len(it) >= 3:
                core = frozenset(it[:3])
                built[core][0] += 1; built[core][1] += r["win"]
                nxt[frozenset(it[:2])][core] += 1; nxt[frozenset(it[:1])][core] += 1
        comb = defaultdict(lambda: [0.0, 0.0], {k: v[:] for k, v in built.items()})
        for r in rs:
            it = [i % 10000 for i in r["items_in_order"]]
            if 1 <= len(it) < 3:
                d = nxt.get(frozenset(it))
                if not d: continue
                tot = sum(d.values())
                for core, n in d.items():
                    comb[core][0] += n / tot; comb[core][1] += r["win"] * n / tot
        out[c] = (dict(built), dict(comb))
    return out

def shrunk(t, k=20):
    g = sum(v[0] for v in t.values()); w = sum(v[1] for v in t.values())
    m = w / g if g else 0.5
    return {c: (v[1] + k * m) / (v[0] + k) for c, v in t.items()}, m

games = sorted({r["game"] for r in P})
res = defaultdict(list)
for seed in range(20):
    rng = random.Random(seed); A = set(rng.sample(games, len(games) // 2))
    TA = tables([r for r in P if r["game"] in A]); TB = tables([r for r in P if r["game"] not in A])
    for c in TA:
        if c not in TB: continue
        for name, ia in (("built", 0), ("combined", 1)):
            sa, _ = shrunk(TA[c][ia])
            cand = [k for k, v in TA[c][ia].items() if v[0] >= 3]
            if len(cand) < 2: continue
            best = max(cand, key=lambda k: sa[k])
            for ev, ib in (("B_built", 0), ("B_combined", 1)):
                tb = TB[c][ib]
                if best not in tb or tb[best][0] < 1: continue
                g = sum(v[0] for v in tb.values()); w = sum(v[1] for v in tb.values())
                res[(name, ev)].append((tb[best][1] / tb[best][0] - w / g, tb[best][0]))
print("pick on half A by -> lead of that core on half B (win pts vs champion's average core), games-weighted")
for k, v in sorted(res.items()):
    W = sum(n for _, n in v); m = sum(x * n for x, n in v) / W
    print(f"  {k[0]:9s} judged on {k[1]:11s}: {100*m:+.2f} pts (n={len(v)} picks)")
cnt = defaultdict(lambda: [0, 0])
for r in P: n = min(len(r["items_in_order"]), 7); cnt[n][0] += 1; cnt[n][1] += r["win"]
print("win rate by finished items:", {n: round(w / g, 3) for n, (g, w) in sorted(cnt.items())})
