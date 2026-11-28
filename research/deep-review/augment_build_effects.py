"""Build effects of the augments the simulator doesn't model, plus the item and gold augments (deep review, thread
"Model unmodeled augments' build effects", 2026-11-28).

For each augment in AUGS: what it scales with or rewards (read from its wiki text, data/wiki/mayhem_augments.json, by the
words below; client values where the wiki has no entry), then every item its real holders build clearly more or less
(web/src/data/augment-item-shift.json: vs the same champion's players without it, |z| >= 3), each marked
    fits    the item carries a stat or effect the augment scales with or rewards (item text, Data Dragon 16.23)
    none    nothing in the item matches the augment's text: correlation (who takes it), not a mechanism
Correlation rule: a "fits" pull is still a correlation; it only says a mechanism could explain it.
    python3 research/deep-review/augment_build_effects.py   -> research/deep-review/augment-build-effects.{json,md}
"""
import json, os, re, glob
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))
WIKI = {k.lower(): v for k, v in json.load(open(os.path.join(ROOT, "data/wiki/mayhem_augments.json"))).items()}
SIMAUG = json.load(open(os.path.join(ROOT, "simulator/data/augments.json")))["augments"]
SHIFT = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
DD = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/[0-9]*/data/en_US/item.json")))[-1]
ITEMS = json.load(open(DD))["data"]

AUGS = ("All For You, Arcane Axiom, Biggest Snowball Ever, Blade Waltz, Blue Barrier, Brass Blast, Chain Reaction, "
        "Empowered By The Faithful, Enchanting Butterflies, Flash 2, Flashbang, Flashy, Fortified, Fruitify, Get Jinxed, "
        "Group Hug, Growth Spurt, Holy Snowball, Homeguard, Icathia's Fall, Ice Cold, It's Go Time, Kill Secured, "
        "Lil' Extra Help, Mad Scientist, Mercy's Strike, Minionmancer, Multishot, Mystic Guard, Nature is Healing, "
        "Nightstalking, One Hit Wonder, Overextender, Pandora's Box, Pin Cushion, Pinball, Poltergeist, Pressure Cooker, "
        "Quickstep, RISE, Searing Dawn, Shadow Runner, Shark Bait, Slime Time, Snowday, Sonata, Sonic Boom, Sound Barrier, "
        "Spin Me Right Round, Spirit Bomb, Stackosaurus Rex, Steadfaster Presence, Terrain'd, Totentanz, Transmute: Chaos, "
        "Transmute: Prismatic, Ultimate Recursion, Urf's Champion, Wee Woo Wee Woo, Windspeaker's Blessing, Donation, "
        "Transmute: Gold, Ultra Hydra, Upgrade Collector, Upgrade Death's Dance, Upgrade Immolate, Upgrade Infinity Edge, "
        "Upgrade Ravenous Hydra, Upgrade Sheen, Upgrade Stormsurge, Upgrade Sundered Sky, Upgrade Sword of Blossoming Dawn, "
        "Upgrade Zhonya's, Weapon of Destiny").split(", ")
# The wiki module has no text for these three; what they do comes from the client (kiwi.bin spell names and values)
CLIENT_TEXT = {
    "pressure cooker": "burn aura: damage over time scaling with 1% of your maximum health, 5% burn vamp, range grows 300/500/600",
    "icathia's fall": "quest (Augment_ARAM_Quest_VoidImmolation): upgrades an Immolate item into Void Immolation",
    "urf's champion": "quest (Augment_ARAM_Quest_UrfsChampion)",
}
# augment text -> what it rewards; item text -> what it carries. Same tag names on both sides.
AUG_WORDS = {
    "ap": r"\bAP\b|ability power", "ad": r"\bAD\b|attack damage", "hp": r"bonus health|your maximum health|of maximum health\b",
    "hsp": r"heal(s|ing)? (and|or) shield|shield(s|ing)? (and|or) heal|heal and shield power", "onhit": r"on-hit",
    "as": r"attack speed", "mana": r"\bmana\b", "armor": r"\barmor\b", "mr": r"magic resist", "ah": r"ability haste|haste|cooldown",
    "slow": r"\bslow", "ms": r"movement speed", "crit": r"critical strike", "immolate": r"immolate", "hydra": r"hydra|tiamat",
    "spellblade": r"spellblade", "stasis": r"stasis|zhonya|seeker", "burn": r"\bburn",
}
ITEM_WORDS = {
    "ap": "FlatMagicDamageMod", "ad": "FlatPhysicalDamageMod", "hp": "FlatHPPoolMod", "mana": "FlatMPPoolMod",
    "armor": "FlatArmorMod", "mr": "FlatSpellBlockMod", "as": "PercentAttackSpeedMod", "crit": "FlatCritChanceMod",
    "ms": "PercentMovementSpeedMod",
}
ITEM_TEXT = {"hsp": r"heal and shield power|heals? (and|or) shields?|shields? (and|or) heals?", "onhit": r"on-hit|onhit", "ah": r"ability haste", "slow": r"keyword>slow|\bslow",
             "immolate": r"immolate", "hydra": r"cleave|hydra", "spellblade": r"spellblade", "stasis": r"stasis",
             "mana": r"\bmana\b", "ms": r"move speed|movement speed", "burn": r"\bburn"}


def item_tags(iid):
    it = ITEMS.get(str(iid))
    if not it: return set(), str(iid)
    tags = {t for t, k in ITEM_WORDS.items() if it.get("stats", {}).get(k)}
    text = re.sub(r"<[^>]+>", " ", it.get("description", "")).lower()
    tags |= {t for t, rx in ITEM_TEXT.items() if re.search(rx, it.get("description", "").lower()) or re.search(rx, text)}
    return tags, it["name"]


def aug_tags(name):
    text = WIKI.get(name.lower()) or CLIENT_TEXT.get(name.lower(), "")
    return {t for t, rx in AUG_WORDS.items() if re.search(rx, text, re.I)}, text


def main():
    by_name = {a["name"].lower(): a for a in SIMAUG.values()}
    out = []
    for n in AUGS:
        a = by_name[n.lower()]
        tags, text = aug_tags(n)
        pulls = SHIFT.get(str(a["id"]), {})
        holders = next(iter(pulls.values()))[2] if pulls else 0
        rows = []
        for iid, v in pulls.items():
            if abs(v[4]) < 3: continue
            it, name = item_tags(iid)
            fits = sorted(it & tags) + (["named"] if name.lower() in text.lower() else [])
            rows.append({"item": name, "id": int(iid), "build_pts": round(v[0] * 100, 1), "z": v[4], "early_pts": round(v[1] * 100, 1),
                         "z_early": v[5], "fits": fits})
        rows.sort(key=lambda r: -r["z"])
        out.append({"augment": n, "id": a["id"], "sim": "modeled" if a.get("effects") or a.get("stats") else a.get("note", ""),
                    "rewards": sorted(tags), "holders": holders, "pulls": rows, "text": text})
    json.dump(out, open(os.path.join(HERE, "augment-build-effects.json"), "w"), indent=1)
    md = ["# Build effects: unmodeled, item and gold augments (estimated, 2026-11-28)", "",
          "Pulls: real holders vs the same champion's players without the augment (augment-item-shift.json, 1,245 games), "
          "|z| >= 3. fits = the item carries something the augment's text rewards; none = correlation only.", "",
          "| Augment | Rewards (wiki text) | Holders | Builds more | Builds less |", "|---|---|---|---|---|"]
    for r in out:
        up = "; ".join(f"{p['item']} {p['build_pts']:+.0f} (z {p['z']:.0f}{', fits ' + '/'.join(p['fits']) if p['fits'] else ', none'})" for p in r["pulls"] if p["z"] > 0)
        dn = "; ".join(f"{p['item']} {p['build_pts']:+.0f} (z {p['z']:.0f}{', fits ' + '/'.join(p['fits']) if p['fits'] else ''})" for p in r["pulls"] if p["z"] < 0)
        md.append(f"| {r['augment']} | {', '.join(r['rewards']) or '-'} | {r['holders']} | {up or '-'} | {dn or '-'} |")
    open(os.path.join(HERE, "augment-build-effects.md"), "w").write("\n".join(md) + "\n")
    fit = sum(1 for r in out for p in r["pulls"] if p["z"] > 0 and p["fits"]); allp = sum(1 for r in out for p in r["pulls"] if p["z"] > 0)
    print(f"{len(out)} augments, {allp} positive pulls, {fit} fit the augment's text")


if __name__ == "__main__":
    main()
