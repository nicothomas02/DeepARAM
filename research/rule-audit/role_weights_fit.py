"""Refit the simulator's role weights (data/estimates/champion_upgrades.py ROLE_WEIGHTS: healing+shielding worth,
crowd control worth, staying-alive weight) so the Pentakill start pick the simulator makes matches real games.
Inputs: role_weights_sims.json (role_weights_sims.py) and AramHex Empower results (augments HEAVY Q / POWER W /
THRASH E, data/aramhex/patches/<patch>/augments.json, games and wins held at game end).
Score of a weight set on a patch: mean regret, the real win-rate lead of the champion's best Empower over the one
the simulator picks (points; 0 = always the real best), and agreement on champions with a clear real best (z >= 2).
Fit on 16.21 + 16.22, judged on 16.23 (held out), and 2-fold across champions within each role.
Run: python3 research/rule-audit/role_weights_fit.py
"""
import itertools, json, math, os, random
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
S = json.load(open(os.path.join(HERE, "role_weights_sims.json")))
NOW = {k: tuple(v) for k, v in S["role_weights_now"].items()}
EMP = {"Q": "3170", "W": "3171", "E": "3172"}

def real(patches):
    out = {}
    for p in patches:
        a = json.load(open(os.path.join(ROOT, "data/aramhex/patches", p, "augments.json"))); a = a.get("champions", a)
        for c, rows in a.items():
            for s, e in EMP.items():
                g, w = rows.get(e, [0, 0]); o = out.setdefault(c, {}).setdefault(s, [0, 0]); o[0] += g; o[1] += w
    res = {}
    for c, r in out.items():
        if len(r) < 3 or min(g for g, _ in r.values()) < 200: continue
        tot = sum(g for g, _ in r.values()); mean = sum(w for _, w in r.values()) / tot
        lift = {s: 100 * (w / g - mean) for s, (g, w) in r.items()}
        best = max(lift, key=lift.get); (b, (g1, w1)), = [(best, r[best])]
        p1 = w1 / g1; z = min((p1 - w / g) / math.sqrt(p1 * (1 - p1) / g1 + (w / g) * (1 - w / g) / g) for s, (g, w) in r.items() if s != best)
        res[c] = {"lift": lift, "best": best, "z": z}
    return res

def gain(st, s, w):
    wh, wc, ws = w
    base, new, ref = st["base"], st[s]["sim"], max(st["base"]["mean_dps"], st["cc_ref"], 1.0)
    tv = lambda x: x["mean_dps"] + (wh * (x["healing"] + x["shielding"]) + wc * ref * x["cc_hard_seconds"]) / max(x["time_alive"], 1.0)
    extra = wh * st[s]["heal_extra"] + wc * st[s]["cc_extra"]
    alive = math.log(max(new["time_alive"], 0.1) / max(base["time_alive"], 0.1))
    return math.log(max(tv(new) + extra, 1e-6) / max(tv(base), 1e-6)) + ws * alive

def pick(ch, w):
    sc = {s: sum(gain(st, s, w) for st in ch["stages"].values()) / 3 for s in "QWE"}
    return max(sc, key=sc.get)

def score(champs, R, wmap):
    reg, n, clear, agree = 0.0, 0, 0, 0
    for k, ch in champs:
        r = R.get(str(ch["champion_id"]))
        if not r: continue
        p = pick(ch, wmap[ch["role"]]); reg += r["lift"][r["best"]] - r["lift"][p]; n += 1
        if r["z"] >= 2: clear += 1; agree += p == r["best"]
    return {"regret": round(reg / max(n, 1), 3), "n": n, "clear": clear, "agree": agree}

GRID = list(itertools.product([0, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5], [0, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5], [0, 0.1, 0.25, 0.4, 0.6, 0.8, 1.0]))
def fit(champs, R):
    roles = sorted({ch["role"] for _, ch in champs}); best = {}
    for role in roles:
        cs = [(k, ch) for k, ch in champs if ch["role"] == role]
        # ties broken toward today's weights (fewest moves)
        best[role] = min(GRID, key=lambda w: (score(cs, R, {role: w})["regret"], sum(abs(a - b) for a, b in zip(w, NOW[role]))))
    return best

champs = sorted(S["champions"].items())
TRAIN, TEST = real(["16.21", "16.22"]), real(["16.23"])
fitted = fit(champs, TRAIN)
out = {"now": NOW, "fitted": fitted,
       "train 16.21+16.22": {"now": score(champs, TRAIN, NOW), "fitted": score(champs, TRAIN, fitted)},
       "held-out 16.23": {"now": score(champs, TEST, NOW), "fitted": score(champs, TEST, fitted)}}
# 2-fold across champions (fit on half, judge the other half, 16.23), 20 splits
rnd, cv = random.Random(26), []
for _ in range(20):
    sh = champs[:]; rnd.shuffle(sh); a, b = sh[::2], sh[1::2]
    for tr, te in ((a, b), (b, a)):
        f = fit(tr, TRAIN); cv.append((score(te, TEST, NOW)["regret"], score(te, TEST, f)["regret"]))
d = [x - y for x, y in cv]; m = sum(d) / len(d)
out["2-fold champions, 16.23 regret now - fitted (pts)"] = [round(m, 3), round((sum((x - m) ** 2 for x in d) / (len(d) - 1)) ** 0.5, 3)]
by = {}
for role in sorted(NOW):
    cs = [(k, ch) for k, ch in champs if ch["role"] == role]
    by[role] = {"now": score(cs, TEST, NOW), "fitted": score(cs, TEST, fitted)}
out["held-out 16.23 by role"] = by
json.dump(out, open(os.path.join(HERE, "role_weights_fit.json"), "w"), indent=1)
print(json.dumps(out, indent=1))
