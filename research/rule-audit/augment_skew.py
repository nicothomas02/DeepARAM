"""Do augments inflate the card's starting items, first items, core items or boots timing? (Nico 2026-11-29: "are
site rules consistent? For example, starting items aren't overweighing particular items due to augments pushing it?")

Step 1 (archive, all ten players of the owner's lobbies, pooled over champions, within champion): for every augment
and every outcome (start set holds item X, first legendary is X, X among the first three legendaries, boots bought
after N legendaries), how much more often its holders show it than the same champions' players without it.
Only augments taken before the decision count as holders for that decision (a start is bought after the first
augment, the first legendary after the augments picked before it). Drivers: rise > 0 with z >= 3.

Step 2 (AramHex 16.23, the site's feed): the games those drivers add to each champion's choice, from how often the
champion takes each driver: extra(c, X) = sum_a games(c, a) * before(a) * rise(a, X); share = extra / games(c, X).
The win rate those games carry is the champion's win rate with that augment (AramHex), so the choice's win rate
without them is (wins - sum extra_a * wr(c, a)) / (games - extra).

    python3 research/rule-audit/augment_skew.py
Standard library only. Writes research/rule-audit/augment_skew.json.
"""
import collections, gzip, json, math, os

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
ARCH = "/mnt/project-files/private/owner-games/timelines-compact.jsonl.gz"
dd = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"]
B = lambda i: i % 10000
FIN = {B(int(k)) for k, v in dd.items() if v.get("gold", {}).get("total", 0) >= 2000 and not v.get("into") and "Boots" not in v["tags"]}
BOOTS2 = {B(int(k)) for k, v in dd.items() if "Boots" in v["tags"] and v.get("gold", {}).get("total", 0) > 300 and not v.get("into")}
SKIP = {B(int(k)) for k, v in dd.items() if {"Consumable", "Trinket"} & set(v.get("tags", []))} | {2003, 2031, 2055, 2138, 2139, 2140, 3340, 3363, 3364}
NAME = {B(int(k)): v["name"] for k, v in dd.items()}
AN = json.load(open(os.path.join(ROOT, "web/src/data/augment-names.json"))); AN = AN.get("names", AN)
START_S = 60

players = []
for line in gzip.open(ARCH, "rt"):
    g = json.loads(line)
    for p in g["players"]:
        buys, start = [], set()
        for t, kind, i in p["items"]:
            i = B(i)
            if kind == "purchased":
                buys.append((t, i))
                if t < START_S and i not in SKIP: start.add(i)
            elif kind == "undo":
                for k in range(len(buys) - 1, -1, -1):
                    if buys[k][1] == i: buys.pop(k); break
                if i in start and not any(b == i and t2 < START_S for t2, b in buys): start.discard(i)
        legs, seen = [], set()
        for t, i in buys:
            if i in FIN and i not in seen: seen.add(i); legs.append((t, i))
        bt = next((t for t, i in buys if i in BOOTS2), None)
        slot = None if bt is None else min(3, sum(1 for t, _ in legs if t < bt))
        augs = [(a["augment"], a["t_est"] if a.get("t_est") is not None else (0.0 if a.get("slot") == 1 else 1e8)) for a in p["augments"] if a.get("augment")]
        players.append({"c": p["champ"], "win": p["win"], "augs": augs, "start": start, "legs": legs, "slot": slot})

def outcomes(p):
    """(decision, outcome, decision time) for one player."""
    out = [("start", ("start", i), 0.0) for i in p["start"]]
    if p["legs"]:
        t1 = p["legs"][0][0]
        out.append(("first", ("first", p["legs"][0][1]), t1))
        t3 = p["legs"][min(2, len(p["legs"]) - 1)][0]
        out += [("core", ("core", i), t3) for _, i in p["legs"][:3]]
        out += [("hold", ("hold", i), 1e9) for _, i in p["legs"]]
    if p["slot"] is not None:
        out.append(("boots", ("bootsslot", p["slot"]), 1e9))
    return out

# Champion base rates of each outcome among players without the augment (EB-smoothed toward all players).
DEC = {"start": lambda p: True, "first": lambda p: bool(p["legs"]), "core": lambda p: bool(p["legs"]), "hold": lambda p: bool(p["legs"]), "boots": lambda p: p["slot"] is not None}
by_c = collections.defaultdict(list)
for p in players: by_c[p["c"]].append(p)
pos = {d: collections.Counter() for d in DEC}  # (c, outcome) -> count
den = {d: collections.Counter() for d in DEC}
allpos = {d: collections.Counter() for d in DEC}; allden = collections.Counter()
for p in players:
    oc = outcomes(p)
    for d in DEC:
        if DEC[d](p): den[d][p["c"]] += 1; allden[d] += 1
    for d, o, _ in oc: pos[d][(p["c"], o)] += 1; allpos[d][o] += 1
PRIOR = 5
def base(d, c, o, minus=0):
    n = den[d][c] - (1 if minus else 0); k = pos[d][(c, o)] - (minus if minus else 0)
    pa = allpos[d][o] / max(1, allden[d])
    return (k + PRIOR * pa) / (n + PRIOR)

rises = {}  # (aug, decision, outcome) -> dict
hold = collections.defaultdict(list)  # (aug, decision) -> players holding it before the decision
for p in players:
    if not p["legs"] and p["slot"] is None and not p["start"]: continue
    times = {"start": 1.0, "first": p["legs"][0][0] if p["legs"] else -1, "core": p["legs"][min(2, len(p["legs"]) - 1)][0] if p["legs"] else -1, "hold": 1e9, "boots": 1e9}
    for a, ta in p["augs"]:
        for d in DEC:
            if DEC[d](p) and ta <= times[d]: hold[(a, d)].append(p)
held_all = collections.Counter(a for p in players for a, _ in p["augs"])
for (a, d), ps in hold.items():
    if len(ps) < 15: continue
    seen = collections.Counter()
    for p in ps:
        for dd_, o, _ in outcomes(p):
            if dd_ == d: seen[o] += 1
    cand = set(seen)
    for o in cand:
        obs = seen[o]
        # expected: each holder's champion rate without holders of this augment (approximately: champion rate)
        ex = [base(d, p["c"], o) for p in ps]
        e = sum(ex); var = sum(x * (1 - x) for x in ex)
        z = (obs - e) / math.sqrt(var) if var > 0 else 0
        if z >= 3 and obs - e >= 3:
            rises[(a, d, o)] = {"n": len(ps), "obs": obs, "exp": round(e, 1), "rise": (obs - e) / len(ps), "z": round(z, 1),
                                "before": len(ps) / max(1, held_all[a])}

# Step 2: project on AramHex 16.23.
P = os.path.join(ROOT, "data/aramhex/patches/16.23")
A = json.load(open(f"{P}/augments.json")); I = json.load(open(f"{P}/items.json")); C = json.load(open(f"{P}/cores.json"))
def card_rows(cid):
    return json.load(open(os.path.join(ROOT, f"data/cn/builds/{cid}.json")))
cards = json.load(open(os.environ.get("CARDS", "/tmp/claude-0/cards-main.json")))
report = {"drivers": [], "champions": {}}
for (a, d, o), r in sorted(rises.items(), key=lambda x: -x[1]["rise"]):
    report["drivers"].append({"augment": AN.get(str(a), a), "id": a, "decision": d, "outcome": NAME.get(o[1], o[1]) if o[0] != "bootsslot" else f"boots after {o[1]} legendaries", **{k: round(v, 3) if isinstance(v, float) else v for k, v in r.items()}})
summary = collections.Counter(); flagged = []
MUST = json.load(open(os.path.join(ROOT, "web/src/data/core-strictness.json")))["champions"]
def projected(d, cid, o, ca, G, row_wr):
    """Share of champion cid's players with outcome o that its driver augments account for (AramHex pick rates of each
    augment x the archive rise per holder who took it before the decision x how often it is taken that early), over
    the champion's own archive rate of o (smoothed); and the win rate those players carry, in points."""
    # Relative model: a driver multiplies the champion's own rate of o by its pooled rise (obs / exp, shrunk by 5
    # expected players), so a champion that rarely buys o isn't credited with the pooled absolute rise.
    parts, tot = [], 0.0
    for (a, dd_, oo), r in rises.items():
        if dd_ != d or oo != o or str(a) not in ca: continue
        ga, wa = ca[str(a)][0], ca[str(a)][1]
        rr = (r["obs"] + 5) / (r["exp"] + 5)
        x = ga / G * r["before"] * (rr - 1)
        if x > 0: parts.append((x, wa / ga if ga else 0.5, a)); tot += x
    parts = [(x / (1 + tot), w, a) for x, w, a in parts]
    if not parts: return {"share": 0.0, "wr_pts": 0.0, "by": None}
    s = sum(x for x, _, _ in parts)
    dwr = sum(x * (w - row_wr) for x, w, _ in parts)
    top = max(parts)
    return {"share": round(s, 3), "wr_pts": round(100 * dwr, 2), "by": AN.get(str(top[2]), top[2])}
for cid, card in cards.items():
    if cid not in A or cid not in I: continue
    G = I[cid]["all"][0]; ca = A[cid]; wr_c = I[cid]["all"][1] / G
    out = {}
    st = [B(i) for i in card["site"]["start"] if B(i) not in SKIP]
    if st:
        best = None
        for i in st:
            pr = projected("start", cid, ("start", i), ca, G, wr_c)
            if pr and (best is None or pr["share"] > best["share"]): best = {**pr, "item": NAME.get(i, i)}
        out["start"] = best
    path = [B(i) for i in card["site"]["path"] if B(i) in FIN]
    if path:
        out["first"] = {**projected("first", cid, ("first", path[0]), ca, G, wr_c), "item": NAME.get(path[0], path[0])}
        out["core"] = [{**projected("core", cid, ("core", i), ca, G, wr_c), "item": NAME.get(i, i)} for i in path[:3]]
    if card["site"]["bootsAt"] is not None:
        out["boots"] = {**projected("boots", cid, ("bootsslot", min(3, card["site"]["bootsAt"])), ca, G, wr_c), "slot": card["site"]["bootsAt"]}
    cs = MUST.get(card["alias"])
    if cs:
        out["must"] = []
        for i in cs["must"]:
            pr = projected("hold", cid, ("hold", B(i)), ca, G, wr_c)
            h = cs["hold"].get(str(i), 0)
            out["must"].append({**pr, "item": NAME.get(B(i), i), "hold": h, "hold_without": round(h * (1 - pr["share"]) / (1 - h * pr["share"]), 3)})
    out["situational"] = []
    for sit, i in card["site"]["situational"]:
        if i is None: continue
        pr = projected("hold", cid, ("hold", B(i)), ca, G, wr_c)
        out["situational"].append({**pr, "item": NAME.get(B(i), i), "situation": sit})
    report["champions"][card["alias"]] = out
    for k in ("start", "first", "boots"):
        if out.get(k):
            s = out[k]["share"]; summary[(k, "n")] += 1
            for cut in (0.1, 0.2, 0.3, 0.5):
                if s >= cut: summary[(k, cut)] += 1
            if s >= 0.2: flagged.append((card["alias"], k, out[k]))
    for r in out.get("core", []):
        summary[("core", "n")] += 1
        for cut in (0.1, 0.2, 0.3, 0.5):
            if r["share"] >= cut: summary[("core", cut)] += 1
        if r["share"] >= 0.3: flagged.append((card["alias"], "core", r))
# Per champion, every item: augment-driven share and the win-rate points it carries, per decision (for apply_augment_free.py).
table = {}
items_all = sorted(FIN | {i for (_, d, o) in rises for i in [o[1]] if d == "start"})
for cid in cards:
    if cid not in A or cid not in I: continue
    G = I[cid]["all"][0]; ca = A[cid]; wr_c = I[cid]["all"][1] / G
    t = {}
    for d in ("hold", "first", "start"):
        keys = {o[1] for (_, dd_, o) in rises if dd_ == d}
        for i in keys:
            pr = projected(d, cid, (d, i), ca, G, wr_c)
            if pr["share"] > 0: t.setdefault(d, {})[str(i)] = [pr["share"], pr["wr_pts"]]
    table[cid] = t
json.dump(table, open(os.path.join(HERE, "augment_free_table.json"), "w"), separators=(",", ":"))
report["summary"] = {f"{k}>={c}" if c != "n" else f"{k} rows": v for (k, c), v in summary.items()}
json.dump(report, open(os.path.join(HERE, "augment_skew.json"), "w"), indent=1)
print("drivers:", len(report["drivers"]))
for d in ("start", "first", "core", "boots"):
    ds = [x for x in report["drivers"] if x["decision"] == d]
    print(d, len(ds), [(x["augment"], x["outcome"], round(x["rise"], 2), x["z"]) for x in ds[:12]])
print(json.dumps(report["summary"], indent=0))
for f in sorted(flagged, key=lambda x: -x[2]["share"])[:40]: print(f)
