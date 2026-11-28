"""Put the live patch's ARAM: Mayhem champion modifiers from Riot's patch notes into data/wiki/mayhem_modifiers.json
(and modifiers.js) where the wiki doesn't show them yet.

On patch day the notes (data/official/patch_notes.json, added by data/official/patch_notes.py) carry the new values
("Damage Taken: 110% => 105%") hours before the wiki's tables are edited, and these values are set by Riot's servers,
so no client file has them (on 26.23 none were on the test server either). Run after champions/build_modifiers.py
(the wiki read): the last RECENT patches' notes are applied oldest first, a value only where the wiki still differs, and each one applied
is listed under "from_notes" so the next wiki read (which rewrites the file) replaces it.

Usage: python3 champions/apply_mayhem_notes.py [16.24]   (default: the site's live patch)"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MODS = os.path.join(ROOT, "data", "wiki", "mayhem_modifiers.json")
NOTES = os.path.join(ROOT, "data", "official", "patch_notes.json")
# Notes label -> (modifier key, kind): "mult" = a multiplier shown as 105% (stored as +0.05), "pct" = a flat percent
# (Tenacity 10% -> 0.1), "flat" = points (ability haste).
LABELS = {
    "damage dealt": ("damage_dealt", "mult"),
    "damage taken": ("damage_taken", "mult"),
    "damage received": ("damage_taken", "mult"),
    "healing": ("healing", "mult"),
    "healing done": ("healing", "mult"),
    "shielding": ("shielding", "mult"),
    "shielding done": ("shielding", "mult"),
    "shield modifier": ("shielding", "mult"),
    "tenacity": ("tenacity", "pct"),
    "total attack speed": ("attack_speed", "pct"),
    "total attack speed increase": ("attack_speed", "pct"),
    "energy regen": ("energy_regen", "mult"),
    "energy regeneration": ("energy_regen", "mult"),
    "ability haste": ("ability_haste", "flat"),
}
# The wiki can lag the notes for days (26.23: Yasuo's removed attack speed still listed on 2026-11-28, ten days on),
# and every wiki read rewrites the file, so the last RECENT patches' notes are applied, newest last.
RECENT = 3
LINE = re.compile(r"^([^:]+):\s*([-+]?\d+(?:\.\d+)?)\s*(%?)\s*(?:⇒|=>|→|->)\s*([-+]?\d+(?:\.\d+)?)\s*(%?)\s*$")
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def new_value(line):
    """("damage_taken", 0.05) for "Damage Taken: 110% => 105%"; None for kit lines (W Cooldown...)."""
    m = LINE.match(line.strip())
    if not m or m.group(1).strip().lower() not in LABELS:
        return None
    key, kind = LABELS[m.group(1).strip().lower()]
    to = float(m.group(4))
    v = to / 100 - 1 if kind == "mult" else to / 100 if kind == "pct" else to
    return key, round(v, 4)


def main():
    live = sys.argv[1] if len(sys.argv) > 1 else json.load(open(os.path.join(ROOT, "web", "public", "assets", "manifest.json")))["patch"]
    live = ".".join(live.split(".")[:2])
    vkey = lambda v: tuple(int(x) for x in v.split("."))
    notes = sorted((p for p in json.load(open(NOTES, encoding="utf-8"))["patches"] if vkey(p["gameVersion"]) <= vkey(live)),
                   key=lambda p: vkey(p["gameVersion"]))[-RECENT:]
    if not notes or notes[-1]["gameVersion"] != live:
        print(f"no Mayhem notes for {live} yet; applying the {len(notes)} patches before it")
    data = json.load(open(MODS, encoding="utf-8"))
    tags = json.load(open(os.path.join(HERE, "tags.json")))["champions"]
    by_name = {norm(t["name"]): alias for alias, t in tags.items()}
    applied, unknown = [], []
    for c in (c for entry in notes for c in entry.get("champions", [])):  # oldest first, so the newest value wins
        alias = by_name.get(norm(c["name"]))
        if not alias:
            unknown.append(c["name"])
            continue
        for line in c.get("changes", []):
            nv = new_value(line)
            if not nv:
                continue
            key, v = nv
            e = data["champions"].setdefault(alias, {"aram": {}, "mayhem": {}, "source": "patch notes"})
            if abs(e["mayhem"].get(key, 0) - v) > 1e-9:
                applied = [x for x in applied if not x.startswith(f"{alias} {key} ")]
                if v:
                    e["mayhem"][key] = v
                else:
                    e["mayhem"].pop(key, None)
                applied.append(f"{alias} {key} {v}")
    data["from_notes"] = {"patch": live, "applied": applied} if applied else None
    if data["from_notes"] is None:
        data.pop("from_notes")
    with open(MODS, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    with open(os.path.join(HERE, "modifiers.js"), "w") as f:
        f.write("window.CHAMPS_MODIFIERS = " + json.dumps({a: e["mayhem"] for a, e in data["champions"].items() if e["mayhem"]},
                                                         separators=(",", ":")) + ";\n")
    print(f"{live}: {len(applied)} modifier values from the notes where the wiki differed{'; unknown names ' + str(unknown) if unknown else ''}")
    for a in applied:
        print("  ", a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
