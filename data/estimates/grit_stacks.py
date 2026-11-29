"""Outlaw's Grit stacks each kit holds (Nico 2026-11-29, decision card: "Scale by stacks the kit holds").
Outlaw's Grit: each dash or blink gives a stack of bonus Armor and Magic Resist for 15 seconds, up to 5 stacks (wiki,
data/wiki/mayhem_augments.json). A kit holds about 15 x casts / cooldown stacks from each of its dash and blink
abilities, summed and capped at 5. Dashes and blinks come from the simulator's kit parse (simulator/data/champions.json:
ability geometry move dash or blink, its cooldown at max rank and casts per cooldown, e.g. Riven's Broken Wings 3).
The engine scales every Outlaw's Grit pair by stacks / 5 (RULES.gritStacks). A champion whose passive dashes (wiki
data/wiki/ability_tags.json: passive tagged dash or blink, no cooldown, e.g. Kalista, Samira) is left out: its pairs
stay as they are. Summoner Flash (a blink every 300 s, 0.05 stacks) is not counted.
    python3 data/estimates/grit_stacks.py   ->  web/src/data/grit-stacks.json
"""
import json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DURATION, CAP = 15.0, 5
key = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
tags = {key(c): k for c, k in json.load(open(os.path.join(ROOT, "data/wiki/ability_tags.json"))).items()}
sim = json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))
champs = sim.get("champions", sim)
champs = champs if isinstance(champs, list) else list(champs.values())
out, passive = {}, []
for ch in sorted(champs, key=lambda c: c["name"]):
    k = key(ch["name"])
    kit = tags.get(k, {})
    if any(s in ("I", "P") and isinstance(a, dict) and set(a.get("tags") or []) & {"dash", "blink"} for s, a in kit.items()):
        passive.append(ch["name"]); continue
    moves = []
    for a in ch.get("abilities", []):
        g = a.get("geometry") if isinstance(a.get("geometry"), dict) else {}
        if g.get("move") not in ("dash", "blink") or not a.get("cooldown"): continue
        casts = a.get("casts") or 1
        moves.append({"slot": a["slot"], "move": g["move"], "cd": a["cooldown"], "casts": casts, "stacks": round(min(CAP, DURATION * casts / a["cooldown"]), 2)})
    out[k] = {"stacks": round(min(CAP, sum(m["stacks"] for m in moves)), 2), "moves": moves}
dest = os.path.join(ROOT, "web/src/data/grit-stacks.json")
json.dump({"about": "Outlaw's Grit stacks each kit holds: min(5, sum of 15 x casts / cooldown over its dashes and blinks, simulator kit "
           "parse); the engine scales Outlaw's Grit pairs by stacks / 5 (Nico 2026-11-29). Made by data/estimates/grit_stacks.py. "
           "Champions whose passive dashes are left out (pairs unchanged).", "passive": passive, "champions": out}, open(dest, "w"), indent=1)
print(len(out), "champions;", len(passive), "passive dashers left out:", ", ".join(passive))
