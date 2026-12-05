"""Which Stat Bonus anvil stat players pick, from the archive's per-minute stats.

A shop anvil (item 6032) is bought and used up at once (ITEM_PURCHASED and ITEM_DESTROYED share a timestamp), so it
never sits in the inventory. Its pick shows only as a jump in championStats. We keep minutes where the player's only
item events are one anvil and they did not level up, then name the shard whose stats explain the jump.

Usage: python3 -I mine_picks.py ARCHIVE_DIR HEADLINERS_JSON OUT_JSON
"""
import collections, glob, gzip, json, os, sys

ARCH, HEAD, OUT = sys.argv[1:4]
SHARDS = {k: v for k, v in json.load(open(HEAD))["augments"].items() if v.get("headliner") == "anvil"}
# simulator stat -> timeline field, scale (timeline units per sim unit)
FIELD = {"ap": ("abilityPower", 1), "ad": ("attackDamage", 1), "hp": ("healthMax", 1), "armor": ("armor", 1),
         "mr": ("magicResist", 1), "ah": ("abilityHaste", 1), "lethality": ("armorPen", 1),
         "magic_pen": ("magicPen", 1), "omnivamp": ("omnivamp", 100)}
STABLE = {"abilityPower", "attackDamage", "healthMax", "armor", "magicResist", "abilityHaste", "armorPen", "magicPen",
          "omnivamp", "magicPenPercent", "armorPenPercent", "ccReduction", "movementSpeed", "attackSpeed"}


def signature(s):
    st, ef = s.get("stats") or {}, s.get("effects") or {}
    sig = {FIELD[k][0]: v * FIELD[k][1] for k, v in st.items() if k in FIELD}
    if "as" in st: sig["attackSpeed"] = None          # bonus AS shows scaled by the AS ratio: presence only
    if "magic_pen_pct" in st: sig["magicPenPercent"] = None
    if "armor_pen" in st: sig["armorPenPercent"] = None
    if "tenacity" in ef: sig["ccReduction"] = None
    if "hp_pct" in ef: sig["healthMax"] = "pct"
    if "ms_pct" in ef: sig["movementSpeed"] = "pct"
    return sig


SIG = {k: signature(v) for k, v in SHARDS.items()}


def fits(sig, d, before):
    if not sig: return 0
    for f, v in sig.items():
        x = d.get(f, 0)
        if v is None:
            if x <= 0: return 0
        elif v == "pct":
            if not (0.1 <= x / max(before.get(f, 1), 1) <= 0.25): return 0
        elif not (0.95 * v <= x <= 1.45 * v + 1): return 0   # AP/HP amplifiers (Deathcap etc.) scale it up
    return len(sig) + sum(1 for v in sig.values() if v not in (None, "pct"))  # prefer the most specific shard


picks, unknown, tot = collections.Counter(), 0, 0
rows = []
for f in sorted(glob.glob(os.path.join(ARCH, "timelines/*.json.gz"))):
    gid = os.path.basename(f).split(".")[0]
    gf = os.path.join(ARCH, "games/%s.json.gz" % gid)
    if not os.path.exists(gf): continue
    g = json.load(gzip.open(gf))
    champ = {p["participantId"]: p["championId"] for p in g["participants"]}
    win = {p["participantId"]: p["stats"]["win"] for p in g["participants"]}
    t = json.load(gzip.open(f)); fr = t.get("frames") or t["info"]["frames"]
    for i in range(1, len(fr)):
        by = collections.defaultdict(list)
        for e in fr[i].get("events", []):
            if e.get("participantId") and (e["type"].startswith("ITEM") or e["type"] in ("LEVEL_UP", "SKILL_LEVEL_UP")):
                by[e["participantId"]].append(e)
        for pid, ev in by.items():
            buys = [e for e in ev if e["type"] == "ITEM_PURCHASED" and e.get("itemId") == 6032]
            if not buys: continue
            tot += len(buys)
            if len(buys) != 1 or any(e["type"] == "LEVEL_UP" or (e["type"].startswith("ITEM") and e.get("itemId") != 6032) for e in ev):
                continue
            a = fr[i - 1]["participantFrames"].get(str(pid), {}); b = fr[i]["participantFrames"].get(str(pid), {})
            if "championStats" not in a or "championStats" not in b or a.get("level") != b.get("level"): continue
            ca, cb = a["championStats"], b["championStats"]
            d = {k: cb[k] - ca[k] for k in STABLE if k in ca and cb[k] != ca[k]}
            best = max(SIG, key=lambda k: fits(SIG[k], d, ca))
            if fits(SIG[best], d, ca) == 0:
                unknown += 1; continue
            picks[best] += 1
            rows.append({"game": gid, "champ": champ[pid], "min": i, "shard": best, "win": win[pid]})

json.dump({"anvils_bought": tot, "clean_minutes": sum(picks.values()) + unknown, "named": sum(picks.values()),
           "unknown": unknown, "picks": dict(picks.most_common()), "rows": rows}, open(OUT, "w"))
print(tot, "bought;", sum(picks.values()), "named,", unknown, "unnamed")
for k, n in picks.most_common(): print(f"{n:5d} {SHARDS[k]['name']}")
