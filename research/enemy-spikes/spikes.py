"""Enemy spikes, step 2: when an enemy just finished a damage item, does buying the item that defends against that damage
type NEXT (instead of something else) pay more than it does at other times? (Nico 2026-12-10 approved idea 2,
"enemy-aware item timing: when an enemy spikes, move defensive picks earlier, using data plus the simulator".)

Decision = a player's legendary or tier-2 boots purchase (all ten players of the owner archive). Treated = an item that
defends against damage type X (magic resist for magic, armor for physical); controls = other purchases at the same
decision (same class, same item slot, minute +-1, team gold lead +-1,500, another game). "Spike" = an enemy finished a
legendary that deals X in the 3 minutes before the purchase. Outcomes over the next 5 minutes: X damage taken per minute,
X share of damage taken, deaths, and the team's gold lead change. Counter timing effect = (treated - matched) after a
spike minus the same without one (difference-in-differences, game-clustered bootstrap). Placebo = the 5 minutes before.

  python3 spikes.py compact.json.gz out.json
"""
import collections, gzip, json, math, os, random, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(os.path.dirname(HERE))
IN, OUT = sys.argv[1:3]
WIN = int(os.environ.get("WIN", 5)); SPIKE = int(os.environ.get("SPIKE", 180))
ITEMS = {int(k): v for k, v in json.load(open(os.path.join(REPO, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"].items() if int(k) < 10000}
TAGS = json.load(open(os.path.join(REPO, "champions/tags.json")))["champions"]
CLS = {v["id"]: (v.get("classes") or ["?"])[0] for v in TAGS.values()}
norm = lambda i: (int(i or 0) % 10000) if int(i or 0) >= 100000 else int(i or 0)
st_ = lambda i, k: (ITEMS.get(i) or {}).get("stats", {}).get(k, 0)
def boots2(i):
    it = ITEMS.get(i); return bool(it) and 1001 in [int(x) for x in it.get("from") or []]
def legendary(i):
    it = ITEMS.get(i); return bool(it) and not boots2(i) and it["gold"]["total"] >= 2200 and not it.get("into")
def defends(i):
    """'magic', 'physical' or None: what damage the item defends against."""
    if not (legendary(i) or boots2(i)): return None
    mr, ar = st_(i, "FlatSpellBlockMod"), st_(i, "FlatArmorMod")
    if mr and not ar: return "magic"
    if ar and not mr: return "physical"
    return None
def deals(i):
    if not legendary(i): return None
    if st_(i, "FlatMagicDamageMod"): return "magic"
    if st_(i, "FlatPhysicalDamageMod") or st_(i, "FlatCritChanceMod") or st_(i, "PercentAttackSpeedMod"): return "physical"
    return None
TX = {"physical": 4, "magic": 5}

dec = []
for line in gzip.open(IN, "rt"):
    g = json.loads(line); ps = g["players"]
    nmin = len(ps[0]["f"])
    if g["dur"] < 600: continue
    gold = {t: [sum((p["f"][m][10] or 0) for p in ps if p["team"] == t) for m in range(nmin)] for t in (100, 200)}
    buys = {}
    for p in ps:
        b = []
        for ev in p["items"]:
            if ev[1] == "P":
                i = norm(ev[2])
                if legendary(i) or boots2(i): b.append((ev[0], i))
        buys[p["pid"]] = b
    for p in ps:
        T = p["team"]; foes = [q for q in ps if q["team"] != T]
        spikes = [(t, deals(i)) for q in foes for t, i in buys[q["pid"]] if deals(i)]
        slot = 0; seen = set()
        for t, i in buys[p["pid"]]:
            if i in seen: continue
            seen.add(i)
            s = "B" if boots2(i) else "L%d" % min(5, slot + 1)
            if not boots2(i): slot += 1
            m0 = int(math.ceil(t / 60))
            if m0 - WIN < 1 or m0 + WIN >= nmin: continue
            f = p["f"]
            def rate(k, a, b): return ((f[b][k] or 0) - (f[a][k] or 0)) / (b - a)
            tot = lambda a, b: sum((f[b][k] or 0) - (f[a][k] or 0) for k in (4, 5, 6))
            row = {"game": g["game"], "champ": p["champ"], "cls": CLS.get(p["champ"], "?"), "slot": s, "t": t / 60, "item": i,
                   "def": defends(i), "lead": gold[T][m0 - 1] - gold[300 - T][m0 - 1], "who": p["who"],
                   "dlead": (gold[T][m0 + WIN] - gold[300 - T][m0 + WIN]) - (gold[T][m0] - gold[300 - T][m0]),
                   "dlead0": (gold[T][m0 - 1] - gold[300 - T][m0 - 1]) - (gold[T][m0 - 1 - WIN] - gold[300 - T][m0 - 1 - WIN]) if m0 - 1 - WIN >= 0 else None,
                   "deaths": sum(1 for d in p["deaths"] if t < d <= t + 60 * WIN), "deaths0": sum(1 for d in p["deaths"] if t - 60 * WIN < d <= t)}
            for X, k in TX.items():
                row["spike_" + X] = sum(1 for ts, x in spikes if x == X and t - SPIKE <= ts <= t)
                row["held_" + X] = sum(1 for ts, x in spikes if x == X and ts <= t)
                row["taken_" + X] = rate(k, m0, m0 + WIN); row["taken0_" + X] = rate(k, m0 - WIN, m0 - 1) if m0 - WIN >= 0 else None
                tt, tt0 = tot(m0, m0 + WIN), tot(m0 - WIN, m0 - 1)
                row["share_" + X] = ((f[m0 + WIN][k] or 0) - (f[m0][k] or 0)) / tt if tt > 0 else None
                row["share0_" + X] = ((f[m0 - 1][k] or 0) - (f[m0 - WIN][k] or 0)) / tt0 if tt0 > 0 else None
                # the enemy team's X damage to champions per minute over the last 3 minutes (what a spike feels like)
                row["foe_" + X] = sum(((q["f"][m0 - 1][k - 3] or 0) - (q["f"][max(0, m0 - 4)][k - 3] or 0)) for q in foes) / 3
            dec.append(row)
print("decisions", len(dec), file=sys.stderr)

def matched(X, spike, key, before=False):
    pool = collections.defaultdict(list)
    for d in dec:
        if (d["spike_" + X] > 0) == spike: pool[(d["cls"], d["slot"])].append(d)
    out = []
    k = key.replace("_", "0_") if before and "_" in key else (key + "0" if before else key)
    for ds in pool.values():
        tr = [d for d in ds if d["def"] == X]; ot = [d for d in ds if d["def"] != X]
        for d in tr:
            if d[k] is None: continue
            m = [o[k] for o in ot if o["game"] != d["game"] and abs(o["t"] - d["t"]) <= 1 and abs(o["lead"] - d["lead"]) <= 1500 and o[k] is not None]
            if len(m) >= 3: out.append((d["game"], d[k] - st.mean(m)))
    return out

def boot(a, b=None, n=1000, seed=7):
    rnd = random.Random(seed)
    def grp(v):
        by = collections.defaultdict(list)
        for g, x in v: by[g].append(x)
        return by
    A = grp(a); B = grp(b) if b is not None else None; ga = list(A); gb = list(B) if B else None
    mean = lambda by, gs: st.mean([x for g in gs for x in by[g]])
    est = st.mean(x for _, x in a) - (st.mean(x for _, x in b) if b else 0)
    res = sorted(mean(A, [rnd.choice(ga) for _ in ga]) - (mean(B, [rnd.choice(gb) for _ in gb]) if B else 0) for _ in range(n))
    return [round(est, 3), round(res[int(.025 * n)], 3), round(res[int(.975 * n)], 3)]

rep = {"decisions": len(dec), "window_min": WIN, "spike_s": SPIKE, "results": {}}
for X in TX:
    for key in ("taken_" + X, "share_" + X, "deaths", "dlead"):
        r = {}
        for before in (False, True):
            a, b = matched(X, True, key, before), matched(X, False, key, before)
            if len(a) < 20 or len(b) < 20: continue
            tag = "placebo" if before else "after"
            r[tag] = {"n_spike": len(a), "n_none": len(b), "spike": boot(a), "none": boot(b), "did": boot(a, b)}
        rep["results"][f"{X}:{key}"] = r
        if "after" in r:
            print(X, key, "spike", r["after"]["spike"], "none", r["after"]["none"], "DiD", r["after"]["did"], "placebo DiD", r.get("placebo", {}).get("did"), "n", r["after"]["n_spike"], r["after"]["n_none"], file=sys.stderr)
json.dump(rep, open(OUT, "w"), indent=1)
json.dump(dec, gzip.open(OUT.replace(".json", "-rows.json.gz"), "wt"))
