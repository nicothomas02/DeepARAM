#!/usr/bin/env python3
"""Win-rate points per 1,000 gold of stats, fitted over every pure-stat augment (rules audit 2026-11-29, row 6).

The HEARTSTEEL sticker values (lib/engine POINTS_PER_1000_GOLD = 0.45) came from two augments, Deft and Recursion,
each split into champions with and without the stat in their build. Here every augment in simulator/data/augments.json
that only gives stats (no effect) and whose stats map to an item tag is fitted the same way but without a cut: across
champions, the augment's win-rate lift (AramHex, latest patch, points) is regressed on the share of the champion's
finished legendary buys that carry the stat (Data Dragon tags), weighted by games. The slope is what the augment is
worth to a champion whose whole build uses the stat, versus none; divided by the stats' basic-item gold it gives points
per 1,000 gold. The augments are pooled by inverse variance. Correlated, not causal.
    python3 research/rule-audit/sticker_gold.py
Aggregates only (public AramHex data).
"""
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
patch = json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))["latest"]
items = json.load(open(os.path.join(ROOT, f"data/aramhex/patches/{patch}/items.json")))
augs = json.load(open(os.path.join(ROOT, f"data/aramhex/patches/{patch}/augments.json")))
dd = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"]
FIN = {int(k) % 10000: v for k, v in dd.items() if v.get("gold", {}).get("total", 0) >= 2000 and not v.get("into") and "Boots" not in v["tags"]}
SIMA = json.load(open(os.path.join(ROOT, "simulator/data/augments.json")))["augments"]
# stat -> (Data Dragon tag(s), gold per unit at basic-item prices, as lib/engine STAT_GOLD: Long Sword, Amplifying
# Tome, Ruby Crystal, Dagger, Glowing Mote 50/haste; Cloak of Agility 600 / 15% = 40 per 1% crit; Cloth Armor 300 / 15
# = 20 per armor; Null-Magic Mantle 400 / 25 = 16 per MR)
STAT = {"as": (("AttackSpeed",), 2500), "ah": (("AbilityHaste", "CooldownReduction"), 50), "crit": (("CriticalStrike",), 4000),
        "armor": (("Armor",), 20), "mr": (("SpellBlock",), 16), "hp": (("Health",), 400 / 150)}
# augments whose listed stats aren't the whole effect: Wooglet's gives the item, Steel Your Heart grants Heartsteel
# stacks, Upgrade Sword of Blossoming Dawn upgrades an item
SKIP = {"wooglets_witchcap", "steel_your_heart", "upgrade_sword_of_blossoming_dawn"}


def share(champ, tags):
    tot = use = 0
    for xid, (g, _) in champ["items"].items():
        it = FIN.get(int(xid) % 10000)
        if not it: continue
        tot += g; use += g * any(t in it["tags"] for t in tags)
    return use / tot if tot else None


rows = []
for key, a in SIMA.items():
    st = a.get("stats") or {}
    if key in SKIP or a.get("effects") or not st or any(s not in STAT for s in st): continue
    gold = sum(STAT[s][1] * v for s, v in st.items())
    xs, ys, ws = [], [], []
    for cid, c in items.items():
        ra = augs.get(cid, {}).get(str(a["id"]))
        if not ra or ra[0] < 50: continue
        G, W = c["all"]
        sh = [share(c, STAT[s][0]) for s in st]
        if None in sh: continue
        # an augment with several stats: the gold-weighted share of its stats the build uses
        x = sum(STAT[s][1] * v * q for (s, v), q in zip(st.items(), sh)) / gold
        xs.append(x); ys.append(100 * (ra[1] / ra[0] - W / G)); ws.append(ra[0])
    if len(xs) < 20: continue
    sw = sum(ws); mx = sum(w * x for w, x in zip(ws, xs)) / sw; my = sum(w * y for w, y in zip(ws, ys)) / sw
    sxx = sum(w * (x - mx) ** 2 for w, x in zip(ws, xs)); sxy = sum(w * (x - mx) * (y - my) for w, x, y in zip(ws, xs, ys))
    if sxx <= 0: continue
    b = sxy / sxx
    res = sum(w * (y - my - b * (x - mx)) ** 2 for w, x, y in zip(ws, xs, ys)) / (len(xs) - 2)
    se = math.sqrt(res / sxx)
    rows.append({"augment": a["name"], "stats": st, "gold": round(gold), "champions": len(xs), "slope_pts": round(b, 2),
                 "se": round(se, 2), "per_1000_gold": round(1000 * b / gold, 3), "per_1000_se": round(1000 * se / gold, 3)})
for r in sorted(rows, key=lambda r: -r["per_1000_gold"]): print(r)
iv = [(r["per_1000_gold"], 1 / r["per_1000_se"] ** 2) for r in rows if r["per_1000_se"] > 0]
pooled = sum(v * w for v, w in iv) / sum(w for _, w in iv)
pse = 1 / math.sqrt(sum(w for _, w in iv))
q = sum(w * (v - pooled) ** 2 for v, w in iv)
print(f"pooled {pooled:.3f} ± {pse:.3f} points per 1,000 gold over {len(iv)} augments (heterogeneity Q {q:.1f} on {len(iv) - 1} df)")
json.dump({"patch": patch, "augments": rows, "pooled_per_1000_gold": round(pooled, 3), "pooled_se": round(pse, 3), "Q": round(q, 1)},
          open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "sticker-gold.json"), "w"), indent=1)
