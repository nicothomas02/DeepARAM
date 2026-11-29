# Calibration: does the enemy team's healing drop more when the anti-heal buyer reaches more dying enemies?
import json, gzip, glob, os, collections, statistics, math, random
A = os.environ.get("AH_ARCHIVE", "archive")
R = {str(x["champion_id"]): x for x in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rankings.json")))["rows"]}
GW = {3165, 3033, 6609, 3075, 3011, 3916, 3123, 3076}
games = []
for g in sorted(glob.glob(A + "/games/*.json.gz")):
    d = json.load(gzip.open(g)); dur = d.get("gameDuration", 0); dur = dur / 1000 if dur > 10000 else dur
    if dur < 300: continue
    ps = []
    for p in d["participants"]:
        s = p["stats"]; items = set()
        for i in range(7):
            it = s.get(f"item{i}", 0)
            if it >= 100000: it %= 10000
            items.add(it)
        ps.append(dict(team=p["teamId"], cid=str(p["championId"]), heal=s.get("totalHeal", 0) / (dur / 60), gw=bool(items & GW)))
    games.append(ps)
avg = collections.defaultdict(list)
for ps in games:
    for p in ps: avg[p["cid"]].append(p["heal"])
avg = {k: statistics.mean(v) for k, v in avg.items()}
rows = []
for ps in games:
    for t in (100, 200):
        mine = [p for p in ps if p["team"] == t]; foe = [p for p in ps if p["team"] != t]
        if len(foe) != 5: continue
        exp = sum(avg[p["cid"]] for p in foe); act = sum(p["heal"] for p in foe)
        if exp <= 0: continue
        buyers = [p for p in mine if p["gw"]]
        rows.append(dict(ratio=act / exp, n=len(buyers), reach=[R[p["cid"]]["reach"] for p in buyers if p["cid"] in R],
                         score=[R[p["cid"]]["antiheal"] for p in buyers if p["cid"] in R], foe_exp=exp))
def m(v): return statistics.mean(v) if v else float("nan")
def se(v): return statistics.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")
print("team-games", len(rows))
for n in range(0, 4):
    v = [r["ratio"] for r in rows if r["n"] == n]; print(f"{n} buyers: enemy healing {m(v):.3f} of expected ±{se(v):.3f} (n={len(v)})")
one = [r for r in rows if r["n"] == 1 and r["score"]]
for lab, lo, hi in (("buyer score 0-39", 0, 40), ("buyer score 40-69", 40, 70), ("buyer score 70-100", 70, 101)):
    v = [r["ratio"] for r in one if lo <= r["score"][0] < hi]; print(f"one buyer, {lab}: {m(v):.3f} ±{se(v):.3f} (n={len(v)})")
# regression of ratio on reach among single-buyer games, controlling nothing else; bootstrap slope
xs = [r["reach"][0] for r in one]; ys = [r["ratio"] for r in one]
def slope(x, y):
    mx, my = m(x), m(y); return sum((a - mx) * (b - my) for a, b in zip(x, y)) / sum((a - mx) ** 2 for a in x)
b = slope(xs, ys); bs = []
for k in range(500):
    rnd = random.Random(k); idx = [rnd.randrange(len(xs)) for _ in xs]; bs.append(slope([xs[i] for i in idx], [ys[i] for i in idx]))
bs.sort(); print(f"slope of enemy healing ratio per +0.10 reach: {b*0.1:+.3f} (95% {bs[12]*0.1:+.3f} to {bs[487]*0.1:+.3f}), n={len(xs)}")
# Do high-heal enemy teams attract buyers? (selection check)
print("expected enemy heal/min, 0 buyers vs 1+:", round(m([r["foe_exp"] for r in rows if r["n"] == 0])), round(m([r["foe_exp"] for r in rows if r["n"] >= 1])))
