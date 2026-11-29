"""Zhonya's Hourglass in real games (DeepARAM-PC archive, all 10 players): within each champion,
end-of-game Zhonya's holders vs non-holders with the same number of finished items.
Per minute: deaths, damage taken, damage self-mitigated, damage to champions; and mitigated / taken.
Correlation only (Zhonya's may be bought when behind or against assassins)."""
import gzip, json, os, sys, collections, math
ARCH = sys.argv[1] if len(sys.argv) > 1 else "/home/user/deeparam-pc/archive"
ITEMS = json.load(open(os.path.join(os.path.dirname(__file__), "../../../simulator/data/items.json")))["items"]
LEGEND = {v["id"] for v in ITEMS.values() if v.get("slot") == "legendary"}
Z = 3157
rows = collections.defaultdict(list)
for f in os.listdir(os.path.join(ARCH, "games")):
    d = json.load(gzip.open(os.path.join(ARCH, "games", f)))
    mins = d["gameDuration"] / 60
    if mins < 8: continue
    for p in d["participants"]:
        s = p["stats"]
        its = [s[f"item{i}"] for i in range(6)]
        n = sum(1 for i in its if i in LEGEND)
        if n < 2: continue
        rows[p["championId"]].append((Z in its, n, s["deaths"] / mins, s["totalDamageTaken"] / mins,
                                      s["damageSelfMitigated"] / mins, s["totalDamageDealtToChampions"] / mins,
                                      s["damageSelfMitigated"] / max(1, s["totalDamageTaken"])))
names = ["deaths/min", "taken/min", "mitigated/min", "dmg to champs/min", "mitigated/taken"]
agg = [[0.0, 0.0] for _ in names]; nch = 0; per = []
for c, rs in rows.items():
    byn = collections.defaultdict(lambda: [[], []])
    for r in rs: byn[r[1]][0 if r[0] else 1].append(r)
    deltas = [0.0] * len(names); base = [0.0] * len(names); w = 0
    for n, (h, o) in byn.items():
        if len(h) < 3 or len(o) < 3: continue
        k = min(len(h), len(o))
        for j in range(len(names)):
            mh = sum(r[2 + j] for r in h) / len(h); mo = sum(r[2 + j] for r in o) / len(o)
            deltas[j] += k * (mh - mo); base[j] += k * mo
        w += k
    if w < 15: continue
    nch += 1
    per.append((c, w, [deltas[j] / w for j in range(len(names))], [base[j] / w for j in range(len(names))]))
    for j in range(len(names)): agg[j][0] += deltas[j]; agg[j][1] += base[j]
tot = sum(p[1] for p in per)
print(f"{nch} champions, {tot} matched pairs (same finished-item count)")
for j, nm in enumerate(names):
    print(f"{nm:20s} holders {100 * agg[j][0] / agg[j][1]:+.1f}% vs non-holders (base {agg[j][1] / tot:.2f})")
per.sort(key=lambda p: -p[1])
for c, w, d, b in per[:12]:
    print(c, w, " ".join(f"{nm.split('/')[0]} {100 * d[j] / b[j]:+.0f}%" for j, nm in enumerate(names)))
