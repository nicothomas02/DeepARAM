"""How often real players leave the build after their 3rd legendary, and how those games go (Nico 2026-11-28:
"any other aspects of core items we can look at?").
For each archive player with 5+ legendaries: their first three legendaries O; the public six-item build (101 full
builds) that shares the most of O, ties to the most played. 'stay' = at least half of items 4+ are in that build,
'leave' = fewer. Outcome = win rate leave minus stay inside champion x item count x state strata (state = team level
lead at the 4th legendary, the fair test from metric_audit.py), champion bootstrap SE.
    python3 research/build-path/deviation.py
"""
import json, math, os, random, runpy, io, contextlib, gzip, collections
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    b = runpy.run_path(os.path.join(HERE, "benchmark.py"))
champs, B, FIN, dd = b["champs"], b["B"], b["FIN"], b["dd"]
tags = {int(k) % 10000: v["tags"] for k, v in dd.items()}
DEF = lambda i: bool({"Armor", "SpellBlock"} & set(tags.get(i, []))) and not {"Damage", "SpellDamage", "CriticalStrike", "AttackSpeed"} & set(tags.get(i, []))
rows = []
for line in gzip.open(b["ARCH"], "rt"):
    gm = json.loads(line)
    lvl = {p["pid"]: {f[0]: f[1] for f in p["frames"]} for p in gm["players"]}
    def tl(team, m):
        v = [lvl[q["pid"]].get(m) for q in gm["players"] if q["team"] == team]; v = [x for x in v if x is not None]
        return sum(v) / len(v) if v else None
    for p in gm["players"]:
        C = champs.get(p["champ"])
        if not C or not C["full"]: continue
        seq, ts = [], []
        for e in p["items"]:
            i = B(e[2])
            if e[1] == "purchased" and i in FIN and i not in seq: seq.append(i); ts.append(e[0])
        if len(seq) < 5: continue
        O = set(seq[:3])
        best = max(C["full"], key=lambda f: (len(f[0] & O), f[1]))
        if len(best[0] & O) < 2: continue
        later = seq[3:]; inb = sum(i in best[0] for i in later)
        a, o = tl(p["team"], int(ts[3] // 60)), tl(300 - p["team"], int(ts[3] // 60))
        if a is None or o is None: continue
        d = a - o; s = 0 if d < -0.5 else 2 if d > 0.5 else 1
        rows.append(dict(c=p["champ"], n=min(len(seq), 6), s=s, win=p["win"], leave=inb < len(later) / 2,
                         dfn=sum(DEF(i) for i in later if i not in best[0]), off=[i for i in later if i not in best[0]]))
def eff(rs):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs: cells[(r["c"], r["n"], r["s"])][r["leave"]].append(r["win"])
    num = den = 0
    for st, lv in cells.values():
        if st and lv: w = len(st) * len(lv) / (len(st) + len(lv)); num += w * (sum(lv) / len(lv) - sum(st) / len(st)); den += w
    return num / den if den else 0.0
def boot(rs, reps=400):
    byc = collections.defaultdict(list)
    for r in rs: byc[r["c"]].append(r)
    cs = list(byc); random.seed(5); ds = []
    for _ in range(reps): ds.append(eff([r for c in (random.choice(cs) for _ in cs) for r in byc[c]]))
    mu = sum(ds) / len(ds); return round(100 * eff(rs), 1), round(100 * math.sqrt(sum((x - mu) ** 2 for x in ds) / len(ds)), 1)
out = {"players": len(rows), "leave share": round(sum(r["leave"] for r in rows) / len(rows), 3),
       "leave share by state (behind/even/ahead)": [round(sum(r["leave"] for r in rows if r["s"] == s) / max(1, sum(r["s"] == s for r in rows)), 3) for s in range(3)],
       "defensive share of off-build items": round(sum(r["dfn"] for r in rows) / max(1, sum(len(r["off"]) for r in rows)), 3),
       "leave minus stay, fair (pp, SE)": boot(rows)}
for s, nm in enumerate(["behind", "even", "ahead"]): out[f"leave minus stay when {nm}"] = boot([r for r in rows if r["s"] == s])
print(json.dumps(out, indent=1))
json.dump(out, open(os.path.join(HERE, "deviation.json"), "w"), indent=1)
