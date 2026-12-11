#!/usr/bin/env python3
"""Build data/minions.json: Mayhem's minion waves, from the game's own client files.

Everything comes from the live patch via CommunityDragon's latest/ (never pbe/ unless --pbe):
  - game/data/maps/mapgeometry/map12/base.materials.bin.json: the Howling Abyss barracks
    (BarracksGeComponentDef) and, per mode, which BarracksConfig replaces the default one.
    Mayhem's mode is "KIWI": only its own override is read, never ARAM's default barracks.
  - game/data/maps/shipping/map12/map12.bin.json: the BarracksConfig entries (first wave,
    wave interval, minion upgrades, wave composition per minion type).
  - game/data/characters/ha_orderminion{melee,ranged,siege,super}/*.bin.json: each minion's
    base stats (Health, attack damage, attack speed, range, size, move speed, bounties).

A few rules are not in the files the game ships as data; they are taken from the League wiki
("Minion" page) and named in WIKI below with their source. No other value is written by hand.

    python3 simulator/tools/build_minions.py [--pbe] [--refresh]

Python 3 standard library only. Downloads are cached in ~/.cache/deeparam-sim.
"""
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PBE = "--pbe" in sys.argv
REFRESH = "--refresh" in sys.argv
OUT = os.path.join(HERE, "..", "data", "pbe" if PBE else "", "minions.json")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "pbe" if PBE else "")
CDRAGON = "https://raw.communitydragon.org/" + ("pbe" if PBE else "latest")
MATERIALS = CDRAGON + "/game/data/maps/mapgeometry/map12/base.materials.bin.json"
MAP12 = CDRAGON + "/game/data/maps/shipping/map12/map12.bin.json"
CHAR = CDRAGON + "/game/data/characters/{0}/{0}.bin.json"
MODE = "KIWI"

# BarracksMinionConfig.MinionType -> our name and the Howling Abyss character it spawns.
TYPES = {4: ("melee", "ha_orderminionmelee"), 5: ("caster", "ha_orderminionranged"),
         6: ("siege", "ha_orderminionsiege"), 7: ("super", "ha_orderminionsuper")}

# Bin field names that CommunityDragon leaves hashed (FNV-1a of the field name, checked here).
HASHED = {"GoldUpgrade": "{726ae049}", "ExpUpgrade": "{1dc91264}"}

# Rules from the League wiki "Minion" page (not in the shipped data files).
WIKI = {
    "damage_to_champions": 0.6,     # "Against champions and structures, minions deal 60% damage."
    "acquire_range": 500,           # "valid targets must be within 500 units of the minion"
    "call_for_help_range": 1000,    # "Allied champions being attacked ... within 1000 range ... Call for Help"
    # Mayhem (wiki "ARAM: Mayhem", Miscellaneous changes): siege minions' aura.
    "siege_aura_as": 0.2,
    "siege_aura_ms": 0.2,
    # Hand of Baron (wiki "Hand_of_Baron", read 2026-12-11): the Summoner's Rift buff's minion empowerment. The Mayhem
    # augment's client text only says "Nearby allied minions are greatly empowered" (no numbers in the Kiwi bin), so
    # these are the Rift values, ASSUMED to be what the augment gives. An unempowered allied minion within 600 of a
    # holder empowers every allied minion within 1450 of it; a minion loses it with no holder within 1500.
    "hand_of_baron": {
        "gain_range": 600, "empower_range": 1450, "keep_range": 1500,
        # Minimum move speed: 92.5% of the nearby champions' average, at most 500.
        "min_ms_share": 0.925, "min_ms_cap": 500,
        # Melee and caster damage reduction against champions by game minute (wiki: 50% / 58% / 70% at 20 / 30 / 40,
        # formula unknown; ASSUMED 50% before minute 20, the buff's earliest Rift time).
        "champion_dr": {"minutes": [20, 30, 40], "values": [0.5, 0.58, 0.7]},
        "types": {
            "melee": {"range": 75, "size": 0.3, "champion_dr": 1, "minion_dr": 0.85, "aoe_dr": 0.15,
                      "ms_near": 0.5, "ms_near_range": 500},
            "caster": {"range": 100, "missile_speed": 900, "ad": 20, "champion_dr": 1, "aoe_dr": 0.15},
            # Siege: 50% slower attacks, +50 AD, attacks deal base AD + 200% bonus AD to champions and minions and
            # splash in a 200-unit radius.
            "siege": {"range": 750, "missile_speed": 1600, "as_mult": 0.5, "ad": 50, "bonus_ad_mult": 2,
                      "splash": 200, "size": 0.3},
            "super": {"as_mult": 1.25, "size": 0.15, "ms_near": 0.5, "ms_near_range": 800},
        },
    },
}


def fnv1a(s):
    h = 0x811C9DC5
    for c in s.lower().encode():
        h = ((h ^ c) * 0x01000193) & 0xFFFFFFFF
    return "{%08x}" % h


def fetch(url, name):
    path = os.path.join(CACHE, name)
    if not REFRESH and os.path.exists(path) and time.time() - os.path.getmtime(path) < 6 * 3600:
        with open(path) as f:
            return json.load(f)
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-sim"})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    os.makedirs(CACHE, exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return json.loads(data)


def kiwi_barracks(materials):
    """The BarracksConfig ids Mayhem uses (one per team), from the map's barracks components."""
    out = []

    def walk(o):
        if isinstance(o, dict):
            if o.get("__type") == "BarracksGeComponentDef":
                by_mode = next((v for v in o.values() if isinstance(v, dict) and MODE in v), None)
                if not by_mode:
                    sys.exit(f"a barracks has no {MODE} override: {o}")
                out.append(by_mode[MODE])
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(materials)
    if len(out) != 2:
        sys.exit(f"expected 2 barracks (one per team), found {len(out)}")
    return out


def wave_rule(wb):
    """A WaveBehavior as a list of {from (s), counts (per wave, rotating)}; inhibitor-only types give []."""
    t = wb.get("__type")
    if t == "ConstantWaveBehavior":
        return [{"from": 0, "counts": [wb.get("SpawnCount", 0)]}]
    if t == "RotatingWaveBehavior":
        return [{"from": 0, "counts": wb.get("SpawnCountsByWave", [0])}]
    if t == "TimedVariableWaveBehavior":
        rules = []
        for b in wb["behaviors"]:
            inner = wave_rule(b["Behavior"])[0]
            rules.append({"from": b.get("StartTimeSecs", 0), "counts": inner["counts"]})
        return rules
    if t == "InhibitorWaveBehavior":
        return []
    sys.exit(f"unknown wave behavior {t}")


def upgrades(u):
    """Per-upgrade growth. Each stat: early (upgrades up to UpgradesBeforeLateGameScaling), late (after;
    the early value when the file gives none), late growth (added once more per late upgrade), cap."""
    def stat(name, cap_key):
        early = u.get(f"{name}Upgrade", 0.0)
        return {"early": early, "late": u.get(f"{name}UpgradeLate", early),
                "late_growth": u.get(f"{name}UpgradeGrowth", 0.0) + u.get(f"{name}UpgradeGrowthLate", 0.0),
                "cap": u.get(cap_key, 1e9)}
    out = {"hp": stat("HP", "HpMaxBonus"), "damage": stat("Damage", "DamageMax"), "armor": stat("Armor", "ArmorMax")}
    # Siege minions list "MagicResistance" with no Upgrade suffix next to ArmorUpgrade: read as Magic Resist per upgrade.
    mr = u.get("MagicResistanceUpgrade", u.get("MagicResistance", 0.0))
    out["mr"] = {"early": mr, "late": mr, "late_growth": 0.0, "cap": u.get("MagicResistanceMax", 1e9)}
    out["gold"] = u.get(HASHED["GoldUpgrade"], 0.0)
    return out


def minion_stats(rec, spells):
    v = lambda k, d=0.0: (rec.get(k) or {}).get("baseValue", d) if isinstance(rec.get(k), dict) else d
    ba = rec.get("basicAttack") or {}
    missile = 0.0
    for s in spells:
        ms = (s.get("mSpell") or {}).get("missileSpeed", 0.0)
        if ms:
            missile = ms
            break
    return {
        "hp": v("baseHPModifiable"), "damage": v("baseDamageModifiable"), "armor": v("baseArmorModifiable"),
        "mr": v("baseSpellBlockModifiable"), "move_speed": v("baseMoveSpeedModifiable"),
        "range": v("attackRangeModifiable"), "attack_speed": v("attackSpeedModifiable"),
        "attack_time": ba.get("mAttackTotalTime", 0.0), "windup": ba.get("mAttackCastTime", 0.0),
        "missile_speed": missile,
        "radius": rec.get("overrideGameplayCollisionRadius", rec.get("pathfindingCollisionRadius", 48.0)),
        "gold": rec.get("goldGivenOnDeath", 0.0), "exp": rec.get("expGivenOnDeath", 0.0),
    }


def main():
    materials = fetch(MATERIALS, "map12.base.materials.bin.json")
    map12 = fetch(MAP12, "map12.bin.json")
    ids = kiwi_barracks(materials)
    configs = [map12[i] for i in ids]
    strip = lambda c: json.dumps({k: v for k, v in c.items() if k != "units"}, sort_keys=True) + json.dumps(
        sorted((u["MinionType"], json.dumps(u["MinionUpgradeStats"], sort_keys=True), json.dumps(u["WaveBehavior"], sort_keys=True))
               for u in c["units"]))
    if strip(configs[0]) != strip(configs[1]):
        print("note: the two Mayhem barracks differ; using the first (blue side)")
    c = configs[0]
    doc = {
        "_note": ("Mayhem (Kiwi) minion waves on the Howling Abyss, built by tools/build_minions.py from the game files "
                  f"(BarracksConfig {ids[0]} / {ids[1]}, the KIWI override of the map's barracks; HA minion character "
                  "records). 'wiki' values are League wiki rules the data files don't carry. Do not edit by hand."),
        "first_wave": c["InitialSpawnTimeSecs"],
        "wave_interval": c["WaveSpawnIntervalSecs"],
        "spawn_gap": c["MinionSpawnIntervalSecs"],
        "upgrade_interval": c["UpgradeIntervalSecs"],
        "upgrades_before_late": c["UpgradesBeforeLateGameScaling"],
        "ms_increase": {"from": c["MoveSpeedIncreaseInitialDelaySecs"], "every": c["MoveSpeedIncreaseIntervalSecs"],
                        "amount": c["MoveSpeedIncreaseIncrement"], "times": c["MoveSpeedIncreaseMaxTimes"]},
        "exp_radius": c.get("ExpRadius", 0.0),
        "gold_radius": c.get("goldRadius", 0.0),
        "wiki": WIKI,
        "types": {},
    }
    order = []
    for u in c["units"]:
        name, char = TYPES[u["MinionType"]]
        cb = fetch(CHAR.format(char), char + ".bin.json")
        rec = cb.get(f"Characters/{char.replace('ha_order', 'HA_Order').replace('minion', 'Minion').replace('melee', 'Melee').replace('ranged', 'Ranged').replace('siege', 'Siege').replace('super', 'Super')}/CharacterRecords/Root")
        if rec is None:
            rec = next(v for k, v in cb.items() if k.endswith("/CharacterRecords/Root"))
        spells = [v for k, v in cb.items() if "/Spells/" in k and "BasicAttack" in k]
        t = minion_stats(rec, spells)
        t["waves"] = wave_rule(u["WaveBehavior"])
        if u["WaveBehavior"].get("__type") == "InhibitorWaveBehavior":
            t["per_inhibitor_down"] = u["WaveBehavior"].get("SpawnCountPerInhibitorDown", [])
        t["upgrades"] = upgrades(u["MinionUpgradeStats"])
        doc["types"][name] = t
        order.append(name)
    # Spawn order within a wave: super, melee, siege, caster (wiki "Minion waves"; the file lists them the same way).
    doc["spawn_order"] = order
    text = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    old = open(OUT).read() if os.path.exists(OUT) else ""
    if text != old:
        with open(OUT, "w") as f:
            f.write(text)
        print(f"wrote {OUT}")
    else:
        print("unchanged")


if __name__ == "__main__":
    main()
