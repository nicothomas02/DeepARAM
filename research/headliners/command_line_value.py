"""Command Line: how much a one-tier-up card is worth on each champion, and whether hacking the weakest card is
always right (Nico 2026-11-28: "pretty much always worth it to reroll on weakest augment").
Card values = the engine's per-champion augment lift (augment-picks.json: win rate above the champion's average,
pooled and shrunk; correlated, not causal). Draws are weighted like the engine's offerWeights
(1 + 0.84 x (pick-rate percentile - 0.5)). Screens are drawn at random from the champion's pool, 3 cards, no repeats.
Run: python3 research/headliners/command_line_value.py <augment-picks.json> [out.json]
"""
import json, random, sys, statistics as st
P = json.load(open(sys.argv[1]))
tier = {int(k): v[1] for k, v in P["augments"].items()}
NEXT = {"silver": "gold", "gold": "prismatic"}
rng = random.Random(1)
rows = {}
for champ, lst in P["champions"].items():
    pool = {t: [] for t in ("silver", "gold", "prismatic")}
    prs = sorted(x[5] for x in lst)
    for x in lst:
        t = tier.get(x[0])
        if t not in pool:
            continue
        pct = sum(p <= x[5] for p in prs) / len(prs)
        pool[t].append((x[0], x[1] * 100, 1 + 0.84 * (pct - 0.5)))
    if any(len(pool[t]) < 5 for t in pool):
        continue
    def draw(t, k, excl=()):
        c = [a for a in pool[t] if a[0] not in excl]
        out = []
        for _ in range(k):
            a = rng.choices(c, weights=[w for _, _, w in c])[0]
            out.append(a); c = [x for x in c if x[0] != a[0]]
        return out
    mean = {t: sum(v * w for _, v, w in pool[t]) / sum(w for *_, w in pool[t]) for t in pool}
    r = {"tier_mean_pts": {t: round(mean[t], 2) for t in pool}}
    for t in ("silver", "gold"):
        gains, pos, keepbest = [], 0, []
        for _ in range(4000):
            cards = draw(t, 3)
            vals = sorted(cards, key=lambda a: a[1])
            weak = vals[0]
            new = draw(NEXT[t], 1)[0]
            best_before = vals[-1][1]
            best_after = max(vals[1][1], vals[2][1], new[1])
            gains.append(best_after - best_before)
            pos += new[1] > weak[1]
        r[t] = {"tier_up_pts": round(mean[NEXT[t]] - mean[t], 2),
                "hack_weakest_gain_pts": round(st.mean(gains), 2),
                "new_card_beats_weakest": round(pos / 4000, 3)}
    rows[champ] = r
gs = [r["gold"]["tier_up_pts"] for r in rows.values()]; ss = [r["silver"]["tier_up_pts"] for r in rows.values()]
print("champions:", len(rows))
print("Silver->Gold tier-up, pts of win rate: median %.2f, range %.2f..%.2f" % (st.median(ss), min(ss), max(ss)))
print("Gold->Prismatic tier-up: median %.2f, range %.2f..%.2f" % (st.median(gs), min(gs), max(gs)))
for t in ("silver", "gold"):
    b = [r[t]["new_card_beats_weakest"] for r in rows.values()]; g = [r[t]["hack_weakest_gain_pts"] for r in rows.values()]
    print(f"{t} screen, hack the weakest card: new card beats it {st.median(b):.0%} (min {min(b):.0%}); best-card gain median {st.median(g):.2f} pts")
top = sorted(rows.items(), key=lambda kv: -kv[1]["gold"]["tier_up_pts"])
print("biggest Gold->Prismatic jump:", [(c, r["gold"]["tier_up_pts"]) for c, r in top[:8]])
print("smallest:", [(c, r["gold"]["tier_up_pts"]) for c, r in top[-8:]])
neg = [(c, r["gold"]["tier_up_pts"]) for c, r in rows.items() if r["gold"]["tier_up_pts"] < 0]
print("Prismatic below Gold on average:", neg)
negs = [(c, r["silver"]["tier_up_pts"]) for c, r in rows.items() if r["silver"]["tier_up_pts"] < 0]
print("Gold below Silver on average:", len(negs), negs[:12])
if len(sys.argv) > 2:
    json.dump(rows, open(sys.argv[2], "w"), indent=0)
