"""Rank Weapon of Destiny's 18 upgradeable stats by real results (AramHex latest patch), for Nico to reorder.

For each Weapon of Destiny item on each champion: WoD lift = its holders' wins over the champion's Weapon of
Destiny average (augments.json "3081", as the tier list uses); general lift = the same item's lift when built at
all (items.json); gap = WoD lift minus general lift (what the augment adds beyond the item being good). Each
item's games are shared equally between the stats it upgrades (as the augment splits its gold), so a stat's
number is the games-weighted average over the items that carry it. Correlated, not causal."""
import json, os, sys
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "estimates"))
import weapon_of_destiny as wod  # noqa: E402
P = os.path.join(R, "data", "aramhex", "patches")
v = json.load(open(os.path.join(P, "index.json")))["latest"]
L = lambda n: json.load(open(os.path.join(P, v, n + ".json")))
des, aug, items = L("destiny"), L("augments"), L("items")
bins = wod.fetch("game/items.cdtb.bin.json")
stats_of = lambda i: [k for k, (_, f) in wod.UPGRADES.items() if bins.get(f"Items/{i}", {}).get(f)]
acc = {k: [0.0, 0.0, 0.0, set()] for k in wod.UPGRADES}  # games share, wod lift, gap, items
for c, d in des.items():
    b = aug.get(c, {}).get("3081"); gen = items.get(c)
    if not b or not b[0] or b[1] is None or not gen: continue
    for i, (n, k) in d["items"].items():
        gi = gen["items"].get(i); st = stats_of(i)
        if not n or not st or not gi or gi[0] < 200: continue
        wl = k / n - b[1] / b[0]; gl = gi[1] / gi[0] - gen["all"][1] / gen["all"][0]
        for s in st:
            a = acc[s]; w = n / len(st)
            a[0] += w; a[1] += w * wl; a[2] += w * (wl - gl); a[3].add(i)
print(f"AramHex {v}. stat, WoD games (shared), items, WoD lift, general-adjusted gap (points)")
for s, (w, wl, g, its) in sorted(acc.items(), key=lambda kv: -(kv[1][2] / kv[1][0] if kv[1][0] else -99)):
    if w: print(f"{s:18s} {w:8.0f} {len(its):3d} {100 * wl / w:+5.1f} {100 * g / w:+5.1f}")
