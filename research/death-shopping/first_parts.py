"""Which part players buy first toward a finished item they can't afford whole, from the archive's timelines (every
player of Nico's recorded games; in Mayhem you shop only on death or in base). For each finished item a player bought,
the first shopping trip since their previous finished item that bought a part of it (not the whole item) is one event:
the parts of the item they could afford then (gold from the minute frames, less what they spent since) are the options,
and the part they bought first is the choice. Output: item -> part -> {"n": times it was affordable with another part,
"share": how often it was the one bought}, for part_ranks.py's tie-break.

    python3 research/death-shopping/first_parts.py ARCHIVE_DIR DD_ITEM_JSON out.json   (ARCHIVE_DIR: DeepARAM-PC archive/)
"""
import json, gzip, os, sys
from collections import Counter, defaultdict
ARC = sys.argv[1]
DD = json.load(open(sys.argv[2]))["data"]
items = {}
for k, it in DD.items():
    i = int(k)
    if i >= 100000 or not it.get("maps", {}).get("12") or not it["gold"].get("purchasable") or it["gold"]["total"] <= 0:
        continue
    items[i] = (it["name"], it["gold"]["total"], [int(x) for x in it.get("from", [])], [int(x) for x in it.get("into", [])], it.get("tags", []))
BOOTS = {i for i, v in items.items() if "Boots" in v[4]}
def base(i): return i % 10000 if i >= 100000 else i
def tree(i, acc=None):
    acc = set() if acc is None else acc
    for c in items.get(i, ("", 0, []))[2]:
        if c not in acc: acc.add(c); tree(c, acc)
    return acc
def legendary(i): return i in items and items[i][1] >= 2000 and i not in BOOTS
rows = []
for f in sorted(os.listdir(f"{ARC}/timelines")):
    tl = json.load(gzip.open(f"{ARC}/timelines/{f}"))
    try: g = json.load(gzip.open(f"{ARC}/games/{f}"))
    except Exception: continue
    fr = tl["frames"]
    parts = {p["participantId"]: p for p in g["participants"]}
    evs = defaultdict(list)
    for x in fr:
        for e in x.get("events", []):
            if e["type"] in ("ITEM_PURCHASED", "ITEM_UNDO", "ITEM_DESTROYED", "ITEM_SOLD") and "participantId" in e:
                evs[e["participantId"]].append(e)
    for pid, es in evs.items():
        # drop undone purchases
        clean = []
        for e in es:
            if e["type"] == "ITEM_UNDO":
                b = e.get("beforeId")
                for j in range(len(clean) - 1, -1, -1):
                    if clean[j]["type"] == "ITEM_PURCHASED" and clean[j]["itemId"] == b:
                        clean.pop(j); break
                continue
            clean.append(e)
        def gold_at(t):
            k = min(int(t // 60000), len(fr) - 1)
            pf = fr[k]["participantFrames"].get(str(pid))
            if not pf: return None
            nxt = fr[min(k + 1, len(fr) - 1)]["participantFrames"].get(str(pid), pf)
            earned = (nxt["totalGold"] - pf["totalGold"]) * (t - fr[k]["timestamp"]) / max(1, nxt.get("timestamp", 60000) if False else 60000)
            spent = sum(items.get(base(e["itemId"]), ("", 0))[1] for e in clean if e["type"] == "ITEM_PURCHASED" and fr[k]["timestamp"] <= e["timestamp"] < t)
            return pf["currentGold"] + earned - spent
        # trips
        trips, cur = [], []
        for e in clean:
            if e["type"] != "ITEM_PURCHASED": continue
            if cur and e["timestamp"] - cur[-1]["timestamp"] > 4000:
                trips.append(cur); cur = []
            cur.append(e)
        if cur: trips.append(cur)
        inv = Counter()
        hist = []  # (trip_t, inventory before, bought ids)
        for tr in trips:
            t0 = tr[0]["timestamp"]
            # inventory before this trip: purchases minus destroyed/sold before t0
            inv = Counter()
            for e in clean:
                if e["timestamp"] >= t0: break
                i = base(e["itemId"])
                if e["type"] == "ITEM_PURCHASED": inv[i] += 1
                elif inv[i] > 0: inv[i] -= 1
            hist.append((t0, +inv, [base(e["itemId"]) for e in tr]))
        last_leg = 0
        for k, (t0, invb, bought) in enumerate(hist):
            for L in bought:
                if not legendary(L) or t0 < 30000: continue
                T = tree(L)
                # first trip since the last legendary that bought a part of L
                for (t1, inv1, b1) in hist:
                    if t1 < last_leg or t1 > t0: continue
                    ps = [i for i in b1 if i in T]
                    if not ps: continue
                    if t1 == t0: break  # bought whole in one trip
                    gold = gold_at(t1)
                    if gold is None: break
                    owned = {c for c in inv1 if inv1[c] > 0}
                    inside = set().union(*[tree(o) for o in owned]) if owned else set()
                    opts = [c for c in T if c not in owned and c not in inside and items[c][1] - sum(items[x][1] for x in tree(c) & owned) <= gold + 25]
                    if len(opts) >= 2:
                        rows.append({"L": L, "opts": opts, "chose": ps[0]})
                    break
                last_leg = t0
agg = defaultdict(lambda: defaultdict(lambda: [0, 0]))
for r in rows:
    for c in r["opts"]:
        agg[r["L"]][c][1] += 1
        agg[r["L"]][c][0] += c == r["chose"]
json.dump({str(L): {str(c): {"n": v[1], "share": round(v[0] / v[1], 3)} for c, v in d.items()} for L, d in agg.items()}, open(sys.argv[3], "w"), indent=0)
print(len(rows), "events", file=sys.stderr)
