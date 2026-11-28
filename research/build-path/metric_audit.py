"""Audit of the build benchmark's outcome test (Nico 2026-11-28: "are the points test we're using to test builds
accurate, or can it be improved?").

Old test ("follow"): players holding 2+ of the path's late items vs everyone else, win minus the champion's AramHex
win rate. Problem it can't see: holding 2+ late items needs a long game and gold, and both go with winning, so a
path of commonly finished items looks better or worse for reasons that aren't the items.

New tests, same paths, same held-out archive:
  strat     only players with 5+ finished legendaries; within each stratum (champion x legendary count, 5 or 6+) the
            win of players whose items 4..n agree with the path's late items at least half the time minus those
            who agree less; strata weighted by size. Removes game length and champion.
  core      strat, but only players who opened with 2+ of the path's three core items (same start, so the
            comparison is the later choices).
  recent    strat on patches 16.19+ only (closest to the 16.23 inputs).
  state     strat, with each stratum also split by the game state when the 4th legendary was bought: the team's
            mean level minus the enemy team's at that minute (behind < -0.5, even, ahead > +0.5). Nico 2026-11-20:
            levels matter more than gold in Mayhem. Controls for items bought because the game was already won.
Each is reported vs today's real_full path, champion bootstrap (300).
    python3 research/build-path/metric_audit.py
"""
import json, math, os, random, runpy, io, contextlib, gzip, collections
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    h = runpy.run_path(os.path.join(HERE, "hybrid.py"))
    s = runpy.run_path(os.path.join(HERE, "sim_fill.py"))
champs, B, FIN = h["champs"], h["B"], h["FIN"]
b = h["g"]
paths = dict(b["paths"]); paths["cwr(0.05)"] = h["paths"]["cwr(0.05)"]; paths["sim_dmg"] = s["dmg"]
cov = {c: sum(gm for _, gm, _ in C["full"]) / C["g"] for c, C in champs.items() if C["cores"]}
order = sorted(cov, key=cov.get); thin = set(order[: len(order) // 3])

rows = []
for line in gzip.open(h["g"]["ARCH"], "rt"):
    gm = json.loads(line); patch = gm["patch"]
    lvl = {p["pid"]: {f[0]: f[1] for f in p["frames"]} for p in gm["players"]}
    def team_lvl(team, m):
        v = [lvl[q["pid"]].get(m) for q in gm["players"] if q["team"] == team]
        v = [x for x in v if x is not None]; return sum(v) / len(v) if v else None
    for p in gm["players"]:
        if p["champ"] not in champs: continue
        seq, t4 = [], None
        for e in p["items"]:
            i = B(e[2])
            if e[1] == "purchased" and i in FIN and i not in seq:
                seq.append(i)
                if len(seq) == 4: t4 = e[0]
        lead = None
        if t4 is not None:
            m = int(t4 // 60); a = team_lvl(p["team"], m); o = team_lvl(300 - p["team"], m)
            if a is not None and o is not None: lead = a - o
        state = None if lead is None else (0 if lead < -0.5 else 2 if lead > 0.5 else 1)
        rows.append(dict(c=p["champ"], seq=seq, win=p["win"], patch=patch, state=state))
recent = lambda r: tuple(map(int, r["patch"].split("."))) >= (16, 19)

def old(m, rs):
    hi, lo = [], []
    for r in rs:
        if len(r["seq"]) < 4: continue
        x = r["win"] - champs[r["c"]]["p0"]
        (hi if len(set(paths[m].get(r["c"], [])[3:]) & set(r["seq"])) >= 2 else lo).append(x)
    return (sum(hi) / len(hi) - sum(lo) / len(lo)) if hi and lo else 0.0

def strat(m, rs, core=False, state=False):
    cells = collections.defaultdict(lambda: [[], []])
    for r in rs:
        seq = r["seq"]
        if len(seq) < 5 or r["c"] not in paths[m]: continue
        P = paths[m][r["c"]]
        if core and len(set(P[:3]) & set(seq[:3])) < 2: continue
        late = seq[3:]; agree = len(set(P[3:]) & set(late)) / len(late)
        if state and r["state"] is None: continue
        cells[(r["c"], min(len(seq), 6), r["state"] if state else 0)][agree >= 0.5].append(r["win"])
    num = den = 0
    for (a, f) in cells.values():
        if a and f:
            w = len(a) * len(f) / (len(a) + len(f))
            num += w * (sum(f) / len(f) - sum(a) / len(a)); den += w
    return num / den if den else 0.0

def vs(fn, m, rs, reps=300):
    byc = collections.defaultdict(list)
    for r in rs: byc[r["c"]].append(r)
    cs = list(byc); random.seed(5); ds = []
    for _ in range(reps):
        smp = [r for c in (random.choice(cs) for _ in cs) for r in byc[c]]
        ds.append(fn(m, smp) - fn("real_full", smp))
    mu = sum(ds) / len(ds); return round(100 * mu, 1), round(100 * math.sqrt(sum((d - mu) ** 2 for d in ds) / len(ds)), 1)

# how biased is the old test: legendaries finished by "followers" vs the rest
for m in ("real_full", "chain", "popular"):
    f = [len(r["seq"]) for r in rows if len(r["seq"]) >= 4 and len(set(paths[m].get(r["c"], [])[3:]) & set(r["seq"])) >= 2]
    o = [len(r["seq"]) for r in rows if len(r["seq"]) >= 4 and not len(set(paths[m].get(r["c"], [])[3:]) & set(r["seq"])) >= 2]
    print("legendaries finished", m, "followers", round(sum(f) / len(f), 2), "others", round(sum(o) / len(o), 2))
wr_by_n = collections.defaultdict(list)
for r in rows:
    if len(r["seq"]) >= 3: wr_by_n[min(len(r["seq"]), 6)].append(r["win"] - champs[r["c"]]["p0"])
st = collections.defaultdict(list)
for r in rows:
    if r["state"] is not None: st[r["state"]].append(r["win"])
print("win by level state at 4th legendary (behind/even/ahead)", {k: (len(v), round(sum(v) / len(v), 3)) for k, v in sorted(st.items())})
print("win vs champion by legendaries finished", {n: round(100 * sum(v) / len(v), 1) for n, v in sorted(wr_by_n.items())})

out = {}
M = ["popular", "chain", "cwr(0.05)", "shrunk", "best_wr", "sim_dmg"]
tests = {
    "old": lambda m, rs: old(m, rs),
    "strat": lambda m, rs: strat(m, rs),
    "core": lambda m, rs: strat(m, rs, True),
    "state": lambda m, rs: strat(m, rs, state=True),
}
for name, fn in tests.items():
    for lab, rs in (("all", rows), ("thin third", [r for r in rows if r["c"] in thin]), ("16.19+", [r for r in rows if recent(r)])):
        out[f"{name} / {lab}"] = {m: vs(fn, m, rs) for m in M}
        print(name, lab, out[f"{name} / {lab}"])
json.dump(out, open(os.path.join(HERE, "metric_audit.json"), "w"), indent=1)
