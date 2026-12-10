#!/usr/bin/env python3
"""Practice Tool drills: short checks Nico can run in League's Practice Tool where the simulator and real games
disagree most, so the game's own stat sheet settles what the simulator has wrong (Nico 2026-12-10, idea 5).

What a drill can settle. The Practice Tool is Summoner's Rift with no Mayhem augments, and the game's local API
(Live Client Data) reports the champion's stat sheet (activePlayer.championStats), not damage dealt. So a drill checks
the simulator's inputs: what an item gives this champion at this level, kit conversions included (Jhin's passive on
bonus AD, Endless Hunger's haste from bonus AD, Rabadon's on other AP...). A match rules the item's stats out as the
cause of the gap (the miss is in its passive or the fight model); a miss is a modelling error to fix generically.

Picked from the shared calibration (simulator/analysis/calibration.json): each champion's worst-predicted option
(disagreements) and the items whose misses gather across champions (option_misses), items only, ranked by how far off
the simulator is. Only what the Practice Tool can test: an item sold on Summoner's Rift (Data Dragon maps["11"]) whose
Summoner's Rift stats are the ones the simulator plays (no Mayhem-only value), with no stacks or charges the sheet
holds at fight values (Heartsteel, tear items, Mejai's, Rod of Ages...): the game would show them empty.

Each drill is three readings at level 18: no items (the champion alone), the champion's two most-bought items
(context, so conversions act on a real build), then those plus the drill's item. The verdict compares the item's step
(third minus second reading) with the simulator's, so whatever Summoner's Rift and Mayhem do differently to the
champion alone (Mayhem's bonus health and resists, champion mode values) cancels out; the first reading shows those.
Expected sheets come from mayhem_sim --sheets with Practice Tool rules (no Mayhem bonus health or resists, 175% crit
damage, 2.5 attack speed cap).

    python3 simulator/tools/practice_drills.py build [--out simulator/analysis/practice-drills.json] [--top 12]
    python3 simulator/tools/practice_drills.py grade READINGS.jsonl [...] [--out report.md] [--lock]

grade reads the app's Practice Tool readings (one JSON line each: champ, level, items, stats, as the desktop app's
practice/readings.jsonl writes them), finds each drill's steps and prints the verdicts. --lock adds the drills whose
step matched to tests/simulator/practice_settled.json (source "game" in the verified-interactions registry), so the
simulator can't drift from them; the drills that missed go in the report for "Make the simulator match real games".
Prints and writes aggregates per drill only.
"""
import argparse
import datetime
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SIM_DIR = os.path.abspath(os.path.join(HERE, ".."))
REPO = os.path.abspath(os.path.join(SIM_DIR, ".."))
DATA = os.path.join(SIM_DIR, "data")
DEFAULT_OUT = os.path.join(SIM_DIR, "analysis", "practice-drills.json")
SETTLED = os.path.join(REPO, "tests", "simulator", "practice_settled.json")

LEVEL = 18
# Live Client Data stat -> (kind, tolerance). rel: share of the game's value; abs: in the stat's own unit.
STATS = {
    "attackDamage": ("rel", 0.02), "abilityPower": ("rel", 0.02), "attackSpeed": ("rel", 0.02),
    "critChance": ("abs", 0.01), "critDamage": ("rel", 0.02), "maxHealth": ("rel", 0.02), "armor": ("rel", 0.02),
    "magicResist": ("rel", 0.02), "abilityHaste": ("abs", 1.0), "physicalLethality": ("abs", 1.0),
    "lifeSteal": ("abs", 0.01), "omnivamp": ("abs", 0.01), "moveSpeed": ("rel", 0.02), "resourceMax": ("rel", 0.02),
}
# The smallest step that counts as the item changing a stat (below it the stat isn't part of the drill's check).
MOVES = {"rel": 0.5, "abs": 0.005}
# Practice Tool (Summoner's Rift) values for the Mayhem-only rules that reach the stat sheet.
PRACTICE_RULES = {
    "mayhem_health_melee": 0, "mayhem_health_ranged": 0, "mayhem_resists_melee": 0, "mayhem_resists_ranged": 0,
    "base_crit_multiplier": 1.75, "attack_speed_cap": 2.5,
}
# Data Dragon stat names -> the simulator's item stats, to tell a Mayhem-only value from Summoner's Rift's.
DD_STATS = {
    "FlatPhysicalDamageMod": "ad", "FlatMagicDamageMod": "ap", "FlatHPPoolMod": "hp", "FlatArmorMod": "armor",
    "FlatSpellBlockMod": "mr", "PercentAttackSpeedMod": "as", "FlatCritChanceMod": "crit",
    "PercentLifeStealMod": "lifesteal", "FlatMPPoolMod": "mana",
}
# Item text that means a stat grows with stacks, charges or time (the Practice Tool shows it empty or partial).
STACK_TEXT = re.compile(r"permanently|mana charge|\bstacks?\b|max(imum)? \d+ stacks|every \d+ (seconds|minutes)", re.I)
STACK_EFFECT = re.compile(r"stack|timed_|charge")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dd_items():
    """Data Dragon's item list (the newest patch folder the site ships): {id: item}."""
    dirs = sorted(glob.glob(os.path.join(REPO, "web", "public", "assets", "dd", "*", "data", "en_US", "item.json")),
                  key=lambda p: [int(x) for x in re.findall(r"\d+", p.split(os.sep)[-4])])
    if not dirs:
        raise SystemExit("no Data Dragon item.json under web/public/assets/dd")
    return {int(k): v for k, v in load(dirs[-1])["data"].items()}


def testable(key, item, dd):
    """None if the Practice Tool can check this item, else why not."""
    d = dd.get(item.get("id"))
    if not d or not d.get("maps", {}).get("11") or not d.get("gold", {}).get("purchasable", False):
        return "not sold on Summoner's Rift"
    if d.get("requiredChampion") or d.get("requiredAlly"):
        return "one champion only"
    for dk, sk in DD_STATS.items():
        a, b = float(d.get("stats", {}).get(dk, 0)), float(item.get("stats", {}).get(sk, 0))
        if abs(a - b) > 1e-6 * max(1.0, abs(a)):
            return f"Mayhem plays a different {sk} ({b:g} vs {a:g} on Summoner's Rift)"
    text = (d.get("description") or "") + " " + (d.get("plaintext") or "")
    if any(STACK_EFFECT.search(e) for e in item.get("effects", {})) or STACK_TEXT.search(text):
        return "its stats grow with stacks or charges"
    return None


def practice_rules_file():
    """A copy of the rules file with the Practice Tool's values for the Mayhem-only rules, next to the data files the
    simulator loads with it (deleted by the caller)."""
    rules = load(os.path.join(DATA, "mayhem_rules.json"))
    for k, v in PRACTICE_RULES.items():
        if k not in rules["rules"]:
            raise SystemExit(f"rule {k} is gone from mayhem_rules.json: update PRACTICE_RULES")
        rules["rules"][k]["value"] = v
    fd, path = tempfile.mkstemp(suffix=".json", prefix=".practice-rules-", dir=DATA)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(rules, f)
    return path


def sheets(requests, sim):
    """mayhem_sim --sheets under Practice Tool rules: one sheet (or {"error"}) per request."""
    if not requests:
        return []
    rules = practice_rules_file()
    try:
        text = "".join(json.dumps(q) + "\n" for q in requests)
        out = subprocess.run([sim, "--rules", rules, "--sheets", "-"], input=text,
                             capture_output=True, text=True, cwd=SIM_DIR, check=True)
    finally:
        os.unlink(rules)
    return [json.loads(line) for line in out.stdout.splitlines()]


def candidates(cal, items):
    """(item key, champion or None, how far off in win-rate points), worst first, items only."""
    out = []
    for champ, row in (cal.get("disagreements") or {}).items():
        w = row.get("worst") or {}
        if w.get("kind") == "item" and w.get("key") in items:
            out.append((w["key"], champ, abs(w["real_points"] - w["predicted_points"])))
    for o in cal.get("option_misses") or []:
        if o.get("kind") == "item" and o.get("key") in items:
            out.append((o["key"], None, abs(o["miss_points"])))
    out.sort(key=lambda c: -c[2])
    return out


def buyers(champions, items_by_id):
    """{item key: [(games, champion), ...] most first} and {champion: [item keys, most bought first]}, from the real
    builds (data/cn/builds)."""
    by_item, by_champ = {}, {}
    for c in champions:
        f = os.path.join(REPO, "data", "cn", "builds", f"{c['champion_id']}.json")
        if not os.path.exists(f):
            continue
        rows = load(f).get("items", {}).get("other", [])
        own = []
        for r in sorted(rows, key=lambda r: -r.get("games", 0)):
            for i in r.get("items", []):
                k = items_by_id.get(i)
                if k and k not in own:
                    own.append(k)
                    by_item.setdefault(k, []).append((r.get("games", 0), c["id"]))
        by_champ[c["id"]] = own
    for v in by_item.values():
        v.sort(reverse=True)
    return by_item, by_champ


def moved(stat, a, b):
    kind, _ = STATS[stat]
    return abs(b - a) >= MOVES[kind]


def build(args):
    items = load(os.path.join(DATA, "items.json"))["items"]
    champions = load(os.path.join(DATA, "champions.json"))["champions"]
    champ_ids = {c["id"] for c in champions}
    names = {c["id"]: c["name"] for c in champions}
    cal = load(args.calibration)
    dd = dd_items()
    items_by_id = {v["id"]: k for k, v in items.items() if v.get("id")}
    by_item, by_champ = buyers(champions, items_by_id)
    why_not = {k: testable(k, v, dd) for k, v in items.items()}
    settled = {(c["champ"], c["item"]) for c in (load(SETTLED) if os.path.exists(SETTLED) else [])}

    picked, skipped, seen = [], {}, set()
    cands = candidates(cal, items)
    # first one drill per item (more items covered), then a second champion for the worst ones
    for once in (True, False):
        for key, champ, off in cands:
            if len(picked) >= args.top:
                break
            if why_not[key]:
                skipped.setdefault(key, why_not[key])
                continue
            if once and any(p["item"] == key for p in picked):
                continue
            # an item missed across champions: its biggest buyer not already drilled with it
            choices = [champ] if champ else [c for _, c in by_item.get(key, [])]
            who = next((c for c in choices if c in champ_ids and (c, key) not in seen and (c, key) not in settled),
                       None)
            if not who:
                continue
            context = [k for k in by_champ.get(who, []) if k != key and not why_not.get(k, "?")
                       and items[k].get("slot") in ("legendary", "boots")][:2]
            picked.append({"champ": who, "item": key, "context": context, "off": round(off, 2)})
            seen.add((who, key))
    picked.sort(key=lambda p: -p["off"])

    req = []
    for d in picked:
        for its in ([], d["context"], d["context"] + [d["item"]]):
            req.append({"champ": d["champ"], "level": LEVEL, "items": its, "augs": []})
    got = sheets(req, args.sim)
    drills = []
    for n, d in enumerate(picked):
        base, ctx, full = got[3 * n:3 * n + 3]
        if any("error" in s for s in (base, ctx, full)):
            skipped.setdefault(d["item"], "simulator error: " + next(s["error"] for s in (base, ctx, full) if "error" in s))
            continue
        checks = [s for s in STATS if s in full and moved(s, ctx[s], full[s])]
        if not checks:
            skipped.setdefault(d["item"], f"changes no stat the game reports on {d['champ']}")
            continue
        it = items[d["item"]]
        drills.append({
            "id": f"{d['champ']}-{d['item']}".lower(),
            "champ": d["champ"], "champName": names.get(d["champ"], d["champ"]),
            "item": {"key": d["item"], "id": it["id"], "name": it["name"]},
            "rank": len(drills) + 1,
            "checks": checks,
            "steps": [
                {"step": "alone", "level": LEVEL, "items": [],
                 "expect": {s: round(base[s], 4) for s in STATS if s in base}},
                {"step": "context", "level": LEVEL, "items": [items[k]["id"] for k in d["context"]],
                 "names": [items[k]["name"] for k in d["context"]],
                 "expect": {s: round(ctx[s], 4) for s in STATS if s in ctx}},
                {"step": "with item", "level": LEVEL, "items": [items[k]["id"] for k in d["context"] + [d["item"]]],
                 "names": [items[k]["name"] for k in d["context"] + [d["item"]]],
                 "expect": {s: round(full[s], 4) for s in STATS if s in full}},
            ],
        })
    doc = {
        "version": 1,
        "date": datetime.date.today().isoformat(),
        "patch": cal.get("patch"),
        "level": LEVEL,
        "tolerance": {s: list(v) for s, v in STATS.items()},
        "note": "Practice Tool drills (simulator/tools/practice_drills.py): items where the simulator and real games "
                "disagree most that the Practice Tool can test. Each drill: three readings at level 18 (alone, the "
                "champion's usual items, then with the drill's item); expect = the simulator's stat sheet under "
                "Practice Tool rules. The item's step (third minus second) settles it.",
        "drills": drills,
        "skipped": [{"item": k, "why": v} for k, v in skipped.items()],
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")
    print(f"{len(drills)} drills -> {args.out}; skipped {len(skipped)} items:")
    for k, v in skipped.items():
        print(f"  {k}: {v}")
    return 0


IGNORED_ITEMS = {3340, 3363, 3364, 2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3513, 2052}


def own_items(ids):
    return sorted(int(i) for i in ids or [] if int(i) and int(i) not in IGNORED_ITEMS)


def verdict(drill, readings):
    """A drill's verdict from the readings, or None while a step is missing.
    {drill, champ, item, status "match" | "off", steps: {step: game sheet}, item_step: {stat: [game, sim]}, off: [...]}"""
    got = {}
    for r in readings:
        if r.get("champ") != drill["champ"] or not isinstance(r.get("stats"), dict):
            continue
        for st in drill["steps"]:
            if int(r.get("level") or 0) == st["level"] and own_items(r.get("items")) == sorted(st["items"]):
                got[st["step"]] = r["stats"]  # the latest reading of a step wins
    if len(got) < len(drill["steps"]):
        return None
    ctx, full = drill["steps"][1], drill["steps"][2]
    step, off = {}, []
    for s in drill["checks"]:
        g0, g1 = got[ctx["step"]].get(s), got[full["step"]].get(s)
        if g0 is None or g1 is None:
            continue
        game, sim = float(g1) - float(g0), full["expect"][s] - ctx["expect"][s]
        kind, tol = STATS[s]
        allow = tol * max(abs(float(g1)), 1.0) if kind == "rel" else tol
        step[s] = [round(game, 4), round(sim, 4)]
        if abs(game - sim) > allow:
            off.append(s)
    alone = {s: [float(got["alone"][s]), drill["steps"][0]["expect"][s]] for s in drill["steps"][0]["expect"]
             if s in got["alone"]}
    return {"drill": drill["id"], "champ": drill["champ"], "item": drill["item"]["key"],
            "status": "off" if off else "match", "item_step": step, "off": off,
            "alone_off": [s for s, (g, e) in alone.items() if s in STATS and abs(g - e) > (
                STATS[s][1] * max(abs(g), 1.0) if STATS[s][0] == "rel" else STATS[s][1])],
            "game": {k: {s: got[k][s] for s in STATS if s in got[k]} for k in got}}


def grade(args):
    drills = load(args.drills)
    readings = []
    for path in args.readings:
        with open(path, encoding="utf-8") as f:
            readings += [json.loads(line) for line in f if line.strip()]
    results = [v for v in (verdict(d, readings) for d in drills["drills"]) if v]
    lines = ["# Practice Tool drills", "",
             f"{len(readings)} readings; {len(results)} of {len(drills['drills'])} drills complete.", "",
             "| Drill | Verdict | Item's step, game vs simulator |", "|---|---|---|"]
    for r in results:
        cells = ", ".join(f"{s} {g:+g} vs {m:+g}" for s, (g, m) in r["item_step"].items())
        lines.append(f"| {r['champ']} + {r['item']} | {'stats match' if r['status'] == 'match' else 'OFF: ' + ', '.join(r['off'])} | {cells} |")
    report = "\n".join(lines) + "\n"
    print(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(report)
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump({"date": datetime.date.today().isoformat(), "results": results}, f, indent=1)
    if args.lock:
        cases = load(SETTLED) if os.path.exists(SETTLED) else []
        have = {c["id"] for c in cases}
        by_id = {d["id"]: d for d in drills["drills"]}
        for r in results:
            if r["status"] != "match" or r["drill"] in have:
                continue
            d = by_id[r["drill"]]
            ctx = list(d["steps"][1].get("names", []))
            cases.append({
                "id": r["drill"], "champ": d["champ"], "item": d["item"]["key"], "level": d["steps"][2]["level"],
                "objects": {"champions": [d["champ"]], "items": [d["item"]["key"]]},
                "context": [k for k in item_keys(d["steps"][1]["items"])], "context_names": ctx,
                "game_step": {s: v[0] for s, v in r["item_step"].items()},
                "date": datetime.date.today().isoformat(), "patch": drills.get("patch"),
            })
        with open(SETTLED, "w", encoding="utf-8") as f:
            json.dump(cases, f, indent=1)
            f.write("\n")
        print(f"{len(cases)} settled drills in {SETTLED}")
        if cases:
            register()
    return 0


REGISTRY = os.path.join(REPO, "tests", "simulator", "verified_interactions.json")
REGISTRY_ID = "practice_tool_sheets"


def register():
    """The settled drills' entry in the verified-interactions registry (source "game"), added once."""
    reg = load(REGISTRY)
    if any(r["id"] == REGISTRY_ID for r in reg["interactions"]):
        return
    reg["interactions"].append({
        "id": REGISTRY_ID,
        "cases_file": "tests/simulator/practice_settled.json",
        "claim": "What an item adds to a champion's stat sheet at level 18 on top of the champion's usual items "
                 "(kit conversions included), as the simulator plays it",
        "source": "game",
        "evidence": "Nico's Practice Tool drills (simulator/tools/practice_drills.py): the game's own stat sheet "
                    "(Live Client Data) read by the desktop app, item step within tolerance of the simulator's under "
                    "Practice Tool rules",
        "test": "tests/simulator/test_practice_drills.py::test_practice_settled",
    })
    entry = reg["interactions"][-1]
    # appended as one line before the list's end, so the rest of the file stays as it is
    with open(REGISTRY, encoding="utf-8") as f:
        text = f.read().rstrip()
    assert text.endswith("]\n}"), "unexpected end of verified_interactions.json"
    head = text[: -len("]\n}")].rstrip()
    text = f"{head},\n  {json.dumps(entry, ensure_ascii=False)}\n ]\n}}\n"
    json.loads(text)
    with open(REGISTRY, "w", encoding="utf-8") as f:
        f.write(text)


def item_keys(ids):
    items = load(os.path.join(DATA, "items.json"))["items"]
    by_id = {v["id"]: k for k, v in items.items() if v.get("id")}
    return [by_id[i] for i in ids]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="pick the drills and their expected stat sheets")
    b.add_argument("--out", default=DEFAULT_OUT)
    b.add_argument("--top", type=int, default=12, help="drills to keep (the app shows the first ones you can play)")
    b.add_argument("--calibration", default=os.path.join(SIM_DIR, "analysis", "calibration.json"))
    b.add_argument("--sim", default=os.path.join(SIM_DIR, "mayhem_sim"))
    g = sub.add_parser("grade", help="verdicts from the app's Practice Tool readings")
    g.add_argument("readings", nargs="+")
    g.add_argument("--drills", default=DEFAULT_OUT)
    g.add_argument("--out", help="also write the report here (Markdown)")
    g.add_argument("--json-out", help="also write the verdicts here (JSON)")
    g.add_argument("--lock", action="store_true", help="add matched drills to tests/simulator/practice_settled.json")
    args = ap.parse_args()
    return build(args) if args.cmd == "build" else grade(args)


if __name__ == "__main__":
    sys.exit(main())
