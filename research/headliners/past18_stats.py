"""Superfans (level cap 21): do stats keep growing past 18? Real per-minute championStats of every player in the owner
archive's Superfans games (anyone at level 20+). For each one-minute step where a player gained exactly one level
and bought/sold nothing, the AD / max Health / Armor gained is compared with base-stat growth, wiki formula
(gain at new level n = growth x (0.65 + 0.035 n)); steps 16->17 and 17->18 are the control. Also lists by-level stat
augments held by players past 18 (Witchful Thinking AP 20-80, Ominous Pact AP 75-150, Titan's Resolve Armor/MR 10-20).
Run: python3 research/headliners/past18_stats.py <timelines-compact.jsonl.gz> <tags.json> <simulator/data/champions.json>
"""
import gzip, json, sys, collections, statistics as st

TL, TAGS, CH = sys.argv[1:4]
tags = json.load(open(TAGS))["tags"]
champs = {c["champion_id"]: c for c in json.load(open(CH))["champions"]}
# frame cols: 0 min,1 level,2 gold,3-7 dmg, 8 ms, 9 as, 10 ap, 11 ad, 12 ah, 13 hpmax, 14 armor, 15 mr, 16 omnivamp, 17 lifesteal
COL = {"ad": (11, "ad_per_level"), "hp": (13, "hp_per_level"), "armor": (14, "armor_per_level")}
BYLV = {1097: ("Witchful Thinking", 10, 20, 80), 1332: ("Ominous Pact", 10, 75, 150), 1001: ("Titan's Resolve", 14, 10, 20)}
ratio = collections.defaultdict(list)
holders = []
for line in gzip.open(TL, "rt"):
    g = json.loads(line)
    if tags.get(str(g["game"])) != "Superfans":
        continue
    for p in g["players"]:
        c = champs.get(p["champ"])
        if not c:
            continue
        fr = p["frames"]
        buys = collections.Counter(int(e[0] // 60) for e in p["items"])
        for a, b in zip(fr, fr[1:]):
            if b[1] != a[1] + 1 or buys[a[0]] or buys[b[0]] or a[0] + 1 != b[0]:
                continue
            n = b[1]
            for k, (i, gk) in COL.items():
                gr = c["stats"].get(gk) or 0
                if gr <= 0 or a[i] is None or b[i] is None:
                    continue
                exp = gr * (0.65 + 0.035 * n)
                ratio[(k, n)].append((b[i] - a[i]) / exp)
        augs = [x["augment"] for x in p["augments"]]
        for aid, (nm, i, lo, hi) in BYLV.items():
            if aid in augs:
                pts = [(f[1], f[i]) for f in fr if f[1] >= 16]
                holders.append((nm, c["id"], pts))
print("gain / expected base growth (median, n) per new level:")
for k in COL:
    row = []
    for n in range(14, 22):
        v = ratio.get((k, n))
        if v:
            row.append(f"{n}: {st.median(v):.2f} (n {len(v)})")
    print(f"  {k}: " + ", ".join(row))
print("by-level stat augment holders reaching 16+:")
for h in holders:
    print("  ", h[0], h[1], h[2])
