"""Augments that make their holder heal clearly more: web/src/data/heal-augments.json, for the engine's kitHealers rule
(Nico 2026-12-13: "Ahri game didn't recommend ... oblivion orb against still here").

Per player in the owner archive's games of 8+ minutes: log(1 + healing per minute) less the log of their champion's
median (heal-profile.json's measure, totalHeal, allies included). Per augment with 20+ holders: the mean of that over its
holders, its standard error, and a z test; Benjamini-Hochberg at q 0.05 over all augments, raising only. The lift is the
holders' healing over their champion's usual (exp of the mean). The engine counts an enemy as a healer when its
champion's median healing times the lifts of the augments it holds reaches heal-profile's cut.

    python3 research/antiheal/heal_augments.py <DeepARAM-PC archive dir>
"""
import collections, glob, gzip, json, math, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
MIN_HOLDERS, Q = 20, 0.05
names = json.load(open(os.path.join(ROOT, "web", "src", "data", "augment-names.json")))
rows = []
per = collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(sys.argv[1], "games", "*.json.gz"))):
    g = json.load(gzip.open(f))
    m = g["gameDuration"] / 60
    if m < 8:
        continue
    for p in g["participants"]:
        h = p["stats"].get("totalHeal", 0) / m
        augs = {p["stats"].get(f"playerAugment{i}") for i in range(1, 7)} - {0, None}
        rows.append((p["championId"], h, augs, int(g["gameId"]) % 2))
        per[p["championId"]].append(h)
base = {c: math.log1p(statistics.median(v)) for c, v in per.items() if len(v) >= 20}
by = collections.defaultdict(list)
for c, h, augs, half in rows:
    if c not in base:
        continue
    r = math.log1p(h) - base[c]
    for a in augs:
        by[a].append((r, half))
tests = []
for a, v in by.items():
    if len(v) < MIN_HOLDERS:
        continue
    xs = [r for r, _ in v]
    mu, se = statistics.mean(xs), statistics.stdev(xs) / math.sqrt(len(xs))
    halves = [statistics.mean([r for r, h in v if h == k]) if any(h == k for _, h in v) else 0 for k in (0, 1)]
    z = mu / se if se else 0
    p = 0.5 * math.erfc(z / math.sqrt(2))  # one-sided: raises healing
    tests.append((p, a, mu, se, len(v), halves))
tests.sort()
keep, n = [], len(tests)
for i, t in enumerate(tests, 1):
    if t[0] <= Q * i / n:
        keep = tests[:i]
out = {"note": "Augments whose holders heal clearly more than their champion's usual (owner archive, %d player-games of 8+ min; "
               "%d+ holders; one-sided z, Benjamini-Hochberg q %.2f over %d augments; both halves of the games (game id parity) raise). "
               "lift = holders' healing per minute over their champion's median. research/antiheal/heal_augments.py." % (len(rows), MIN_HOLDERS, Q, n),
       "augments": {}}
for p, a, mu, se, k, halves in keep:
    if min(halves) <= 0:
        continue
    out["augments"][str(a)] = {"name": names.get(str(a), str(a)), "lift": round(math.exp(mu), 2), "holders": k}
path = os.path.join(ROOT, "web", "src", "data", "heal-augments.json")
json.dump(out, open(path, "w"), indent=1)
print(path, len(out["augments"]), "of", n)
for a, v in sorted(out["augments"].items(), key=lambda x: -x[1]["lift"]):
    print(f"  {v['name']}: x{v['lift']} ({v['holders']} holders)")
st = [t for t in tests if t[1] == 3131]
print("Still Here:", [(round(math.exp(t[2]), 2), round(t[3], 3), t[4], [round(x, 2) for x in t[5]], t[0]) for t in st])
