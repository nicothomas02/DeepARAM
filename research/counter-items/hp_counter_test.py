"""Does Blade of the Ruined King do its job against a high-health enemy team? (Nico 2026-12-04: Zeri "BT usually, BotRK
when enemy max health justifies it"; Yunara applies on-hit better than Zeri. Engine: breakpoints hp, today a pointer.)

Mechanism test like cc_counter_test.py: for each boots / legendary purchase in the archive (all ten players), the buyer's
takedowns (kills + assists) over the next 5 minutes, as a share of the buyer's team's kills (the archived timelines
carry no per-minute damage). Effect = buyer of the
%-health item minus matched buyers of something else (same slot, same class, minute +-1, team win chance +-0.06, another
game, same enemy-health bucket). Enemy health at the purchase = the enemy team's health from champions, levels and held
items over a typical team's (web/src/data/breakpoints.json, as the engine's enemyStats). The rule holds when the item's
damage gain is clearly bigger against the high-health third than the low-health third (difference-in-differences,
game-clustered bootstrap). Placebo: the same for the 5 minutes BEFORE the purchase.

  python research/counter-items/hp_counter_test.py --archive <DeepARAM-PC>/archive --model <DeepARAM-PC>/live-window/model.json
"""
import argparse, collections, glob, gzip, json, math, os, random, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
ap = argparse.ArgumentParser()
ap.add_argument("--archive", required=True)
ap.add_argument("--model", required=True)
ap.add_argument("--items", default=os.path.join(REPO, "web/public/assets/dd/16.23.1/data/en_US/item.json"))
ap.add_argument("--out", default=os.path.join(HERE, "hp_counter_test.json"))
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
BP = json.load(open(os.path.join(REPO, "web/src/data/breakpoints.json")))
BPFIN = set(BP["finished"])
CKEY = {int(v["key"]): v["id"].lower() for v in json.load(open(os.path.join(REPO, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"].values()}
grow = lambda b, p, l: b + p * (l - 1) * (0.7025 + 0.0175 * (l - 1))
def hp_ratio(foes):
    """foes: [(championId, level, items)] -> enemy health over a typical team's at the same levels and item counts."""
    got = us = 0
    for cid, l, its in foes:
        c = BP["champions"].get(CKEY.get(cid, ""))
        if not c: continue
        own = sum((BP["items"].get(str(i)) or [0])[0] for i in its)
        k = min(6, sum(1 for i in its if i in BPFIN))
        got += grow(c[0], c[3], l) + own; us += grow(BP["avgChampion"][0], BP["avgChampion"][3], l) + BP["refItems"][k][0]
    return got / us if us else None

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
    inv = {k: [] for k in parts}; hpat = {}  # (team, minute) -> enemy health ratio at that minute
    for m, fr in enumerate(frames):
        for e in fr.get("events") or []:
            pid = e.get("participantId"); ty = e.get("type")
            if pid not in inv: continue
            if ty == "ITEM_PURCHASED": inv[pid].append(norm(e["itemId"]))
            elif ty in ("ITEM_DESTROYED", "ITEM_SOLD") and norm(e["itemId"]) in inv[pid]: inv[pid].remove(norm(e["itemId"]))
            elif ty == "ITEM_UNDO":
                if norm(e.get("beforeId")) in inv[pid]: inv[pid].remove(norm(e.get("beforeId")))
                if e.get("afterId"): inv[pid].append(norm(e["afterId"]))
        pf = fr["participantFrames"]
        for t in (100, 200):
            hpat[(t, m)] = hp_ratio([(parts[k]["championId"], (pf.get(str(k)) or {}).get("level", 1), list(inv[k])) for k in parts if team[k] != t])
    # takedowns by minute: kills + assists, cumulative
    dmg = {k: [0] * nmin for k in parts}
    tk = {k: [0] * nmin for k in (100, 200)}
    for e in kills:
        m = min(nmin - 1, int(e["timestamp"] / 60000) + 1)
        who = {e.get("killerId")} | set(e.get("assistingParticipantIds") or [])
        for k in who:
            if k in dmg:
                for j in range(m, nmin): dmg[k][j] += 1
        if team.get(e.get("killerId")):
            for j in range(m, nmin): tk[team[e["killerId"]]][j] += 1
    done = collections.defaultdict(list)
    for e in ev:
        pid = e.get("participantId")
        if e.get("type") == "ITEM_PURCHASED" and pid in team:
            i = norm(e.get("itemId"))
            if legendary(i) or boots(i): done[pid].append((e["timestamp"] / 60000, i))
    for pid, q in parts.items():
        mates = [k for k in parts if team[k] == q["teamId"]]
        tdmg = tk[q["teamId"]]
        rows.append({"game": g["gameId"], "team": q["teamId"], "champ": q["championId"], "cls": CLS.get(q["championId"], "?"),
                     "items": sorted(done[pid]), "nmin": nmin, "winp": winp[q["teamId"]], "dmg": dmg[pid], "tdmg": tdmg,
                     "hp": [hpat[(q["teamId"], m)] for m in range(nmin)]})
print("rows", len(rows), "games", len({r["game"] for r in rows}), file=sys.stderr)

hps = sorted(x for r in rows for x in r["hp"][5:] if x)
HP_LO, HP_HI = hps[len(hps) // 3], hps[2 * len(hps) // 3]
CUT = BP["cut"]["hp"]
def bucket(d, how):
    h = d["hp"]
    if h is None: return None
    if how == "thirds": return "heavy" if h >= HP_HI else "light" if h <= HP_LO else None
    return "heavy" if h >= CUT else "light" if h < 1.0 else None  # the engine's tanky cut vs a below-usual team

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
        share = lambda a, b: (r["dmg"][b] - r["dmg"][a]) / max(1, r["tdmg"][b] - r["tdmg"][a])
        after = share(m0, m0 + A.window); before = share(m0 - A.window, m0)
        dec.append({"r": r, "s": s, "t": t, "i": i, "after": after, "before": before, "wp": r["winp"][m0], "hp": r["hp"][m0]})
print("decisions", len(dec), file=sys.stderr)

SETS = {"Blade of the Ruined King": {3153}, "Liandry's Torment": {6653}, "Lord Dominik's Regards": {3036}, "Blackfire Torch": {2503}, "Black Cleaver": {3071}, "Terminus": {3302}, "placebo: Infinity Edge": {3031}}

def effects(items, how):
    """Per bucket: list of (game, treated - matched mean) for after and before."""
    pool = collections.defaultdict(list)
    for d in dec:
        b = bucket(d, how)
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

report = {"hp_ratio_thirds": [HP_LO, HP_HI], "cut": CUT, "results": {}}
for how in ("thirds", "cut"):
    for name, items in SETS.items():
        e = effects(items, how)
        if len(e["heavy"]) < 10 or len(e["light"]) < 10:
            report["results"][f"{name} / {how}"] = {"n_heavy": len(e["heavy"]), "n_light": len(e["light"]), "note": "too few"}
            continue
        r = {"n_heavy": len(e["heavy"]), "n_light": len(e["light"]),
             "heavy_after": boot(e["heavy"], 1), "light_after": boot(e["light"], 1), "did_after": did(e["heavy"], e["light"], 1),
             "heavy_before": boot(e["heavy"], 2), "light_before": boot(e["light"], 2), "did_before": did(e["heavy"], e["light"], 2)}
        report["results"][f"{name} / {how}"] = r
        f = lambda t: f"{t[0]*100:+.2f} [{t[1]*100:+.2f}, {t[2]*100:+.2f}]"
        print(f"{name:40s} {how:7s} heavy n={r['n_heavy']:4d} {f(r['heavy_after'])}  light n={r['n_light']:4d} {f(r['light_after'])}  "
              f"DiD {f(r['did_after'])}  placebo DiD {f(r['did_before'])}")
json.dump(report, open(A.out, "w"), indent=1)
