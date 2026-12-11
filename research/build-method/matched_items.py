"""Matched item comparisons on the archive (12-10, coordinator/Nico: separate an item's
effect from when it is bought).

For each champion x slot k (k = 1..4: the k-th finished legendary), compare each item's
buyers with the champion's other slot-k buyers:
  naive   = win rate difference, all games pooled
  matched = exact-matched difference inside cells of
            (items finished at the end band = game-length proxy,
             enemy magic-damage share tercile from enemy champions' average mix,
             enemy team strength tercile = mean champion win rate of the 5 enemies)
            combined Mantel-Haenszel style (cell weight n_a*n_b/(n_a+n_b)).
Out of sample: 20 random half splits by game. Pick each cell's best item on half A
(empirical-Bayes shrunk, k=20 games) by naive or matched lead; judge the pick on half B by
both naive and matched lead vs the slot's average buyer.

Usage: python3 matched_items.py archive-players.json archive-teams.json archive-damage.json
"""
import json, sys, random, math
from collections import defaultdict

P = json.load(open(sys.argv[1])); T = json.load(open(sys.argv[2])); D = json.load(open(sys.argv[3]))
BOOTS = {1001, 3006, 3009, 3020, 3047, 3111, 3117, 3158, 3005, 3010, 3013, 2422}
dmg = {(d['game'], d['champion_id']): d for d in D}
# champion average magic share and win rate (pre-game profile, not this game's outcome)
ms, wr = defaultdict(list), defaultdict(list)
for r in P:
    d = dmg.get((r['game'], r['champion_id']))
    if d:
        tot = d['physical'] + d['magic'] + d['true']
        if tot > 0: ms[r['champion_id']].append(d['magic'] / tot)
    wr[r['champion_id']].append(r['win'])
ms = {c: sum(v) / len(v) for c, v in ms.items()}
wr = {c: (sum(v) + 10) / (len(v) + 20) for c, v in wr.items()}
team = {(t['game'], t['win']): t['champions'] for t in T}

def legendaries(r):
    return [i % 10000 for i in (r.get('items_in_order') or []) if i % 10000 not in BOOTS]

rows = []
for r in P:
    enemy = team.get((r['game'], not r['win']))
    if not enemy: continue
    leg = legendaries(r)
    if not leg: continue
    e_ms = sum(ms.get(c, .5) for c in enemy) / 5
    e_wr = sum(wr.get(c, .5) for c in enemy) / 5
    rows.append(dict(game=r['game'], champ=r['champion_id'], win=int(r['win']), leg=leg,
                     n=len(leg), e_ms=e_ms, e_wr=e_wr))

def terc(vals):
    s = sorted(vals); return s[len(s) // 3], s[2 * len(s) // 3]
ms_t, wr_t = terc([x['e_ms'] for x in rows]), terc([x['e_wr'] for x in rows])
band = lambda v, t: 0 if v < t[0] else (1 if v < t[1] else 2)
import os
FACT = os.environ.get('FACTORS', 'len,mix,str').split(',')
for x in rows:
    full = {'len': min(x['n'], 6) // 2, 'mix': band(x['e_ms'], ms_t), 'str': band(x['e_wr'], wr_t)}
    x['cell'] = tuple(full[f] for f in FACT)
print('cells on', FACT)

def leads(sub, k):
    """per (champ, item): naive lead, matched lead, buyers, for slot k."""
    by = defaultdict(list)
    for x in sub:
        if x['n'] >= k: by[x['champ']].append(x)
    out = {}
    for c, xs in by.items():
        items = defaultdict(list)
        for x in xs: items[x['leg'][k - 1]].append(x)
        for it, a in items.items():
            b = [x for x in xs if x['leg'][k - 1] != it]
            if len(a) < 5 or len(b) < 5: continue
            naive = sum(x['win'] for x in a) / len(a) - sum(x['win'] for x in b) / len(b)
            ca, cb = defaultdict(list), defaultdict(list)
            for x in a: ca[x['cell']].append(x['win'])
            for x in b: cb[x['cell']].append(x['win'])
            num = den = 0.
            for cell in ca:
                if cell in cb:
                    na, nb = len(ca[cell]), len(cb[cell]); w = na * nb / (na + nb)
                    num += w * (sum(ca[cell]) / na - sum(cb[cell]) / nb); den += w
            if den == 0: continue
            out[(c, it)] = (naive, num / den, len(a), den)
    return out

# 1) how much does matching move leads (all data)?
for k in (1, 2, 3, 4):
    L = leads(rows, k)
    if not L: continue
    nv = [v[0] for v in L.values()]; mt = [v[1] for v in L.values()]
    mn, mm = sum(nv) / len(nv), sum(mt) / len(mt)
    cov = sum((a - mn) * (b - mm) for a, b in zip(nv, mt))
    corr = cov / math.sqrt(sum((a - mn) ** 2 for a in nv) * sum((b - mm) ** 2 for b in mt))
    shift = sorted(abs(a - b) * 100 for a, b in zip(nv, mt))
    # leader changes per champion
    best_n, best_m = {}, {}
    for (c, it), v in L.items():
        if v[2] < 10: continue
        if c not in best_n or v[0] > L[(c, best_n[c])][0]: best_n[c] = it
        if c not in best_m or v[1] > L[(c, best_m[c])][1]: best_m[c] = it
    ch = sum(best_n[c] != best_m[c] for c in best_n)
    print(f"slot {k}: {len(L)} champ-items, corr naive vs matched {corr:.2f}, |shift| median {shift[len(shift)//2]:.1f} p90 {shift[9*len(shift)//10]:.1f} pts, leader changes {ch}/{len(best_n)}")

# 2) out of sample
games = sorted({x['game'] for x in rows})
res = defaultdict(list); seedres = defaultdict(lambda: defaultdict(list))
for seed in range(20):
    rnd = random.Random(seed); g = set(rnd.sample(games, len(games) // 2))
    A = [x for x in rows if x['game'] in g]; B = [x for x in rows if x['game'] not in g]
    for k in (1, 2, 3):
        LA, LB = leads(A, k), leads(B, k)
        for method, idx in (('naive', 0), ('matched', 1)):
            best = {}
            for (c, it), v in LA.items():
                s = v[idx] * v[2] / (v[2] + 20)  # EB shrink toward 0 lead
                if c not in best or s > best[c][1]: best[c] = (it, s)
            for c, (it, _) in best.items():
                if (c, it) in LB:
                    res[(method, 'judge_naive')].append(LB[(c, it)][0])
                    res[(method, 'judge_matched')].append(LB[(c, it)][1])
                    seedres[seed][(method, 'judge_naive')].append(LB[(c, it)][0])
                    seedres[seed][(method, 'judge_matched')].append(LB[(c, it)][1])
for key, v in sorted(res.items()):
    m = sum(v) / len(v); sd = math.sqrt(sum((x - m) ** 2 for x in v) / (len(v) - 1))
    print(key, f"{100*m:+.2f} pts, n={len(v)} (sd/sqrt(n/20) {100*sd/math.sqrt(len(v)/20):.2f})")

for judge in ('judge_naive', 'judge_matched'):
    d = [100 * (sum(seedres[s][('matched', judge)]) / len(seedres[s][('matched', judge)]) - sum(seedres[s][('naive', judge)]) / len(seedres[s][('naive', judge)])) for s in seedres]
    m = sum(d) / len(d); sd = math.sqrt(sum((x - m) ** 2 for x in d) / (len(d) - 1))
    print(f"matched pick minus naive pick, {judge}: {m:+.2f} pts (seed sd {sd:.2f}, {sum(x > 0 for x in d)}/20 seeds better)")
