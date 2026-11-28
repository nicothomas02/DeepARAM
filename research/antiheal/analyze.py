import os
import json, bisect, statistics, math, collections
SIM = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..") + "/simulator"
champs = {c["id"]: c for c in json.load(open(SIM + "/data/champions.json"))["champions"]}
runs = json.load(open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/runs.json"))
import sys
INCLUDE_ITEMS = "--items" in sys.argv
W = 3.0; FIGHT = 15.0

def union_len(starts, lo, hi):
    tot = 0; cur_s = cur_e = None
    for s in sorted(starts):
        a, b = max(s, lo), min(s + W, hi)
        if b <= a: continue
        if cur_e is None or a > cur_e:
            if cur_e is not None: tot += cur_e - cur_s
            cur_s, cur_e = a, b
        else: cur_e = max(cur_e, b)
    if cur_e is not None: tot += cur_e - cur_s
    return tot

def fight_stats(path):
    t = json.load(open(path)); ev = t["events"]
    ITEMSRC = t["sources"].index("Items and augments") if "Items and augments" in t["sources"] else -9
    dmg = [e for e in ev if e["k"] == "damage" and e.get("a", 0) > 0 and (INCLUDE_ITEMS or e["src"] != ITEMSRC)]
    if not dmg: return None
    t0 = min(e["t"] for e in dmg)
    span = FIGHT - t0
    if span < 5: span = 5
    pos_t = []; pos = []
    for e in ev:
        if e["k"] == "pos":
            p = e["p"]; m = {p[i]: (p[i+1], p[i+2]) for i in range(0, len(p), 3)}
            pos_t.append(e["t"]); pos.append(m)
    res = {}
    for kind, f in (("any", lambda e: True), ("magic", lambda e: e["x"] == "magic"), ("phys", lambda e: e["x"] == "physical")):
        per = collections.defaultdict(list)
        for e in dmg:
            if f(e): per[e["u"]].append(e["t"])
        ups = [union_len(per.get(u, []), t0, FIGHT) / span for u in range(5)]
        res[kind] = {"team": sum(ups), "top": max(ups), "touched": sum(1 for u in ups if u > 0)}
    # hit distance
    ds = []
    for e in dmg:
        i = bisect.bisect_right(pos_t, e["t"]) - 1
        if i < 0: continue
        m = pos[i]
        if -1 in m and e["u"] in m:
            (x0, y0), (x1, y1) = m[-1], m[e["u"]]
            ds.append(math.hypot(x1 - x0, y1 - y0))
    res["dist"] = statistics.median(ds) if ds else None
    res["hps"] = len(dmg) / span
    res["phys_dmg_share"] = sum(e["a"] for e in dmg if e["x"] == "physical") / sum(e["a"] for e in dmg)
    res["magic_dmg_share"] = sum(e["a"] for e in dmg if e["x"] == "magic") / sum(e["a"] for e in dmg)
    return res

out = {}
for name, r in runs.items():
    fs = [fight_stats(p) for p in r["traces"] if isinstance(p, str)]
    fs = [f for f in fs if f]
    if not fs: continue
    agg = {}
    for kind in ("any", "magic", "phys"):
        agg[kind] = {k: statistics.mean(f[kind][k] for f in fs) for k in ("team", "top", "touched")}
    ds = [f["dist"] for f in fs if f["dist"] is not None]
    agg["dist"] = statistics.median(ds) if ds else None
    agg["hps"] = statistics.mean(f["hps"] for f in fs)
    agg["phys_dmg_share"] = statistics.mean(f["phys_dmg_share"] for f in fs)
    agg["magic_dmg_share"] = statistics.mean(f["magic_dmg_share"] for f in fs)
    agg["team_sd"] = statistics.pstdev([f["any"]["team"] for f in fs])
    c = champs[name]
    agg.update(name=c["name"], champion_id=c["champion_id"], ranged=c["ranged"], role=c["role"], items=r["items"], fights=len(fs), parse_quality=c.get("parse_quality"))
    out[name] = agg
json.dump(out, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/sim_stats%s.json" % ("_items" if INCLUDE_ITEMS else ""), "w"), indent=1)
print(len(out))
