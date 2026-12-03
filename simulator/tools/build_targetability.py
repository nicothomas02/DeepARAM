#!/usr/bin/env python3
"""Build data/targetability.json: which abilities change who can target or hit whom.

The League wiki's rules (pages Untargetability, Stasis, Invulnerability, Stealth; read 2026-11-30):

  untargetable  no new effect of any kind can target or hit the unit: attacks, targeted spells, skillshots and
                areas alike. Effects already on it (damage over time) keep going. Most sources also destroy the
                targeted missiles already flying at it ("keeps_missiles" marks the ones that don't).
  stasis        untargetable and invulnerable, and the unit can't act (Zhonya's, Lissandra's self-cast R).
  invulnerable  takes no damage of any kind, but can still be targeted, so spells get spent on it (Kayle R).
  invisible     can't be selected: attacks and targeted spells can't be started on it, but skillshots and areas
                still hit it. Missiles already flying at it still land. Attacking or casting breaks it unless the
                ability says otherwise.
  camouflage    as invisible, but an enemy champion within its detection radius sees it.

Each entry names the champion's ability as the Simulator's kit has it (slot and spell name) and says when the state
starts (at the start of the cast or once it's cast), how long it lasts, whether the champion can act meanwhile, and
how it's used. Durations name the spell's own values where the client has them (read from the champion bin at the
level-18 rank, live patch, with Riot's ARAM and Mayhem overrides, the same way as tools/build_champion_pool.py);
otherwise they are the wiki's numbers, said so in `source`. `not_modeled` lists the sweep's stealth leads
(tools/ability_sweep.py) the fight model can't carry yet, each with the reason.

    python3 simulator/tools/build_targetability.py            # writes data/targetability.json
    python3 simulator/tools/build_targetability.py --check    # fails if the file is out of date
"""
import argparse
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "targetability.json")
CHAMPS = os.path.join(HERE, "..", "data", "champions.json")
spec = importlib.util.spec_from_file_location("bcp", os.path.join(HERE, "build_champion_pool.py"))
bcp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bcp)

STATES = ("untargetable", "stasis", "invulnerable", "invisible", "camouflage")

# (champion id, kit slot) -> the ability's state. A string value is one of the spell's own values (DataValues).
#   duration  seconds the state lasts
#   starts    "cast" (default): once the cast time is over; "cast_start": from the start of the cast time
#   delay     seconds from then until it starts (Taric's star, Rengar's fade, Galio's leap)
#   acts      False: no attacks or casts while it lasts (Vladimir in his pool, Master Yi mid-strike)
#   on        "self" (default) or "hit": the enemies the ability hits get it (Poppy R's knockback)
#   use       "cast" (default): on its normal cast; "low": held for the press when Health is seen low, like
#             Zhonya's (Kayle R, Taric R); "low_self": cast normally, but self-cast for the state when that press
#             comes and it's ready (Lissandra R)
#   keeps_missiles  targeted missiles already flying at the unit still land (wiki: "does not destroy inbound")
#   detect    camouflage: an enemy champion this close sees through it
#   breaks_at "start" or "end" of the attack wind-up (wiki per ability); keep: slots whose casts don't break it
#   regain    the stealth comes back after this many seconds without attacking or casting, while window lasts
#   window    seconds the ability's stealth can come back for (Viego's Mist) or the slot's window it needs
#   during    the state only comes with this cast while that other slot's effect lasts (Vayne: Tumble in Final Hour)
#   zone      "line": only while standing in the line the cast drew (Viego's Mist trail)
#   inside    untargetable only to enemies farther than this from you (Gwen's Mist: those inside it can target her)
TABLE = {
    # Untargetable, stasis and invulnerable on yourself.
    ("Fizz", "E"): dict(spell="FizzE", state="untargetable", duration=1.25, starts="cast_start", acts=False, source="wiki",
                        why="Playful: untargetable from the dash through the 0.75 s balance on the trident and the 0.5 s hop off "
                            "(League wiki; the tooltip's 0.75 s is the balance alone)"),
    ("MasterYi", "Q"): dict(spell="AlphaStrike", state="untargetable", duration=0.94, starts="cast_start", acts=False, source="wiki",
                            why="Alpha Strike: vanishes for four marks 0.2 s apart and reappears; able to act 1.087 s after the cast "
                                "starts with four bounces, 0.15 s after reappearing (League wiki)"),
    ("Zed", "R"): dict(spell="ZedR", state="untargetable", duration=0.95, starts="cast_start", acts=False, source="wiki",
                       why="Death Mark: untargetable for the 0.6 s delay and the 0.35 s dash (League wiki)"),
    ("Maokai", "W"): dict(spell="MaokaiW", state="untargetable", duration=0.35, starts="cast", acts=False, source="client",
                          why="Twisted Advance: untargetable while dashing to the target, 525 range at 1500 speed (kit geometry)"),
    ("Kayn", "R"): dict(spell="KaynR", state="untargetable", duration="InfestDuration", add=0.25, starts="cast", acts=False,
                        keeps_missiles=False, source="client",
                        why="Umbral Trespass: vanishes for the 0.25 s dash and stays inside the target for InfestDuration "
                            "(League wiki); he can leave after 0.5 s, the full stay is ASSUMED"),
    ("Ekko", "R"): dict(spell="EkkoR", state="stasis", duration=0.75, starts="cast_start", acts=False, source="wiki",
                        why="Chronobreak: stasis from the start of the 0.25 s cast through the 0.5 s dash back (League wiki)"),
    ("Vladimir", "W"): dict(spell="VladimirSanguinePool", state="untargetable", duration=2.0, starts="cast", acts=False, source="client",
                            why="Sanguine Pool: untargetable for 2 seconds, no attacks or abilities (tooltip, League wiki)"),
    ("Xayah", "R"): dict(spell="XayahR", state="untargetable", duration=1.5, starts="cast", acts=False, source="client",
                         why="Featherstorm: untargetable for 1.5 seconds, no attacks or abilities (tooltip and League wiki; the "
                             "bin's RUntargetable value is 1.25)"),
    ("Evelynn", "R"): dict(spell="EvelynnR", state="untargetable", duration=0.5, starts="cast_start", acts=False, source="wiki",
                           why="Last Caress: untargetable from the start of the cast until she blinks back 0.5 s later (League wiki)"),
    ("Camille", "R"): dict(spell="CamilleR", state="untargetable", duration=0.5, starts="cast", acts=False, source="wiki",
                           why="The Hextech Ultimatum: untargetable for the 0.5 s leap (League wiki)"),
    ("RekSai", "R"): dict(spell="RekSaiR", state="untargetable", duration=0.9, starts="cast", acts=False, source="wiki",
                          why="Void Rush: vanishes into the ground for 0.9 s after the cast time (League wiki)"),
    ("Naafiri", "W"): dict(spell="NaafiriR", state="untargetable", duration="UntargetableDuration", starts="cast", source="client",
                           why="The Call of the Pack: untargetable and ghosted for the hunt's first second (tooltip)"),
    ("Galio", "R"): dict(spell="GalioR", state="untargetable", duration=1.0, delay=1.25, starts="cast", acts=False, source="wiki",
                         why="Hero's Entrance: untargetable for the 0.8 s leap and 0.2 s dash after 1.25 s of channel (League wiki)"),
    ("Shaco", "R"): dict(spell="HallucinateFull", state="untargetable", duration=0.5, starts="cast", acts=False, source="wiki",
                         why="Hallucinate: vanishes for 0.5 seconds (League wiki)"),
    ("Lissandra", "R"): dict(spell="LissandraR", state="stasis", duration="SelfCastDuration", starts="cast", acts=False, use="low_self",
                             source="client",
                             why="Frozen Tomb on herself: stasis for SelfCastDuration (tooltip); her heal over it is not modeled"),
    ("Kayle", "R"): dict(spell="KayleR", state="invulnerable", duration="InvulnDuration", starts="cast_start", use="low", source="client",
                         why="Divine Judgment on herself: invulnerable for InvulnDuration from the start of the cast (tooltip, "
                             "League wiki); held for low Health like Zhonya's"),
    ("Taric", "R"): dict(spell="TaricR", state="invulnerable", duration="InvulnDuration", delay="InitialDelay", starts="cast", use="low",
                         source="client",
                         why="Cosmic Radiance: invulnerable for InvulnDuration after InitialDelay (tooltip); held for low Health "
                             "like Zhonya's"),
    # On the enemies hit.
    ("Poppy", "R"): dict(spell="PoppyR", state="untargetable", duration="cc", on="hit", keeps_missiles=True, source="wiki",
                         why="Keeper's Verdict: enemies knocked back are untargetable while they fly, for the knock-up the kit "
                             "carries; it doesn't destroy missiles already flying at them (League wiki)"),
    # Stealth.
    ("Shaco", "Q"): dict(spell="Deceive", state="invisible", duration="StealthDuration", starts="cast", breaks_at="end", keep="WR",
                         source="client",
                         why="Deceive: invisible for StealthDuration; attacks (at the end of the wind-up) and Two-Shiv Poison "
                             "break it, Jack in the Box and Hallucinate don't (tooltip, League wiki)"),
    ("Khazix", "R"): dict(spell="KhazixR", state="invisible", duration="StealthDuration", starts="cast", breaks_at="end", source="client",
                          why="Void Assault: invisible for StealthDuration (the evolved 2 s is not modeled); attacks break it at "
                              "the end of the wind-up (League wiki)"),
    ("Aurora", "W"): dict(spell="AuroraW", state="invisible", duration="InvisDuration", starts="cast", breaks_at="end", source="client",
                          why="Across the Veil: invisible for InvisDuration once the dash ends (tooltip, League wiki)"),
    ("Pyke", "W"): dict(spell="PykeW", state="camouflage", duration="CamoDuration", detect=600, starts="cast", breaks_at="end",
                        source="client",
                        why="Ghostwater Dive: camouflaged for CamoDuration, seen by enemy champions within 600 (League wiki); "
                            "attacking or casting ends it"),
    ("MonkeyKing", "W"): dict(spell="MonkeyKingDecoy", state="invisible", duration="StealthDuration", starts="cast", breaks_at="end",
                              source="client", why="Warrior Trickster: invisible for StealthDuration (tooltip); the clone is not modeled"),
    ("Talon", "R"): dict(spell="TalonR", state="invisible", duration="Duration", starts="cast", breaks_at="end", source="client",
                         why="Shadow Assault: invisible for Duration; attacking or casting breaks it (tooltip, League wiki)"),
    ("Neeko", "W"): dict(spell="NeekoW", state="invisible", duration="StealthDuration", starts="cast", breaks_at="start", source="client",
                         why="Shapesplitter: invisible for StealthDuration (tooltip); the clone is not modeled"),
    ("Rengar", "R"): dict(spell="RengarR", state="camouflage", duration="StealthDuration", delay="FadeTime", minus_delay=True,
                          detect="SelfRevealRange", starts="cast", breaks_at="start", source="client",
                          why="Thrill of the Hunt: camouflaged after FadeTime for the rest of StealthDuration, seen within "
                              "SelfRevealRange (the wiki says 710)"),
    ("Vayne", "Q"): dict(spell="VayneTumble", state="invisible", duration="spell.R:TumbleStealthDuration", during="R",
                         window="spell.R:BaseDuration", starts="cast", breaks_at="start", source="client",
                         why="Final Hour: each Tumble while it lasts makes Vayne invisible for TumbleStealthDuration (tooltip)"),
    ("Gwen", "W"): dict(spell="GwenW", state="untargetable", duration="ZoneDuration", inside="ZoneRadius", starts="cast",
                        source="client",
                        why="Hallowed Mist: untargetable to enemies outside the mist for ZoneDuration; those inside it (ZoneRadius) "
                            "can target her (tooltip, League wiki). ASSUMED she stays in it: the recast moves it to her"),
    ("Twitch", "Q"): dict(spell="TwitchHideInShadows", state="camouflage", duration="StealthDuration", delay="MaxFadeTime",
                          detect="StealthDetectionRange", keep="R", starts="cast", breaks_at="start", source="wiki",
                          why="Ambush: camouflaged for StealthDuration after a MaxFadeTime delay, seen within "
                              "StealthDetectionRange; attacking or casting Venom Cask or Contaminate ends it (League wiki)"),
    ("Akali", "W"): dict(spell="AkaliW", state="invisible", duration="BaseDuration", regain=0.625, starts="cast",
                         breaks_at="start", source="wiki",
                         why="Twilight Shroud: invisible in the shroud for BaseDuration; declaring an attack or casting breaks it "
                             "and keeps her out for 0.625 s from level 16 (League wiki). ASSUMED she stays in the shroud"),
    ("Viego", "E"): dict(spell="ViegoE", state="camouflage", duration="MistDuration", detect="CamoRadius", regain="RestealthTime",
                         zone="line", starts="cast", breaks_at="start", source="client",
                         why="Harrowed Path: camouflaged in the Mist (MistDuration) while not attacking or casting, seen within "
                             "CamoRadius, back RestealthTime after the last attack or cast (the wiki says 1 s)"),
}

# Champions whose revive (the kit's "death" block with revive_frac) makes them untargetable while they wait, and
# doesn't destroy missiles already on their way (League wiki, Untargetability). Anivia's egg is a target, so not her.
REVIVES = {
    "Zilean": "Chronoshift: in resurrection for 3 seconds, invulnerable, untargetable and unable to act (League wiki)",
    "Zac": "Cell Division: untargetable while the bloblets reform (League wiki, Untargetability)",
    "Zaahen": "Cultivation of War: untargetable and invulnerable while it revives him (League wiki)",
}

# The sweep's stealth leads (tools/ability_sweep.py, patch 16.23) the fight model doesn't carry, and why.
NOT_MODELED = {
    "Kaisa": {"E": "the invisibility comes only once Supercharge evolves (100% bonus attack speed from items), "
                   "and evolutions aren't modeled"},
    "Qiyana": {"Q": "the invisibility comes only with the Brush element, and which element she holds isn't modeled"},
    "Naafiri": {"E": "the Packmates' untargetability: Packmates aren't modeled",
                "R": "the Packmates' untargetability: Packmates aren't modeled"},
    "Yuumi": {"W": "already carried by the attached state (no attacks of her own; her ally's fight sets her damage taken)"},
    "Kalista": {"R": "Fate's Call puts her ally in stasis, not herself; allies aren't modeled"},
    "Zilean": {"R": "carried by his revive (a death cheat): down for the revive delay, untargetable and invulnerable"},
    "Bard": {"R": "Tempered Fate isn't cast in the model (no damage, and its stasis on enemies needs the cast first)"},
}


def resolve(ev, value, evs):
    if isinstance(value, (int, float)):
        return float(value)
    if value.startswith("spell."):
        slot, _, name = value[len("spell."):].partition(":")
        return evs[slot].dv(name)
    return ev.dv(value)


def build(cache):
    sim = {c["id"]: c for c in json.load(open(CHAMPS, encoding="utf-8"))["champions"]}
    version = ".".join(json.loads(bcp.fetch(bcp.CONTENT_METADATA, cache, "content-metadata.json"))["version"].split(".")[:2])
    out = {}
    for champ in sorted({c for c, _ in TABLE}):
        bin_data = json.loads(bcp.fetch(bcp.CHAMP_BIN.format(c=champ.lower()), cache, f"bins/{champ.lower()}.json"))
        record = next((v for k, v in bin_data.items() if isinstance(v, dict) and v.get("__type") == "CharacterRecord"
                       and k.lower().endswith("/root")), {})
        objs = {slot: bcp.find_spell(bin_data, p) for slot, p in zip("QWER", record.get("spells") or [])}
        bcp.CUR_RANKS.clear()
        bcp.CUR_RANKS.update(bcp.level18_ranks(objs))
        evs = {slot: bcp.Evaluator((o or {}).get("mSpell") or {}, bcp.rank_for(slot), {}, set()) for slot, o in objs.items()}
        kit = {a["slot"]: a for a in sim[champ]["abilities"]}
        for (c, slot), row in sorted(TABLE.items()):
            if c != champ:
                continue
            ab = kit.get(slot)
            if ab is None or ab["name"] != row["spell"]:
                raise SystemExit(f"{c} {slot}: the kit has {ab and ab['name']}, the table says {row['spell']}")
            # The bin's own slot for the spell (Naafiri's W and R swap names between the kit and the bin).
            bin_slot = next((s for s, o in objs.items() if o and (o.get("mScriptName") or "").lower() == row["spell"].lower()), slot)
            ev = evs.get(bin_slot) or evs[slot]
            e = {"spell": row["spell"], "state": row["state"]}
            assert row["state"] in STATES, row
            if row["duration"] == "cc":
                e["duration"] = "cc"
            else:
                e["duration"] = round(resolve(ev, row["duration"], evs) + row.get("add", 0.0), 4)
                if e["duration"] <= 0:
                    raise SystemExit(f"{c} {slot}: no duration from {row['duration']}")
            for k in ("delay", "detect", "regain", "window", "inside"):
                if k in row:
                    e[k] = round(resolve(ev, row[k], evs) + row.get("add_" + k, 0.0), 4)
            if row.get("minus_delay"):  # Rengar: the duration counts from the cast, the camouflage from the fade
                e["duration"] = round(e["duration"] - e["delay"], 4)
            for k in ("starts", "on", "use", "breaks_at", "keep", "during", "zone"):
                if k in row:
                    e[k] = row[k]
            if row.get("acts") is False:
                e["acts"] = False
            if row.get("keeps_missiles"):
                e["keeps_missiles"] = True
            names = [v for v in (row.get(k) for k in ("duration", "delay", "detect", "regain", "window", "inside")) if isinstance(v, str) and v != "cc"]
            e["values"] = names
            e["source"] = row["source"]
            e["why"] = row["why"]
            out.setdefault(c, {})[slot] = e
    return {
        "_note": "Built by tools/build_targetability.py (League wiki rules on untargetability, stasis, invulnerability and "
                 "stealth; durations from the champion bins at the level-18 rank where the client has them). Loaded onto "
                 "each kit's ability by its slot; README.md, Targetability.",
        "patch": version,
        "states": {
            "untargetable": "no new attack, spell or area can target or hit it; damage over time keeps going; targeted "
                            "missiles already flying at it are destroyed unless keeps_missiles",
            "stasis": "untargetable and invulnerable, and it can't act",
            "invulnerable": "takes no damage, but can still be targeted (enemy spells are spent on it)",
            "invisible": "attacks and targeted spells can't be started on it; skillshots and areas still hit it where "
                         "it is; attacking or casting breaks it unless kept",
            "camouflage": "invisible to enemy champions farther than its detection radius",
        },
        "abilities": out,
        "revives": {c: {"why": w} for c, w in REVIVES.items()},
        "not_modeled": NOT_MODELED,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cache", default=bcp.DEFAULT_CACHE)
    ap.add_argument("--check", action="store_true", help="fail if data/targetability.json differs from a rebuild")
    args = ap.parse_args()
    data = build(args.cache)
    text = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    if args.check:
        same = os.path.exists(OUT) and open(OUT, encoding="utf-8").read() == text
        print("targetability.json is up to date" if same else "targetability.json is out of date: rebuild it")
        return 0 if same else 1
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(text)
    n = sum(len(v) for v in data["abilities"].values())
    print(f"wrote {OUT}: {n} abilities on {len(data['abilities'])} champions, patch {data['patch']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
