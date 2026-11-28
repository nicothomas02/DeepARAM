#!/usr/bin/env python3
"""All-champion sanity audit of what the site and both apps show (deep review, Nico 2026-11-28).

Reads the live overlay feed (the same per-champion builds, starts, skills, spells, augments and swaps the champion
pages and apps use) and checks every champion against the game data and AramHex's real games. Prints a findings
table and writes champion_audit.json. Findings are leads to look at, not verdicts: an odd-looking item can be right.

Checks:
  path      the card's path (core + full) has 6 distinct items, at most one pair of boots, and no two items from one unique group
  thin      a path, slot-option or situational item the champion's players buy in under THIN of its games (16.22+16.23)
  damage    an AP-only item on a champion whose players deal under 20% magic damage, or an AD-only one on a champion
            over 80% magic (typeShare), unless its players buy it in at least 2% of games
  start     starting items cost more than 1,400 gold (Mayhem's starting gold)
  skills    the skill order isn't a permutation of Q, W, E (or Q, W, E, R when R has as many ranks as Q: Udyr)
  spells    two distinct summoner spells
  pool      a shown augment with under POOL_GAMES games on the champion in the last two patches
  swaps     an augment's item swap to an item its players never buy
  mana      a mana item (Tear line, Seraph's, Fimbulwinter...) shown to a champion without mana
  ranged    a ranged-only item (Runaan's Hurricane) shown to a melee champion (not Kayle, Jayce, Nidalee: ranged forms)

Usage: python3 data/checks/champion_audit.py [overlay.json]   (default: fetch https://deeparam.com/data/overlay.json)
"""

import glob
import json
import os
import sys
import urllib.request
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "champion_audit.json")
PATCHES = ["16.22", "16.23"]
THIN = 0.01
POOL_GAMES = 200
START_GOLD = 1400
RANGED_ONLY = {3085}  # Runaan's Hurricane


# Same as web/src/lib/engine/build-engine.ts TRANSFORMED_FROM (transformed item -> the item it turns from).
TRANSFORMED_FROM = {3040: 3003, 3042: 3004, 3121: 3119, 2530: 2526, 3160: 3154}

def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def base(i):
    return i % 10000 if i and i > 100000 else i


def main():
    if len(sys.argv) > 1:
        ov = load(sys.argv[1])
    else:
        with urllib.request.urlopen("https://deeparam.com/data/overlay.json", timeout=60) as r:
            ov = json.load(r)
    dd = sorted(glob.glob(os.path.join(REPO, "web", "public", "assets", "dd", "*", "data", "en_US", "item.json")))[-1]
    items = {int(k): v for k, v in load(dd)["data"].items()}
    gold = lambda i: (items.get(i) or items.get(base(i)) or {}).get("gold", {}).get("total", 0)
    stats = lambda i: set((items.get(base(i)) or {}).get("stats", {}))
    ap_only = lambda i: "FlatMagicDamageMod" in stats(i) and "FlatPhysicalDamageMod" not in stats(i)
    ad_only = lambda i: "FlatPhysicalDamageMod" in stats(i) and "FlatMagicDamageMod" not in stats(i)
    limits = load(os.path.join(REPO, "web", "src", "data", "item-limits.json"))
    groups = [(g["group"], {base(i) for i in g["items"]}) for g in limits if g.get("max", 1) == 1]
    boots = next(s for n, s in groups if n == "Boots")
    names = {int(v): k for k, v in load(os.path.join(REPO, "web", "src", "data", "champion-ids.json")).items()}
    alias_id = {v: k for k, v in names.items()}
    games, buys, aug = defaultdict(int), defaultdict(lambda: defaultdict(int)), defaultdict(lambda: defaultdict(int))
    for p in PATCHES:
        d = os.path.join(REPO, "data", "aramhex", "patches", p)
        if os.path.exists(os.path.join(d, "items.json")):
            for ch, v in load(os.path.join(d, "items.json")).items():
                games[ch] += v["all"][0]
                for i, (g, _) in v["items"].items():
                    buys[ch][base(int(i))] += g
        if os.path.exists(os.path.join(d, "augments.json")):
            for ch, a in load(os.path.join(d, "augments.json")).items():
                for x, (g, _) in a.items():
                    aug[ch][int(x)] += g

    champs_dd = load(os.path.join(os.path.dirname(dd), "champion.json"))["data"]
    manaless = {k for k, v in champs_dd.items() if v.get("partype") != "Mana"}
    # Wiki: Kayle "Level 6 - Arisen: becomes ranged" (525), Jayce "Cannon Stance ... becoming ranged with 500 attack
    # range", Nidalee "Human Form: gaining ranged attacks with 525 range". Data Dragon lists only their melee range.
    TURNS_RANGED = {"Kayle", "Jayce", "Nidalee"}
    melee = {k: v["stats"]["attackrange"] <= 300 and k not in TURNS_RANGED for k, v in champs_dd.items()}
    # Data Dragon max ranks: R levels like a basic ability when its maxrank is at least Q's (Udyr: 6 ranks each).
    r_basic = set()
    for k in champs_dd:
        f = os.path.join(os.path.dirname(dd), "champion", k + ".json")
        if os.path.exists(f):
            sp = load(f)["data"][k]["spells"]
            if len(sp) == 4 and sp[3]["maxrank"] >= sp[0]["maxrank"]:
                r_basic.add(k)
    kinds = {}
    try:
        with urllib.request.urlopen("https://deeparam.com/data/damage-types.json", timeout=60) as r:
            kinds = json.load(r)["items"]
    except OSError:
        pass
    findings = []

    def add(ch, check, what):
        findings.append({"champion": ch, "check": check, "what": what})

    for c in ov["champions"]:
        ch = c["id"]
        key = ch if ch in games else str(alias_id.get(ch, ch))
        n = games.get(key, 0)
        # A transformed item (Seraph's, Muramana, Fimbulwinter, Diadem of Songs, Feral Flare) never shows in
        # end-of-game items as itself: its buys are the source item's (engine TRANSFORMED_FROM). Diadem of Songs
        # read 0% on every champion for this reason, not a gap in the source data.
        share = lambda i: (buys[key].get(base(i), 0) + buys[key].get(TRANSFORMED_FROM.get(base(i), -1), 0)) / n if n else None
        nm = lambda it: it.get("name", "?")
        path = [*c.get("items", []), *c.get("full", [])]  # the card's path: core (with boots) + one pick per later slot
        ids = [base(it.get("id")) for it in path]
        if len(path) != 6 and not (len(path) == 5 and not any(i in boots for i in ids)):
            add(ch, "path", f"{len(path)} items in the path")
        if len(set(ids)) != len(ids):
            add(ch, "path", "an item twice: " + ", ".join(nm(it) for it in path if ids.count(base(it.get('id'))) > 1))
        for g, s in groups:
            hit = [nm(it) for it in path if base(it.get("id")) in s]
            if len(hit) > 1:
                add(ch, "path", f"two {g} items: {', '.join(hit)}")
        magic = (c.get("typeShare") or {}).get("ap")
        options = path + [x for sl in c.get("laterSlots", []) for x in sl.get("items", [])]
        seen = set()
        for it in options + c.get("situational", []):
            i = base(it.get("id"))
            if not i or i in seen or i in boots or gold(i) < 2200:
                continue
            seen.add(i)
            s = share(i)
            where = "path" if it in path else "situational" if it in c.get("situational", []) else "slot option"
            if s is not None and s < THIN:
                add(ch, "thin", f"{nm(it)} ({where}) bought in {s:.1%} of games")
            if magic is not None and s is not None and s < 0.02:
                if (ap_only(i) and magic < 0.2) or (ad_only(i) and magic > 0.8):
                    add(ch, "damage", f"{nm(it)} ({where}) on a {magic:.0%} magic-damage champion")
        cost = sum(gold(base(it.get("id"))) for it in c.get("start", []))
        if cost > START_GOLD:
            add(ch, "start", f"start costs {cost} gold: " + ", ".join(nm(it) for it in c["start"]))
        if not c.get("start"):
            add(ch, "start", "no starting items")
        sk = c.get("skills") or []
        if sorted(sk) != (["E", "Q", "R", "W"] if ch in r_basic and "R" in sk else ["E", "Q", "W"]):
            add(ch, "skills", f"skill order {sk}")
        sp = [s.get("name") for s in c.get("spells", [])]
        if len(sp) != 2 or len(set(sp)) != 2:
            add(ch, "spells", f"spells {sp}")
        for tier, rows in (c.get("augments") or {}).items():
            for a in rows[:3]:
                g = aug[key].get(a.get("id"), 0)
                if g < POOL_GAMES:
                    add(ch, "pool", f"{a.get('name')} ({tier} top 3) has {g} games on the champion")
        for sw in c.get("swaps", []):
            i = base(sw.get("item", {}).get("id"))
            s = share(i)
            if i and s is not None and s == 0:
                add(ch, "swaps", f"{sw['augment']['name']} -> {sw['item']['name']}: never bought on the champion")
        shown = [*c.get("start", []), *options, *c.get("situational", [])] + [it for b in c.get("builds", []) for it in [*b.get("items", []), *b.get("full", []), *(b.get("start") or [])]]
        if ch in manaless:
            bad = sorted({nm(it) for it in shown if "mana" in kinds.get(str(base(it.get("id"))), [])})
            if bad:
                add(ch, "mana", "mana items on a champion without mana: " + ", ".join(bad))
        if melee.get(ch):
            bad = sorted({nm(it) for it in shown if base(it.get("id")) in RANGED_ONLY})
            if bad:
                add(ch, "ranged", "ranged-only items on a melee champion: " + ", ".join(bad))

    by = defaultdict(int)
    for f in findings:
        by[f["check"]] += 1
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"patch": ov.get("patch"), "champions": len(ov["champions"]), "counts": by, "findings": findings}, f, indent=1)
        f.write("\n")
    for f in findings:
        print(f"{f['champion']:14} {f['check']:8} {f['what']}")
    print(dict(by), "on", len(ov["champions"]), "champions")


if __name__ == "__main__":
    main()
