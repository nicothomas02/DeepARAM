"""Should the core size change per champion (Nico 2026-11-28: "some champs are more item-reliant than others")?
1. How many must-have items each champion has today (web/src/data/core-strictness.json: held at game end by 50%+).
2. How consistent players' first legendaries are: share of AramHex 16.23 core games on the top ordered core.
3. Does skipping a must-have cost more on champions with more of them? Archive players with 4+ legendaries: missing
   one or more must-haves vs holding all, fair test (champion x item count x level lead at the 4th legendary).
    python3 research/build-path/core_size.py
"""
import json, gzip, collections, math, random, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
cs = json.load(open(f"{ROOT}/web/src/data/core-strictness.json"))["champions"]
ch = json.load(open(f"{ROOT}/web/public/assets/dd/16.23.1/data/en_US/champion.json"))["data"]
key = {k.lower(): int(v["key"]) for k, v in ch.items()}
dd = json.load(open(f"{ROOT}/web/public/assets/dd/16.23.1/data/en_US/item.json"))["data"]
FIN = {int(k) % 10000 for k, v in dd.items() if v.get("gold", {}).get("total", 0) >= 2000 and not v.get("into") and "Boots" not in v["tags"]}
must = {key[c.lower()]: {i % 10000 for i in v["must"]} for c, v in cs.items() if c.lower() in key}
cores = json.load(open(f"{ROOT}/data/aramhex/patches/16.23/cores.json"))
top = {int(c): max(r[1] for r in rows) / sum(r[1] for r in rows) for c, rows in cores.items() if rows}
out = {"must-haves per champion (count: champions)": dict(sorted(collections.Counter(len(v) for v in must.values()).items()))}
grp = lambda c: min(len(must.get(c, ())), 3)
for g in range(4):
    t = [top[c] for c in must if grp(c) == g and c in top]
    out[f"top core share, {g}{'+' if g == 3 else ''} must-haves"] = round(sum(t) / len(t), 3) if t else None
rows = []
for line in gzip.open("/mnt/project-files/private/owner-games/timelines-compact.jsonl.gz", "rt"):
    gm = json.loads(line)
    lvl = {p["pid"]: {f[0]: f[1] for f in p["frames"]} for p in gm["players"]}
    def tl(team, m):
        v = [lvl[q["pid"]].get(m) for q in gm["players"] if q["team"] == team]; v = [x for x in v if x is not None]
        return sum(v) / len(v) if v else None
    for p in gm["players"]:
        c = p["champ"]
        if not must.get(c): continue
        seq, ts = [], []
        for e in p["items"]:
            i = e[2] % 10000
            if e[1] == "purchased" and i in FIN and i not in seq: seq.append(i); ts.append(e[0])
        if len(seq) < 4: continue
        a, o = tl(p["team"], int(ts[3] // 60)), tl(300 - p["team"], int(ts[3] // 60))
        if a is None or o is None: continue
        d = a - o
        rows.append(dict(c=c, g=grp(c), n=min(len(seq), 6), s=0 if d < -0.5 else 2 if d > 0.5 else 1, win=p["win"], miss=not must[c] <= set(seq)))
def eff(rs):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs: cells[(r["c"], r["n"], r["s"])][r["miss"]].append(r["win"])
    num = den = 0
    for h, m in cells.values():
        if h and m: w = len(h) * len(m) / (len(h) + len(m)); num += w * (sum(m) / len(m) - sum(h) / len(h)); den += w
    return num / den if den else 0.0
def boot(rs, reps=400):
    byc = collections.defaultdict(list)
    for r in rs: byc[r["c"]].append(r)
    cs_ = list(byc); random.seed(3); ds = [eff([r for c in (random.choice(cs_) for _ in cs_) for r in byc[c]]) for _ in range(reps)]
    mu = sum(ds) / len(ds); return round(100 * eff(rs), 1), round(100 * math.sqrt(sum((x - mu) ** 2 for x in ds) / len(ds)), 1), len(rs), round(sum(r["miss"] for r in rs) / max(1, len(rs)), 2)
for g in (1, 2, 3): out[f"missing a must-have minus holding all, {g}{'+' if g == 3 else ''} must-haves (pp, SE, players, miss share)"] = boot([r for r in rows if r["g"] == g])
out["all"] = boot(rows)
print(json.dumps(out, indent=1)); json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "core_size.json"), "w"), indent=1)
