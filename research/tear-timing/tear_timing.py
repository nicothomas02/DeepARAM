"""Tear timing (Nico 2026-12-13: 'Make sure things like tear are recommended early to stack if things like manamune
built later'). PC archive (all ten players, purchase timelines): players who finish a Tear item (Manamune, Archangel's,
Winter's Approach) as their 2nd+ legendary. Early Tear = Tear of the Goddess bought before the 1st legendary is
finished; late = after. Win rate early vs late, pooled within champion x Tear item (inverse-variance-ish weights as
before_after.py). Usage: python3 tear_timing.py ARCHIVE_DIR KINDS_JSON"""
import json, gzip, glob, os, sys, math
from collections import defaultdict
arch, kinds = sys.argv[1], json.load(open(sys.argv[2]))
rec = kinds["recipes"]; boots = set(kinds["boots"])
TEAR, TITEMS = 3070, {3004: "Manamune", 3003: "Archangel's", 3119: "Winter's Approach"}
leg = lambda i: (rec.get(str(i), [None, 0])[1] or 0) >= 2000 and i not in boots and i != TEAR
rows = []
for f in sorted(glob.glob(os.path.join(arch, "timelines", "*.json.gz"))):
    gid = os.path.basename(f)[:-8]
    g = os.path.join(arch, "games", gid + ".json.gz")
    if not os.path.exists(g): continue
    tl, gm = json.load(gzip.open(f)), json.load(gzip.open(g))
    win = {p["participantId"]: p["stats"]["win"] for p in gm["participants"]}
    champ = {p["participantId"]: p["championId"] for p in gm["participants"]}
    buys = defaultdict(list)
    for fr in tl["frames"]:
        for e in fr.get("events", []):
            if e["type"] == "ITEM_PURCHASED": buys[e["participantId"]].append((e["timestamp"] / 60000, e["itemId"]))
            elif e["type"] == "ITEM_UNDO" and buys[e["participantId"]]:
                b = buys[e["participantId"]]
                for j in range(len(b) - 1, -1, -1):
                    if b[j][1] == e.get("beforeId"): b.pop(j); break
    for pid, b in buys.items():
        legs = [(t, i) for t, i in b if leg(i)]
        tpos = next((n for n, (t, i) in enumerate(legs) if i in TITEMS), None)
        if tpos is None: continue
        tear_t = next((t for t, i in b if i == TEAR), None)
        first_leg_t = legs[0][0] if legs else None
        rows.append({"game": gid, "champ": champ[pid], "item": legs[tpos][1], "pos": tpos + 1, "tear": tear_t,
                     "first": first_leg_t, "done": legs[tpos][0], "win": bool(win[pid]), "dur": gm["gameDuration"] / 60})
json.dump(rows, open("/tmp/tear_rows.json", "w"))
def h2h(pairs):
    cells = defaultdict(lambda: {"a": [], "b": []})
    for c, g, w in pairs: cells[c][g].append(1 if w else 0)
    num = den = var = 0.0; na = nb = 0
    for c in cells.values():
        a, b = c["a"], c["b"]
        if not a or not b: continue
        w = len(a) * len(b) / (len(a) + len(b)); p = (sum(a) + sum(b)) / (len(a) + len(b))
        num += w * (sum(a) / len(a) - sum(b) / len(b)); den += w; var += w * w * p * (1 - p) * (1 / len(a) + 1 / len(b)); na += len(a); nb += len(b)
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), na, nb) if den else None
print("players finishing a Tear item:", len(rows), "by position", {p: sum(r["pos"] == p for r in rows) for p in range(1, 7)})
later = [r for r in rows if r["pos"] >= 2 and r["tear"] is not None and r["first"] is not None]
early = [r for r in later if r["tear"] < r["first"]]
print(f"Tear item 2nd+: {len(later)}; Tear bought before 1st legendary: {len(early)} ({100*len(early)/max(1,len(later)):.0f}%)")
print("early vs late Tear (within champion x item):", h2h([((r["champ"], r["item"]), "a" if r["tear"] < r["first"] else "b", r["win"]) for r in later]))
for it, nm in TITEMS.items():
    s = [r for r in later if r["item"] == it]
    print(f"  {nm}: n {len(s)}, early {sum(r['tear'] < r['first'] for r in s)}:", h2h([((r["champ"], r["item"]), "a" if r["tear"] < r["first"] else "b", r["win"]) for r in s]))
# first-shop Tear (bought in the first 2 minutes) vs not
print("Tear in first shop (<2 min) vs later, Tear item 2nd+:", h2h([((r["champ"], r["item"]), "a" if r["tear"] < 2 else "b", r["win"]) for r in later]))
# minutes held before the item finishes, by group
for nm, s in (("early", early), ("late", [r for r in later if r not in early])):
    if s: print(f"  {nm}: median Tear minute {sorted(r['tear'] for r in s)[len(s)//2]:.1f}, item done {sorted(r['done'] for r in s)[len(s)//2]:.1f}, win {100*sum(r['win'] for r in s)/len(s):.1f}%")
# held-out halves (game id parity) and by the Tear item's slot
for half in (0, 1):
    s = [r for r in later if int(r["game"]) % 2 == half]
    print(f"half {half}:", h2h([((r["champ"], r["item"]), "a" if r["tear"] < r["first"] else "b", r["win"]) for r in s]))
for lo, hi in ((2, 2), (3, 3), (4, 6)):
    s = [r for r in later if lo <= r["pos"] <= hi]
    print(f"slot {lo}-{hi}: n {len(s)}, early {sum(r['tear'] < r['first'] for r in s)}:", h2h([((r["champ"], r["item"]), "a" if r["tear"] < r["first"] else "b", r["win"]) for r in s]))
# does an early Tear delay the 1st legendary? (cost side)
import statistics as st
for nm, s in (("early", early), ("late", [r for r in later if r not in early])):
    print(f"  {nm}: 1st legendary median minute {st.median(r['first'] for r in s):.1f}")
