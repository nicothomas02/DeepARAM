"""Among real holders of each Upgrade/item augment: did building the upgraded item (and building it as the first
legendary) go with more wins or more team damage share, same champion? Archive (/mnt/project-files/aramhex/
archive-players.json + archive-damage.json, 12,490 player rows). Champion-stratified: each champion's built-vs-not
difference, weighted n1*n0/(n1+n0); z from the pooled binomial variance. Correlation, not cause (who builds it).
    python3 research/deep-review/upgrade-holders/holders_test.py [archive dir]
"""
import json, sys, os, math, collections
A = sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files/aramhex"
P = json.load(open(os.path.join(A, "archive-players.json")))
D = {(r["game"], r["champion_id"]): r["physical"] + r["magic"] + r["true"] for r in json.load(open(os.path.join(A, "archive-damage.json")))}
team = collections.defaultdict(float)
for r in P: team[(r["game"], r["side"])] += D.get((r["game"], r["champion_id"]), 0)
base = lambda i: i - 220000 if i >= 220000 else i - 120000 if i >= 120000 else i
# augment -> items it upgrades (wiki text; engine UPGRADES), quest sets, and the gold/legendary-slot ones
UP = {1318: [3157, 2420], 1319: [3068, 6664, 6660], 1320: [6676], 1336: [3031], 1379: [4011], 1996: [3078, 3100, 6662, 3508, 2510, 3057],
      2140: [3074], 2143: [6610], 2157: [6333], 3150: [4646], 2141: [3074, 6698, 3748], 1361: [3068, 6664]}
NAMES = {1318: "Upgrade Zhonya's", 1319: "Upgrade Immolate", 1320: "Upgrade Collector", 1336: "Upgrade Infinity Edge",
         1379: "Upgrade Sword of Blossoming Dawn", 1996: "Upgrade Sheen", 2140: "Upgrade Ravenous Hydra", 2143: "Upgrade Sundered Sky",
         2157: "Upgrade Death's Dance", 3150: "Upgrade Stormsurge", 2141: "Ultra Hydra", 1361: "Icathia's Fall"}



def strat(rows, flag, val):
    by = collections.defaultdict(lambda: [[], []])
    for r in rows: by[r["champion_id"]][1 if flag(r) else 0].append(val(r))
    num = den = var = 0.0; n1 = n0 = 0
    for c, (a, b) in by.items():
        if not a or not b: continue
        w = len(a) * len(b) / (len(a) + len(b)); m1, m0 = sum(b) / len(b), sum(a) / len(a)
        num += w * (m1 - m0); den += w; n1 += len(b); n0 += len(a)
        pool = a + b; mu = sum(pool) / len(pool); s2 = sum((x - mu) ** 2 for x in pool) / max(1, len(pool) - 1)
        var += w * w * s2 * (1 / len(a) + 1 / len(b))
    if den == 0: return None
    return num / den, math.sqrt(var) / den, n1, n0



for aid, items in UP.items():
    hold = [r for r in P if aid in r["augments"]]
    built = lambda r: any(base(i) in items for i in r.get("items_in_order", []))
    first = lambda r: bool(r.get("items_in_order")) and base(r["items_in_order"][0]) in items
    win = lambda r: 1.0 if r["win"] else 0.0
    share = lambda r: D.get((r["game"], r["champion_id"]), 0) / max(1.0, team[(r["game"], r["side"])])
    out = []
    for lab, f in (("built", built), ("first item", first)):
        for vn, v in (("win", win), ("dmg share", share)):
            s = strat(hold, f, v)
            if s: out.append(f"{lab} {vn} {s[0]*100:+.1f} +- {s[1]*100:.1f} pts (n {s[2]} vs {s[3]})")
    print(f"{NAMES[aid]} ({len(hold)} holders, {sum(map(built, hold))} built it): " + "; ".join(out))
