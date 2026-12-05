"""Do tenacity / cleanse items do their job against heavy crowd control? (Nico 2026-12-04: Mercurial on Yunara vs Leona
and Alistar; engine rule ccCounters, build-engine.ts triggers(), 3+ Catcher/Vanguard enemies.)

Match data has no "crowd control received" stat, so the mechanism test here uses deaths: for each boots / legendary
purchase in the archive (all ten players), the buyer's deaths over the next 5 minutes. Effect = buyer of the counter
item minus matched buyers of something else (same slot, same class, minute +-1, team win chance +-0.06, another game,
same enemy lock-down bucket). The rule holds when the counter's death cut is clearly bigger against 3+ lock-down
enemies than against 0-1 (difference-in-differences, game-clustered bootstrap). Placebo: the same for deaths in the
5 minutes BEFORE the purchase (should not move).

  python research/counter-items/cc_counter_test.py --archive <DeepARAM-PC>/archive --model <DeepARAM-PC>/live-window/model.json
"""
import argparse, collections, glob, gzip, json, math, os, random, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
ap = argparse.ArgumentParser()
ap.add_argument("--archive", required=True)
ap.add_argument("--model", required=True)
ap.add_argument("--items", default=os.path.join(REPO, "web/public/assets/dd/16.23.1/data/en_US/item.json"))
ap.add_argument("--out", default=os.path.join(HERE, "cc_counter_test.json"))
ap.add_argument("--window", type=int, default=5)
A = ap.parse_args()

M = json.load(open(A.model, encoding="utf-8"))
W = M["weights"]
CLS = {int(k): v.get("class", "?") for k, v in M["champions"].items() if str(k).isdigit()}
TAGS = json.load(open(os.path.join(REPO, "champions", "tags.json"), encoding="utf-8"))["champions"]
CATCH = {v["id"] for v in TAGS.values() if set(v.get("subclasses", [])) & {"Catcher", "Vanguard"}}
feed = json.load(open(os.path.join(REPO, "data", "cn", "history", "by_patch.json"), encoding="utf-8"))["champions"]
FP = {p: {r["id"]: r["win_rate"] for r in rows} for p, rows in feed.items()}
pkey = lambda p: tuple(map(int, p.split(".")))
def patch_wr(v):
    t = tuple(map(int, v.split(".")[:2]))
    p = max((p for p in FP if pkey(p) <= t), key=pkey, default=None)
    return FP.get(p) or {}

ITEMS = {int(k): v for k, v in json.load(open(A.items, encoding="utf-8"))["data"].items() if int(k) < 10000}
norm = lambda i: (int(i or 0) % 10000) if int(i or 0) >= 100000 else int(i or 0)
def boots(i):
    it = ITEMS.get(i); return bool(it) and 1001 in [int(x) for x in it.get("from") or []]
def legendary(i):
    it = ITEMS.get(i)
    return bool(it) and not boots(i) and it["gold"]["total"] >= 2200 and not it.get("into")
sig = lambda z: 1 / (1 + math.exp(-z))

rows = []
for gp in sorted(glob.glob(os.path.join(A.archive, "games", "*.json.gz"))):
    tp = os.path.join(A.archive, "timelines", os.path.basename(gp))
    if not os.path.exists(tp): continue
    g = json.load(gzip.open(gp, "rt", encoding="utf-8"))
    if g.get("gameMode") != "KIWI": continue
    dur = g["gameDuration"]; dur = dur / 1000 if dur > 10000 else dur
    if dur < 300: continue
    frames = json.load(gzip.open(tp, "rt", encoding="utf-8"))["frames"]
    parts = {q["participantId"]: q for q in g["participants"]}
    team = {k: q["teamId"] for k, q in parts.items()}
    wr = patch_wr(g["gameVersion"])
    ev = [e for fr in frames for e in fr.get("events") or []]
    if not any(e.get("type") == "ITEM_PURCHASED" for e in ev): continue
    kills = [e for e in ev if e.get("type") == "CHAMPION_KILL" and e.get("victimId") in team]
    blds = [e for e in ev if e.get("type") == "BUILDING_KILL"]
    nmin = len(frames)
    winp = {}
    for t in (100, 200):
        comp = sum((wr.get(q["championId"], .5) - .5) * (1 if q["teamId"] == t else -1) for q in parts.values())
        ps = []
        for m in range(nmin):
            tms = m * 60000
            kd = sum(1 if team.get(e.get("killerId")) == t else -1 for e in kills if e["timestamp"] <= tms and e.get("killerId") in team)
            td = sum(1 if e.get("teamId") != t else -1 for e in blds if e["timestamp"] <= tms)
            pf = frames[m]["participantFrames"]
            lv = sum((pf.get(str(k)) or {}).get("level", 0) * (1 if tt == t else -1) for k, tt in team.items())
            mm = m / 10; x = [1, comp * 10, kd / 5, td, lv / 5, kd / 5 * mm, td * mm, lv / 5 * mm]
            ps.append(sig(sum(a * b for a, b in zip(W, x))))
        winp[t] = ps
    catch = {t: sum(1 for q in parts.values() if q["teamId"] != t and q["championId"] in CATCH) for t in (100, 200)}
    ccrate = {t: sum(q["stats"].get("timeCCingOthers", 0) for q in parts.values() if q["teamId"] != t) / (dur / 60) for t in (100, 200)}
    done = collections.defaultdict(list)
    for e in ev:
        pid = e.get("participantId")
        if e.get("type") == "ITEM_PURCHASED" and pid in team:
            i = norm(e.get("itemId"))
            if legendary(i) or boots(i): done[pid].append((e["timestamp"] / 60000, i))
    for pid, q in parts.items():
        deaths = [e["timestamp"] / 60000 for e in kills if e["victimId"] == pid]
        rows.append({"game": g["gameId"], "team": q["teamId"], "champ": q["championId"], "cls": CLS.get(q["championId"], "?"),
                     "items": sorted(done[pid]), "nmin": nmin, "winp": winp[q["teamId"]], "deaths": deaths,
                     "catch": catch[q["teamId"]], "ccrate": ccrate[q["teamId"]]})
print("rows", len(rows), "games", len({r["game"] for r in rows}), file=sys.stderr)

ccs = sorted(r["ccrate"] for r in rows)
CC_LO, CC_HI = ccs[len(ccs) // 3], ccs[2 * len(ccs) // 3]
def bucket(r, how):
    if how == "catch": return "heavy" if r["catch"] >= 3 else "light" if r["catch"] <= 1 else None
    if how == "catch2": return "heavy" if r["catch"] >= 2 else "light" if r["catch"] == 0 else None
    return "heavy" if r["ccrate"] >= CC_HI else "light" if r["ccrate"] <= CC_LO else None

dec = []
for r in rows:
    seen = set(); slot = 0
    for t, i in r["items"]:
        if i in seen: continue
        seen.add(i)
        if boots(i): s = "B"
        else: slot += 1; s = "L%d" % min(slot, 5)
        m0 = int(t)
        if m0 < A.window or m0 + A.window >= r["nmin"]: continue
        after = sum(1 for d in r["deaths"] if t <= d < t + A.window)
        before = sum(1 for d in r["deaths"] if t - A.window <= d < t)
        dec.append({"r": r, "s": s, "t": t, "i": i, "after": after, "before": before, "wp": r["winp"][m0]})
print("decisions", len(dec), file=sys.stderr)

SETS = {"Mercury's Treads": {3111}, "Mercurial Scimitar / Silvermere Dawn": {3139, 6035}, "any of the four": {3111, 3139, 6035}}

def effects(items, how):
    """Per bucket: list of (game, treated - matched mean) for after and before."""
    pool = collections.defaultdict(list)
    for d in dec:
        b = bucket(d["r"], how)
        if b: pool[(d["s"], d["r"]["cls"], b)].append(d)
    out = {"heavy": [], "light": []}
    for (s, cls, b), ds in pool.items():
        treated = [d for d in ds if d["i"] in items]
        others = [d for d in ds if d["i"] not in items]
        for d in treated:
            m = [o for o in others if o["r"]["game"] != d["r"]["game"] and abs(o["t"] - d["t"]) <= 1 and abs(o["wp"] - d["wp"]) <= .06]
            if len(m) < 3: continue
            out[b].append((d["r"]["game"], d["after"] - st.mean(o["after"] for o in m), d["before"] - st.mean(o["before"] for o in m)))
    return out

def boot(vals, k, n=2000, seed=7):
    by = collections.defaultdict(list)
    for v in vals: by[v[0]].append(v[k])
    games = list(by)
    rnd = random.Random(seed); res = []
    for _ in range(n):
        s = [x for g in (rnd.choice(games) for _ in games) for x in by[g]]
        res.append(st.mean(s) if s else 0)
    res.sort()
    return st.mean(v[k] for v in vals), res[int(.025 * n)], res[int(.975 * n)]

def did(h, l, k, n=2000, seed=7):
    rnd = random.Random(seed)
    def side(vals):
        by = collections.defaultdict(list)
        for v in vals: by[v[0]].append(v[k])
        return by
    bh, bl = side(h), side(l); gh, gl = list(bh), list(bl); res = []
    for _ in range(n):
        sh = [x for g in (rnd.choice(gh) for _ in gh) for x in bh[g]]
        sl = [x for g in (rnd.choice(gl) for _ in gl) for x in bl[g]]
        res.append(st.mean(sh) - st.mean(sl))
    res.sort()
    return st.mean(v[k] for v in h) - st.mean(v[k] for v in l), res[int(.025 * n)], res[int(.975 * n)]

report = {"cc_rate_cuts_seconds_per_min": [CC_LO, CC_HI], "results": {}}
for how in ("catch", "catch2", "ccrate"):
    for name, items in SETS.items():
        e = effects(items, how)
        if len(e["heavy"]) < 10 or len(e["light"]) < 10:
            report["results"][f"{name} / {how}"] = {"n_heavy": len(e["heavy"]), "n_light": len(e["light"]), "note": "too few"}
            continue
        r = {"n_heavy": len(e["heavy"]), "n_light": len(e["light"]),
             "heavy_after": boot(e["heavy"], 1), "light_after": boot(e["light"], 1), "did_after": did(e["heavy"], e["light"], 1),
             "heavy_before": boot(e["heavy"], 2), "light_before": boot(e["light"], 2), "did_before": did(e["heavy"], e["light"], 2)}
        report["results"][f"{name} / {how}"] = r
        f = lambda t: f"{t[0]:+.3f} [{t[1]:+.3f}, {t[2]:+.3f}]"
        print(f"{name:40s} {how:7s} heavy n={r['n_heavy']:4d} {f(r['heavy_after'])}  light n={r['n_light']:4d} {f(r['light_after'])}  "
              f"DiD {f(r['did_after'])}  placebo DiD {f(r['did_before'])}")
json.dump(report, open(A.out, "w"), indent=1)
