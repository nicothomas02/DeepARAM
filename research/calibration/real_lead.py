#!/usr/bin/env python3
"""Each champion's real win lead per legendary item, shared by the build engine's data checks and the item scores.

Nico 2026-12-10: "prioritize data until the simulator's gap closes more". The engine's data veto (dataVeto in
web/src/lib/engine/build-engine.ts and apps/native/engine/src/plan.cpp), the augment-interactions item score
(research/augment-interactions/best_score.py) and the base-card score all read this one table, so the real-data
side of every item decision is computed once.

Lead, in win-rate points, AramHex latest two patches pooled (a patch-day sample alone is thin and would flip items
back and forth: 2026-12-10, one stats push changed 351 of 687 replayed moments), all brackets: (holders' win rate - the champion's),
each patch's lead weighted 1 / (its noise + age x drift^2) with the site tables' drift (data/aramhex/common.py
POOL_DRIFT, 0.5 points a patch) instead of summing the patches' games as one sample (roadmap M1 backtest 2026-12-11,
research/blended-score/m1-result.md: on real 16.23 snapshots the plain sum was 3.7x the error mid-patch, 0.137 vs
0.037 pts^2, and slightly better on day 1-2, 0.242 vs 0.305); a patch whose table is identical to the newer one
(AramHex not yet split, e.g. 16.24 items on 12-11) is skipped, not counted twice. Then shrunk toward 0 by the
games that precision is worth (n / (n + PRIOR), PRIOR 400, as simulator/tools/calibration.py), plus the item's measured selection offset
(research/selection-bias: the clear offsets measured without this champion's own archive games where they exist,
else the shrunk scan), because counter items are bought into harder games and look worse than they are. se is the
unshrunk binomial standard error, in points. Correlated, not causal: holders differ in more than the item.

Writes web/src/data/item-real-lead.json: {"about", "patch", "prior", "champions": {champion id: {item id: [lead, se]}}, "keys": {engine champion key: champion id}, "boots": {champion id: {boots id: [lead, se]}}}, base item ids, legendaries with MIN_GAMES or more holder games.
"boots" is the same lead for finished boots bought in BOOTS_SHARE+ of the champion's games, without a selection offset
(none is measured for boots). A table of its own: only augmentCloseCall compares boots, itemScore never sees them.
"kinds": {champion id: [ap, ad or none, share]}: the kind most of the champion's legendary buys are (none: neither AP nor
AD, a tank's), and their share of all of them. A champion with one kind is built one way, so its boots results aren't a
mix of a tank build's and a mage build's.
"""
import json, math, os, re, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PRIOR, MIN_GAMES, POOL = 400, 300, 2
BOOTS_SHARE = 0.02
OUT = os.path.join(R, "web", "src", "data", "item-real-lead.json")
sys.path.insert(0, os.path.join(R, "data", "aramhex"))
from common import POOL_DRIFT  # noqa: E402


def offsets():
    """item id -> (default offset, {champion id: offset without that champion's games}), in points."""
    out = {}
    shrunk = os.path.join(R, "research", "selection-bias", "item-situation-offsets-shrunk.json")
    clear = os.path.join(R, "research", "selection-bias", "item-situation-offsets-clear.json")
    if os.path.exists(shrunk):
        for k, v in json.load(open(shrunk)).items():
            out[k] = (v if isinstance(v, (int, float)) else v.get("offset", 0.0), {})
    if os.path.exists(clear):
        for k, v in json.load(open(clear))["offsets"].items():
            out[k] = (v["offset"], v.get("by_champion") or {})
    return out


def pooled_lead(per):
    """(lead shrunk by its games, se) in points from [(patch age, games, wins, champion games, champion wins)]: each
    patch's lead vs the champion that patch, weighted by its noise plus drift per patch of age."""
    ws = xs = 0.0
    for age, gp, wp, G, W in per:
        p = wp / gp
        v = max(p * (1 - p), 1e-6) / gp + age * POOL_DRIFT ** 2
        ws += 1 / v
        xs += (p - W / G) / v
    lead_raw, var = xs / ws, 1 / ws
    p0 = per[0][2] / per[0][1]
    n = max(p0 * (1 - p0), 1e-6) / var  # games the pooled lead's precision is worth
    return lead_raw * 100 * n / (n + PRIOR), 100 * math.sqrt(var)


def boots_leads(pool):
    """champion id -> {boots id: [lead, se]} on the same patches, newest first."""
    out = {}
    tables = [json.load(open(os.path.join(R, "data", "aramhex", "patches", pt, "boots.json"))) for pt in pool]
    tables = [t for n, t in enumerate(tables) if n == 0 or t != tables[n - 1]]
    for cid, now in tables[0].items():
        for xid in now["items"]:
            per = [(age, *t[cid]["items"][xid], *t[cid]["all"]) for age, t in enumerate(tables)
                   if cid in t and t[cid]["items"].get(xid, [0])[0] > 0]
            g = sum(x[1] for x in per)
            if g >= MIN_GAMES and g >= BOOTS_SHARE * sum(x[3] for x in per):
                lead, se = pooled_lead(per)
                out.setdefault(cid, {})[xid] = [round(lead, 1), round(se, 2)]
    return out


def main_kinds(table, items):
    """champion id -> [kind, share] of its legendary buys on the newest patch."""
    kind = {}
    for v in items.values():
        if v.get("slot") == "legendary":
            stats = v.get("stats") or {}
            kind[v["id"] - 120000 if v["id"] > 120000 else v["id"]] = "ap" if stats.get("ap") else "ad" if stats.get("ad") else "none"
    out = {}
    for cid, ri in table.items():
        n = {"ap": 0, "ad": 0, "none": 0}
        for xid, (g, _w) in ri["items"].items():
            i = int(xid)
            k = kind.get(i - 120000 if i > 120000 else i)
            if k:
                n[k] += g
        if sum(n.values()):
            top = max(n, key=n.get)
            out[cid] = [top, round(n[top] / sum(n.values()), 3)]
    return out


def build():
    idx = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))
    ps = idx.get("patches") or [idx["latest"]]
    older = ps[: ps.index(idx["latest"]) + 1][::-1] if idx["latest"] in ps else [idx["latest"]]
    tables, pool = [], []
    for pt in older:
        t = json.load(open(os.path.join(R, "data", "aramhex", "patches", pt, "items.json")))
        if tables and t == tables[-1]:
            pool[-1] = pt  # same table as the newer patch (AramHex has not split them yet): one sample, named by
            continue       # the patch it really is
        tables.append(t)
        pool.append(pt)
        if len(tables) == POOL:
            break
    patch = "+".join(pool[::-1])
    # champion id -> {"all": [games, wins] newest patch, "items": {id: [(age, games, wins, champion games, champion wins)]}}
    real = {}
    for age, t in enumerate(tables):
        for cid, ri in t.items():
            r = real.setdefault(cid, {"all": None, "items": {}})
            r["all"] = r["all"] or ri["all"]
            for xid, (g, w) in ri["items"].items():
                if g > 0:
                    r["items"].setdefault(xid, []).append((age, g, w, ri["all"][0], ri["all"][1]))
    items = json.load(open(os.path.join(R, "simulator", "data", "items.json")))["items"]
    legendary = {v["id"] for v in items.values() if v.get("slot") == "legendary"}
    off = offsets()
    champions = {}
    for cid, ri in real.items():
        if not ri["all"] or not ri["all"][0]:
            continue
        row = {}
        for xid, per in ri["items"].items():
            i = int(xid)
            base = i - 120000 if i > 120000 else i
            g = sum(x[1] for x in per)
            if g < MIN_GAMES or (i not in legendary and base not in legendary):
                continue
            lead, se = pooled_lead(per)
            o, by = off.get(str(base), (0.0, {}))
            lead += by.get(cid, o)
            if str(base) not in row or row[str(base)][2] < g:  # Mayhem copies (120000 +) under the base id
                row[str(base)] = [round(lead, 1), round(se, 2), g]
        if row:
            champions[cid] = {k: v[:2] for k, v in row.items()}  # games only pick the Mayhem copy; se carries them
    ids = json.load(open(os.path.join(R, "web", "src", "data", "champion-ids.json")))
    keys = {re.sub("[^a-z]", "", name.lower()): str(i) for name, i in ids.items() if str(i) in champions}
    return {"about": __doc__.split("\n\n")[2].replace("\n", " ") + " research/calibration/real_lead.py.",
            "patch": patch, "prior": PRIOR, "keys": keys, "champions": champions,
            "boots": {c: v for c, v in boots_leads(pool).items() if c in champions},
            "kinds": {c: v for c, v in main_kinds(tables[0], items).items() if c in champions}}


if __name__ == "__main__":
    d = build()
    with open(OUT, "w") as f:
        json.dump(d, f, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(f"{len(d['champions'])} champions, {sum(len(v) for v in d['champions'].values())} items -> {OUT}")
