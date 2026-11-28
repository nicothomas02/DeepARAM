"""K/DA's extra augment: where it lands among the regular rounds (pick order in the end-of-game record) and so at
what level it is usually picked. Regular rounds share one tier across the lobby (wiki), so a player's 5 augments
minus the K/DA one must match the lobby's 4 round tiers; the position that makes them match is the K/DA pick.
Run: python3 research/headliners/kda_insert.py <timelines-compact.jsonl.gz> <picks.json> <tags.json>
"""
import gzip, json, sys, collections

TL, PICKS, TAGS = sys.argv[1:4]
tier = {int(k): v[1] for k, v in json.load(open(PICKS))["augments"].items()}
tags = json.load(open(TAGS))["tags"]
band = lambda a: 3170 <= a <= 3176
ROUND_LV = [1, 7, 11, 15]
frac = collections.Counter(); out = collections.Counter(); amb = 0; lvl_at = collections.Counter(); ktier = collections.Counter(); champs = collections.defaultdict(list)
mins = []
for line in gzip.open(TL, "rt"):
    g = json.loads(line)
    if tags.get(str(g["game"])) != "K/DA":
        continue
    seqs = {}
    for p in g["players"]:
        a = [x["augment"] for x in sorted(p["augments"], key=lambda a: a["slot"]) if not band(x["augment"])]
        seqs[p["pid"]] = [tier.get(x, "?") for x in a]
    # EM on the lobby's four round tiers
    R = [collections.Counter(s[j] for s in seqs.values() if len(s) > j).most_common(1)[0][0] for j in (0, 1, 2, 3)]
    for _ in range(5):
        best = {}
        for pid, s in seqs.items():
            if len(s) < 5:
                best[pid] = None; continue
            sc = [sum(a == b for a, b in zip(s[:k] + s[k + 1:], R)) for k in range(5)]
            m = max(sc); ks = [k for k in range(5) if sc[k] == m]
            best[pid] = ks
        newR = []
        for j in range(4):
            c = collections.Counter()
            for pid, s in seqs.items():
                ks = best[pid]
                if ks is None:
                    if len(s) > j: c[s[j]] += 1
                elif len(ks) == 1:
                    reg = s[:ks[0]] + s[ks[0] + 1:]; c[reg[j]] += 1
            newR.append(c.most_common(1)[0][0] if c else R[j])
        if newR == R: break
        R = newR
    for p in g["players"]:
        ks = best[p["pid"]]
        if ks is None: continue
        if len(ks) > 1:
            amb += 1
            for k in ks: frac[k] += 1 / len(ks)
            continue
        k = ks[0]; out[k] += 1; frac[k] += 1
        s = seqs[p["pid"]]; ktier[s[k]] += 1
        # level band: after round k-1 (level ROUND_LV[k-1]) and before round k (ROUND_LV[k]); k=4 -> after level 15
        lo = ROUND_LV[k - 1] if k >= 1 else 0
        hi = ROUND_LV[k] if k < 4 else 99
        lvl_at[f"{lo}-{hi}"] += 1
        champs[p["champ"]].append(k)
names = {0: "before round 1 (start screen)", 1: "between rounds 1 and 2 (levels 1-7)", 2: "between rounds 2 and 3 (levels 7-11)",
         3: "between rounds 3 and 4 (levels 11-15)", 4: "after round 4 (level 15+)"}
tot = sum(out.values())
print("players placed:", tot, "ambiguous:", amb)
for k in range(5):
    print(f"  {names[k]}: {out[k]} ({out[k] / tot:.0%})")
ft = sum(frac.values())
print("all players, ties split evenly:", {names[k]: f"{frac[k] / ft:.0%}" for k in range(5)})
print("K/DA augment tier:", dict(ktier))
