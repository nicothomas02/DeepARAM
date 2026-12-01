"""Where should the "Vs magic damage" pointer light up? (rules audit 2026-11-29, row "Vs magic 65% bucket")

The engine lights Kaenic Rookern, Spirit Visage and Mercury's Treads when the enemy team's damage is about 65%+ magic
(build-engine.ts triggers(), enemyMagic). 65% was never tuned. This runs the 2026-11-23 mechanism test
(/mnt/project-files/research/counter-items/work2.py) across enemy-magic bands instead of one fixed cut:

  for each legendary/boots decision in Nico's archive (all ten players), the enemy team's magic share at that minute
  (engine formula: champion share from damage-types.json, each held AP-only/AD-only legendary counted like in
  enemyMagic), and the buyer's share of damage taken that was magic over the next 5 minutes.
  Effect = buyer of the counter item minus matched buyers of something else (same slot, same class, minute +-1,
  team win chance +-0.06, another game, same band). Placebo: the same for the physical share.

A cut is worth lighting where the counter clearly does its job (magic-share drop, 95% CI below zero) and the placebo
doesn't move. Reports per band and per cut (band and above).

Run on the machine with the archive (NicoPC):
  python research/counter-items/magic_cut_sweep.py --archive <DeepARAM-PC>/archive --model <DeepARAM-PC>/live-window/model.json
    [--items item.json]  (Data Dragon item.json; downloaded for the newest patch when left out)
    [--out magic_cut_sweep.json]
"""
import argparse, collections, glob, gzip, json, math, os, statistics as st, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
ap = argparse.ArgumentParser()
ap.add_argument("--archive", required=True)
ap.add_argument("--model", required=True)
ap.add_argument("--items")
ap.add_argument("--out", default=os.path.join(HERE, "magic_cut_sweep.json"))
ap.add_argument("--window", type=int, default=5)
A = ap.parse_args()

KINDS = json.load(open(os.path.join(HERE, "kinds.json"), encoding="utf-8"))
IDS = json.load(open(os.path.join(REPO, "web", "src", "data", "champion-ids.json"), encoding="utf-8"))
SHARE = {cid: KINDS["champions"].get(alias, 0.5) for alias, cid in IDS.items()}
M = json.load(open(A.model, encoding="utf-8"))
W = M["weights"]
CLS = {}
for k, v in M.get("champions", {}).items():  # keyed by champion id or alias
    cid = int(k) if str(k).isdigit() else IDS.get(k)
    if cid is not None: CLS[cid] = v.get("class", "?") if isinstance(v, dict) else "?"
feed = json.load(open(os.path.join(REPO, "data", "cn", "history", "by_patch.json"), encoding="utf-8"))["champions"]
FP = {p: {r["id"]: r["win_rate"] for r in rows} for p, rows in feed.items()}
pkey = lambda p: tuple(map(int, p.split(".")))
def patch_wr(v):
    t = tuple(map(int, v.split(".")[:2]))
    p = max((p for p in FP if pkey(p) <= t), key=pkey, default=None)
    return FP.get(p) or {}

if A.items:
    ITEMS = json.load(open(A.items, encoding="utf-8"))["data"]
else:
    ver = json.load(urllib.request.urlopen("https://ddragon.leagueoflegends.com/api/versions.json"))[0]
    ITEMS = json.load(urllib.request.urlopen(f"https://ddragon.leagueoflegends.com/cdn/{ver}/data/en_US/item.json"))["data"]
ITEMS = {int(k): v for k, v in ITEMS.items() if int(k) < 10000}
norm = lambda i: (int(i or 0) % 10000) if int(i or 0) >= 100000 else int(i or 0)
def boots(i):
    it = ITEMS.get(i); return bool(it) and 1001 in [int(x) for x in it.get("from") or []]
def legendary(i):
    it = ITEMS.get(i)
    return bool(it) and not boots(i) and it["gold"]["total"] >= 2200 and not it.get("into")
mr = lambda i: bool((ITEMS.get(i) or {}).get("stats", {}).get("FlatSpellBlockMod"))
kind = lambda i: set(KINDS["items"].get(str(i), []))
sig = lambda z: 1 / (1 + math.exp(-z))

# ---- one record per player-game
rows = []
for n, gp in enumerate(sorted(glob.glob(os.path.join(A.archive, "games", "*.json.gz")))):
    tp = os.path.join(A.archive, "timelines", os.path.basename(gp))
    if not os.path.exists(tp): continue
    g = json.load(gzip.open(gp, "rt", encoding="utf-8"))
    dur = g["gameDuration"]; dur = dur / 1000 if dur > 10000 else dur
    if dur < 300: continue
    frames = json.load(gzip.open(tp, "rt", encoding="utf-8"))["frames"]
    parts = {q["participantId"]: q for q in g["participants"]}
    team = {k: q["teamId"] for k, q in parts.items()}
    wr = patch_wr(g["gameVersion"])
    ev = [e for fr in frames for e in fr.get("events") or []]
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
    done = collections.defaultdict(list)
    for e in ev:
        pid = e.get("participantId")
        if e.get("type") == "ITEM_PURCHASED" and pid in team:
            i = norm(e.get("itemId"))
            if legendary(i) or boots(i): done[pid].append((e["timestamp"] / 60000, i))
    for pid, q in parts.items():
        ds = [((frames[m]["participantFrames"].get(str(pid)) or {}).get("damageStats") or {}) for m in range(nmin)]
        rows.append({"game": g["gameId"], "pid": pid, "team": q["teamId"], "champ": q["championId"],
                     "cls": CLS.get(q["championId"], "?"), "items": sorted(done[pid]), "nmin": nmin, "winp": winp[q["teamId"]],
                     "magic": [d.get("magicDamageTaken", 0) for d in ds], "phys": [d.get("physicalDamageTaken", 0) for d in ds],
                     "tot": [d.get("totalDamageTaken", 0) for d in ds]})
    if n % 200 == 0: print("games", n, "rows", len(rows), file=sys.stderr)
by_game = collections.defaultdict(list)
for r in rows: by_game[r["game"]].append(r)

def enemy_magic(r, t):
    """enemyMagic at minute t: each enemy's (2 * champion share + AP-only items) / (2 + AP-only + AD-only items)."""
    mixes = []
    for e in by_game[r["game"]]:
        if e["team"] == r["team"]: continue
        ap_ = sum(1 for tt, i in e["items"] if tt <= t and kind(i) == {"ap"})
        ad_ = sum(1 for tt, i in e["items"] if tt <= t and kind(i) == {"ad"})
        mixes.append((2 * SHARE.get(e["champ"], .5) + ap_) / (2 + ap_ + ad_))
    return st.mean(mixes) if mixes else None

BANDS = [0, .45, .55, .6, .65, .7, .75, 1.01]
band = lambda x: max(b for b in range(len(BANDS) - 1) if x >= BANDS[b])
dec = []
for r in rows:
    seen = set(); slot = 0
    for t, i in r["items"]:
        if i in seen: continue
        seen.add(i)
        if boots(i): s = "B"
        else: slot += 1; s = "L%d" % min(slot, 5)
        x = enemy_magic(r, t)
        if x is not None: dec.append((r, s, t, i, x))
print("decisions", len(dec), file=sys.stderr)

def outcome(r, t):
    m0 = int(t)
    if m0 < 2 or m0 + A.window >= r["nmin"]: return None
    tot = r["tot"][m0 + A.window] - r["tot"][m0]
    if tot <= 0: return None
    return ((r["magic"][m0 + A.window] - r["magic"][m0]) / tot, (r["phys"][m0 + A.window] - r["phys"][m0]) / tot)

pool = collections.defaultdict(list)
for d in dec:
    o = outcome(d[0], d[2])
    if o is not None: pool[(d[1], d[0]["cls"], band(d[4]))].append((d, o))

SETS = {
    "Kaenic Rookern": {2504}, "Spirit Visage": {3065}, "Mercury's Treads": {3111},
    "engine's three (Kaenic, Spirit Visage, Mercs)": {2504, 3065, 3111},
    "any magic resist legendary": {i for i in ITEMS if legendary(i) and mr(i)},
}
def effect(items, keep):
    diffs = []
    for (s, c, b), lst in pool.items():
        if not keep(b): continue
        for d, o in lst:
            if d[3] not in items: continue
            p0 = d[0]["winp"][int(d[2])]
            ctrl = [oo for dd, oo in lst if dd[3] not in items and abs(dd[2] - d[2]) <= 1 and abs(dd[0]["winp"][int(dd[2])] - p0) < .06 and dd[0]["game"] != d[0]["game"]]
            if len(ctrl) < 3: continue
            diffs.append((o[0] - st.mean(c[0] for c in ctrl), o[1] - st.mean(c[1] for c in ctrl), d[0]["game"]))
    if len(diffs) < 8: return {"n": len(diffs)}
    # cluster-robust SE by game (two decisions of one game aren't independent)
    def ci(k):
        by = collections.defaultdict(list)
        for x in diffs: by[x[2]].append(x[k])
        mean = st.mean(x[k] for x in diffs)
        g = [sum(v) - mean * len(v) for v in by.values()]
        se = math.sqrt(sum(x * x for x in g)) / len(diffs)
        return round(100 * mean, 2), round(100 * 1.96 * se, 2)
    return {"n": len(diffs), "games": len({x[2] for x in diffs}), "magic_share_pts": ci(0), "phys_share_pts_placebo": ci(1)}

out = {"about": __doc__.strip().split("\n\n")[0], "decisions": len(dec), "bands": [], "cuts": []}
for b in range(len(BANDS) - 1):
    lab = f"{BANDS[b]:.2f}-{min(BANDS[b + 1], 1):.2f}"
    out["bands"].append({"band": lab, "decisions": sum(len(v) for k, v in pool.items() if k[2] == b), **{n: effect(s, lambda x, b=b: x == b) for n, s in SETS.items()}})
for c in (.55, .6, .65, .7, .75):
    cb = BANDS.index(c)
    out["cuts"].append({"cut": c, "decisions": sum(len(v) for k, v in pool.items() if k[2] >= cb), **{n: effect(s, lambda x, cb=cb: x >= cb) for n, s in SETS.items()}})
json.dump(out, open(A.out, "w"), indent=1)
for part in ("bands", "cuts"):
    print(f"\n== {part} (magic share of damage taken, pts, buyer minus matched; 95% CI; placebo = physical share)")
    for row in out[part]:
        k = row.get("band") or f">= {row['cut']:.2f}"
        e = row["engine's three (Kaenic, Spirit Visage, Mercs)"]; a = row["any magic resist legendary"]
        f = lambda e: f"{e['magic_share_pts'][0]:+.1f} +- {e['magic_share_pts'][1]:.1f} (n {e['n']}, placebo {e['phys_share_pts_placebo'][0]:+.1f})" if "magic_share_pts" in e else f"n {e['n']}"
        print(f"{k:>10}  decisions {row['decisions']:>6}  engine three: {f(e)}  any MR: {f(a)}")
print("\nwrote", A.out)
