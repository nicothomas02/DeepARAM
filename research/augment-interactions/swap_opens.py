"""augment-opens entries from aug_swaps.py's team-frame confirm (Nico 2026-12-07, Heavy Hitter "changes builds for all
champs"). Kept: an item real holders don't lean against (diff-in-diff > -1 SE, --real), not clearly worse than the item it
replaces with the augment (gain >= -need), and the augment adds at least the noise bar (shift >= need; need = max(1,
2 x seed SE)). Never over an existing entry unless that entry can't fire (its `vs` isn't on the engine path).
    python3 swap_opens.py report.json paths.json real.json AUGID [--write]
"""
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
ut = cb.ut
rep, paths, real, aid = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), json.load(open(sys.argv[3])), sys.argv[4]
inv = {v: k for k, v in ut.KEY.items()}
OPENS = os.path.join(cb.ROOT, "web/src/data/augment-opens.json")
data = json.load(open(OPENS)); cur = data["augments"].setdefault(aid, {})
ok_items = {k: v for k, v in real.items() if v["did"] > -v["se"]}
name2key = {"Heartsteel": "heartsteel", "Warmogs": "warmogs", "Titanic": "titanic", "Bloodmail": "overlords_bloodmail", "Unending": "unending_despair", "Riftmaker": "riftmaker"}
okk = {name2key[n] for n in ok_items if n in name2key}
need = lambda s: max(1.0, 2 * s["se"])
base = lambda i: i - 220000 if i > 220000 else i - 120000 if i > 120000 else i
new = {}
for c, v in rep.items():
    p = paths[c]["ids"]; keys = paths[c]["keys"]
    ck = c.lower()
    old = cur.get(ck)
    if old and any(base(i) == base(old["vs"]) for i in p): continue  # a live entry stays
    sw = [s for s in v["swaps"] if s["swap"].split(">")[0] in okk and s["gain"] >= -need(s) and s["shift"] >= need(s)]
    if not sw: continue
    legs = [k for k in keys if k not in ("berserkers", "sorcerers", "plated", "mercurys", "swiftness", "boots_t1", "gluttonous")]
    # the team frame has every item bought (level 16), so it says nothing about timing: the first legendary (the
    # build's opener) is left alone, and the opened item takes the replaced item's later place
    sw = [s for s in sw if legs.index(s["swap"].split(">")[1]) > 0]
    if not sw: continue
    b = max(sw, key=lambda s: s["shift"]); it, vs = b["swap"].split(">")
    vs_id = p[keys.index(vs)]
    new[ck] = {"alts": [], "gain": round(b["gain"], 2), "item": inv[it], "none": round(b["none"], 2), "projected": True, "pull": True,
               "shift": round(b["shift"], 2), "slot": legs.index(vs) + 1, "vs": vs_id, "team5": True, "se": round(b["se"], 2)}
for c, e in sorted(new.items()): print(c, e)
if "--write" in sys.argv:
    cur.update(new)
    json.dump(data, open(OPENS, "w"), indent=0, sort_keys=True)
