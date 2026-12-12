#!/usr/bin/env python3
"""Practice Tool drills: short checks Nico can run in League's Practice Tool where the simulator and real games
disagree most, so the game's own stat sheet settles what the simulator has wrong (Nico 2026-12-10, idea 5).

What a drill can settle. The Practice Tool is Summoner's Rift with no Mayhem augments, and the game's local API
(Live Client Data) reports the champion's stat sheet (activePlayer.championStats), not damage dealt. So a drill checks
the simulator's inputs: what an item gives this champion at this level, kit conversions included (Jhin's passive on
bonus AD, Endless Hunger's haste from bonus AD, Rabadon's on other AP...). A match rules the item's stats out as the
cause of the gap (the miss is in its passive or the fight model); a miss is a modelling error to fix generically.

One session per champion, so one Practice Tool game covers all of that champion's items (Nico 2026-12-11: "order
for each champ by my games played. Make sure we don't miss anything"). The items, in order:
- unsure first, from the shared calibration (simulator/analysis/calibration.json): the champion's own worst-predicted
  option when it is an item (disagreements, why "worst"), then every item the calibration misses across champions
  (option_misses, why "miss") that the champion buys in 2%+ of its games, by how far off the simulator is;
- then the champion's other usual items (5%+ of its games, why "usual"), so nothing it builds goes unchecked;
at most 10, and only where the simulator's step is more than the item's own numbers added (a kit or item conversion,
a % boost, a stat from a passive: "formula"); a plain stat stick is settled by the game files (Nico 2026-12-11: "Are you
sure practice drills are necessary instead of using wiki/game files?"). Only what the Practice Tool can test: an item sold on Summoner's Rift (Data Dragon maps["11"]) whose stats
as bought are the ones the simulator holds, with no stacks or charges (Heartsteel, tear items, Mejai's, Rod of
Ages...: the game would show them empty). The desktop app orders the sessions by the owner's own games per champion.

Steps at level 18: the champion alone, then its two most-bought items the session doesn't test (context, so
conversions act on a real build), then each item in turn on top of the context (sell the last one, buy the next,
stand still a moment). Each item's verdict compares its step (its reading minus the context's) with the simulator's.
The Practice Tool is Summoner's Rift, so the expected sheets use Summoner's Rift's own numbers: data/rift (built by
tools/build_items.py --rift and build_champion_pool.py --rift: no Mayhem per-mode overrides, no Mayhem balance table)
and Summoner's Rift rules (no Mayhem bonus health or resists, 175% crit damage, 2.5 attack speed cap). The alone
step then checks the champion's own base stats too.

    python3 simulator/tools/practice_drills.py build [--out simulator/analysis/practice-drills.json] [--max-items 10]
    python3 simulator/tools/practice_drills.py grade READINGS.jsonl [...] [--out report.md] [--lock]

grade reads the app's Practice Tool readings (one JSON line each: champ, level, items, stats, as the desktop app's
practice/readings.jsonl writes them), finds each session's steps and prints the verdicts. --lock adds the items whose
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
# Summoner's Rift's own numbers (tools/build_items.py --rift, build_champion_pool.py --rift): no Mayhem per-mode
# overrides and no Mayhem balance table. The Practice Tool is Summoner's Rift (Nico 2026-12-11).
RIFT = os.path.join(DATA, "rift")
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
# A champion's usual items: bought in this share of its games or more (the first two are the session's context).
USUAL_PICK = 0.05
# An item the calibration misses across champions joins a champion's session from this share of its games (the 2%
# line the site uses for card swaps).
UNCERTAIN_PICK = 0.02
# Items per session at most (about 15 seconds each: sell, buy, stand still).
MAX_ITEMS = 10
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
            return f"the simulator holds {sk} {b:g} (stacks or a fight-state stand-in), {a:g} as bought"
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


def sheets(requests, sim, data=RIFT):
    """mayhem_sim --sheets under Practice Tool rules with Summoner's Rift data: one sheet (or {"error"}) per request."""
    if not requests:
        return []
    if not os.path.exists(os.path.join(data, "augments.json")):
        raise SystemExit(f"no Summoner's Rift data in {data}: run tools/build_items.py --rift and "
                         "tools/build_champion_pool.py --rift")
    rules = practice_rules_file()
    try:
        text = "".join(json.dumps(q) + "\n" for q in requests)
        out = subprocess.run([sim, "--rules", rules, "--game-data", os.path.abspath(data), "--sheets", "-"], input=text,
                             capture_output=True, text=True, cwd=SIM_DIR, check=True)
    finally:
        os.unlink(rules)
    return [json.loads(line) for line in out.stdout.splitlines()]


def uncertain(cal, items):
    """{item key: how far off in win-rate points} for items the calibration misses across champions (option_misses),
    and {champion: (item key, points)} for each champion's own worst-predicted option when it is an item."""
    across = {o["key"]: abs(o["miss_points"]) for o in cal.get("option_misses") or []
              if o.get("kind") == "item" and o.get("key") in items}
    own = {}
    for champ, row in (cal.get("disagreements") or {}).items():
        w = row.get("worst") or {}
        if w.get("kind") == "item" and w.get("key") in items:
            own[champ] = (w["key"], abs(w["real_points"] - w["predicted_points"]))
    return across, own


def bought(champions, items_by_id):
    """{champion: {item key: pick rate}} from the real builds (data/cn/builds, one-item rows)."""
    out = {}
    for c in champions:
        f = os.path.join(REPO, "data", "cn", "builds", f"{c['champion_id']}.json")
        if not os.path.exists(f):
            continue
        rates = {}
        for r in load(f).get("items", {}).get("other", []):
            its = r.get("items", [])
            k = items_by_id.get(its[0]) if len(its) == 1 else None
            if k:
                rates[k] = max(rates.get(k, 0.0), float(r.get("pick_rate") or 0.0))
        out[c["id"]] = rates
    return out


def moved(stat, a, b):
    kind, _ = STATS[stat]
    return abs(b - a) >= MOVES[kind]


def plan(champ, rates, across, own, why_not, items, settled, max_items):
    """One champion's session: (context item keys, [(item key, why, points)]), uncertain items first (max_items: at
    most this many, None for all)."""
    usual = sorted((k for k, r in rates.items() if r >= USUAL_PICK and not why_not.get(k, "?")
                    and items[k].get("slot") in ("legendary", "boots")), key=lambda k: -rates[k])
    picks = {}
    if champ in own:
        k, pts = own[champ]
        picks[k] = ("worst", pts)
    for k, pts in across.items():
        if rates.get(k, 0.0) >= UNCERTAIN_PICK and k not in picks:
            picks[k] = ("miss", pts)
    # the context: its two most-bought items the session doesn't test (an unsure item gets its own step)
    context = ([k for k in usual if k not in picks] + [k for k in usual if k in picks])[:2]
    for k in usual:
        picks.setdefault(k, ("usual", 0.0))
    out = [(k, why, round(pts, 2)) for k, (why, pts) in picks.items()
           if k not in context and not why_not.get(k) and (champ, k) not in settled
           and not set(items[k].get("groups") or ()) & {g for c in context for g in items[c].get("groups") or ()}]
    out.sort(key=lambda p: (p[1] == "usual", -p[2], -rates.get(p[0], 0.0)))
    return context, out[:max_items]


# Item stats (game files) -> the sheet stat they add to one for one.
FILE_STATS = {"attackDamage": "ad", "abilityPower": "ap", "maxHealth": "hp", "armor": "armor", "magicResist": "mr",
              "abilityHaste": "ah", "physicalLethality": "lethality", "lifeSteal": "lifesteal", "critChance": "crit",
              "resourceMax": "mana", "omnivamp": "omnivamp"}
# Game-wide formulas (attack speed ratio and cap, move speed soft caps, crit damage) that every real game's stat sheet
# already checks (tools/stat_check.py on the overlay's logs): never a reason for a drill on their own.
GAME_WIDE = {"attackSpeed", "moveSpeed", "critDamage"}


def beyond_files(item, ctx, full, checks):
    """The stats where the simulator's step for this item is more than the item's own numbers added (a kit or item
    conversion, a % boost, a stat from a passive): the only steps a reading can teach anything (Nico 2026-12-11: "Are
    you sure practice drills are necessary instead of using wiki/game files?"). The rest the game files settle."""
    stats = item.get("stats", {})
    out = []
    for s in checks:
        if s in GAME_WIDE:
            continue
        add = float(stats.get(FILE_STATS.get(s, ""), 0.0))
        if s == "critChance":
            add = min(1.0, ctx[s] + add) - ctx[s]
        if abs((full[s] - ctx[s]) - add) > 1e-3 * max(1.0, abs(add)):
            out.append(s)
    return out


def compact(doc, key):
    """The document indented, with each entry of doc[key] on one line (smaller, and a weekly diff stays readable)."""
    rows = doc[key]
    text = json.dumps(dict(doc, **{key: "@ROWS@"}), indent=1)
    body = "[\n" + ",\n".join("  " + json.dumps(r, separators=(",", ":")) for r in rows) + "\n ]" if rows else "[]"
    return text.replace('"@ROWS@"', body) + "\n"


def step_items(session, step):
    """The items a step's reading holds: none alone, the context, or the context plus the step's item."""
    if step["step"] == "alone":
        return []
    ctx = session["steps"][1]["items"]
    return ctx + [step["item"]["id"]] if step["step"] == "item" else ctx


def build(args):
    data = args.data
    items = load(os.path.join(data, "items.json"))["items"]
    champions = load(os.path.join(data, "champions.json"))["champions"]
    cal = load(args.calibration)
    dd = dd_items()
    items_by_id = {v["id"]: k for k, v in items.items() if v.get("id")}
    rates = bought(champions, items_by_id)
    why_not = {k: testable(k, v, dd) for k, v in items.items()}
    settled = {(c["champ"], c["item"]) for c in (load(SETTLED) if os.path.exists(SETTLED) else [])}
    across, own = uncertain(cal, items)
    skipped = {k: why_not[k] for k in sorted(set(across) | {k for k, _ in own.values()}) if why_not[k]}

    plans = []
    for c in champions:
        context, picks = plan(c["id"], rates.get(c["id"], {}), across, own, why_not, items, settled, None)
        if picks:
            plans.append((c, context, picks))
    req = []
    for c, context, picks in plans:
        req.append({"champ": c["id"], "level": LEVEL, "items": [], "augs": []})
        req.append({"champ": c["id"], "level": LEVEL, "items": context, "augs": []})
        req += [{"champ": c["id"], "level": LEVEL, "items": context + [k], "augs": []} for k, _, _ in picks]
    got = iter(sheets(req, args.sim, data))
    sessions = []
    for c, context, picks in plans:
        base, ctx = next(got), next(got)
        fulls = [next(got) for _ in picks]
        if "error" in base or "error" in ctx:
            print(f"  {c['id']}: simulator error {base.get('error') or ctx.get('error')}", file=sys.stderr)
            continue
        steps = [
            {"step": "alone", "items": [], "expect": {s: round(base[s], 4) for s in STATS if s in base}},
            {"step": "context", "items": [items[k]["id"] for k in context],
             "names": [items[k]["name"] for k in context], "expect": {s: round(ctx[s], 4) for s in STATS if s in ctx}},
        ]
        for (k, why, pts), full in zip(picks, fulls):
            if len(steps) - 2 >= args.max_items:
                break
            if "error" in full:  # can't be held with the context items (one of a kind): tested on other champions
                continue
            checks = [s for s in STATS if s in full and s in ctx and moved(s, ctx[s], full[s])]
            it = items[k]
            formula = beyond_files(it, ctx, full, checks)
            if not formula:
                continue  # the item's own numbers, added: the game files settle it, no reading needed (Nico 12-11)
            # its reading: the context items plus this one, at the session's level
            steps.append({"step": "item", "id": f"{c['id']}-{k}".lower(),
                          "item": {"key": k, "id": it["id"], "name": it["name"]}, "why": why, "off": pts,
                          "checks": checks, "formula": formula, "expect": {s: round(full[s], 4) for s in checks}})
        if len(steps) > 2:
            sessions.append({"id": c["id"].lower(), "champ": c["id"], "champName": c["name"],
                             "championId": int(c["champion_id"]), "level": LEVEL,
                             "off": max(s.get("off", 0.0) for s in steps), "steps": steps})
    sessions.sort(key=lambda s: (-s["off"], s["champName"]))
    doc = {
        "version": 2,
        "date": datetime.date.today().isoformat(),
        "patch": cal.get("patch"),
        "level": LEVEL,
        "tolerance": {s: list(v) for s, v in STATS.items()},
        "note": "Practice Tool sessions (simulator/tools/practice_drills.py), one per champion: at level 18 the "
                "champion alone, then with its two usual items (context), then each item in turn on top of those "
                "(sell the last, buy the next). Items the simulator and real games disagree on come first (why "
                "worst: the champion's worst-predicted option; miss: an item missed across champions), then its other "
                "usual items, each only where the simulator adds more than the item's own numbers (formula). expect = the simulator's stat sheet with Summoner's Rift data and rules (no Mayhem "
                "values at all); each item's step (its reading minus the context's) settles it.",
        "sessions": sessions,
        "skipped": [{"item": k, "why": v} for k, v in skipped.items()],
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(compact(doc, "sessions"))
    n = sum(len(x["steps"]) - 2 for x in sessions)
    unsure = sum(1 for x in sessions for st in x["steps"][2:] if st["why"] != "usual")
    print(f"{len(sessions)} sessions, {n} item steps ({unsure} for items the simulator is unsure of) -> {args.out}; "
          f"skipped {len(skipped)} unsure items:")
    for k, v in skipped.items():
        print(f"  {k}: {v}")
    return 0


IGNORED_ITEMS = {3340, 3363, 3364, 2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3513, 2052}


def own_items(ids):
    return sorted(int(i) for i in ids or [] if int(i) and int(i) not in IGNORED_ITEMS)


def past(stat, game, sim, scale):
    kind, tol = STATS[stat]
    return abs(game - sim) > (tol * max(abs(scale), 1.0) if kind == "rel" else tol)


def verdict(session, readings):
    """A session's state from the readings: which steps are read ("read", one bool per step), each item whose step
    and the context's are read ("items": {drill id, item, status "match" | "off", item_step {stat: [game, sim]}, off}),
    and the stats where the champion alone differs from the simulator ("alone_off", once read)."""
    steps = session["steps"]
    got = [None] * len(steps)
    for r in readings:
        if r.get("champ") != session["champ"] or not isinstance(r.get("stats"), dict):
            continue
        for n, st in enumerate(steps):
            if int(r.get("level") or 0) == session["level"] and own_items(r.get("items")) == sorted(step_items(session, st)):
                got[n] = r["stats"]  # the latest reading of a step wins
    out = {"session": session["id"], "champ": session["champ"], "read": [g is not None for g in got], "items": []}
    if got[0] is not None:
        out["alone_off"] = [s for s, e in steps[0]["expect"].items()
                            if s in STATS and s in got[0] and past(s, float(got[0][s]), e, float(got[0][s]))]
    ctx = got[1]
    if ctx is None:
        return out
    for st, g in zip(steps[2:], got[2:]):
        if g is None:
            continue
        step, off = {}, []
        for s in st["checks"]:
            if ctx.get(s) is None or g.get(s) is None:
                continue
            game, sim = float(g[s]) - float(ctx[s]), st["expect"][s] - steps[1]["expect"][s]
            step[s] = [round(game, 4), round(sim, 4)]
            if past(s, game, sim, float(g[s])):
                off.append(s)
        out["items"].append({"drill": st["id"], "item": st["item"]["key"], "status": "off" if off else "match",
                             "item_step": step, "off": off,
                             "game": {s: g[s] for s in STATS if s in g}})
    out["context_game"] = {s: ctx[s] for s in STATS if s in ctx}
    return out


def grade(args):
    drills = load(args.drills)
    readings = []
    for path in args.readings:
        with open(path, encoding="utf-8") as f:
            readings += [json.loads(line) for line in f if line.strip()]
    sessions = drills.get("sessions") or []
    states = [verdict(x, readings) for x in sessions]
    results = [dict(r, champ=st["champ"], alone_off=st.get("alone_off", [])) for st in states for r in st["items"]]
    total = sum(len(x["steps"]) - 2 for x in sessions)
    lines = ["# Practice Tool sessions", "",
             f"{len(readings)} readings; {len(results)} of {total} item steps read, "
             f"in {sum(1 for st in states if st['items'])} of {len(sessions)} sessions.", "",
             "| Champion + item | Verdict | Item's step, game vs simulator |", "|---|---|---|"]
    for r in results:
        cells = ", ".join(f"{s} {g:+g} vs {m:+g}" for s, (g, m) in r["item_step"].items())
        lines.append(f"| {r['champ']} + {r['item']} | {'stats match' if r['status'] == 'match' else 'OFF: ' + ', '.join(r['off'])} | {cells} |")
    alone = [(st["champ"], st["alone_off"]) for st in states if st.get("alone_off")]
    if alone:
        lines += ["", "Champion alone differs from the simulator (Summoner's Rift base stats): "
                  + "; ".join(f"{c} {', '.join(o)}" for c, o in alone)]
    report = "\n".join(lines) + "\n"
    print(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(report)
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump({"date": datetime.date.today().isoformat(), "results": results,
                       "alone_off": dict(alone)}, f, indent=1)
    if args.lock:
        cases = load(SETTLED) if os.path.exists(SETTLED) else []
        have = {c["id"] for c in cases}
        by_id = {st["id"]: (x, st) for x in sessions for st in x["steps"][2:]}
        for r in results:
            if r["status"] != "match" or r["drill"] in have:
                continue
            x, st = by_id[r["drill"]]
            cases.append({
                "id": r["drill"], "champ": x["champ"], "item": st["item"]["key"], "level": x["level"],
                "objects": {"champions": [x["champ"]], "items": [st["item"]["key"]]},
                "context": item_keys(x["steps"][1]["items"]), "context_names": list(x["steps"][1].get("names", [])),
                "game_step": {s: v[0] for s, v in r["item_step"].items()},
                "date": datetime.date.today().isoformat(), "patch": drills.get("patch"),
            })
            have.add(r["drill"])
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
    b.add_argument("--max-items", type=int, default=MAX_ITEMS, help="items per champion's session at most")
    b.add_argument("--data", default=RIFT, help="Summoner's Rift game data (tools/build_items.py --rift)")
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
