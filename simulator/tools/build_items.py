#!/usr/bin/env python3
"""Build data/items.json for the all-champion simulator.

Everything comes from the game's own client files on the live patch, via
CommunityDragon's latest/ (never pbe/):
  - v1/items.json (the client's item list): names and total gold cost.
  - game/items.cdtb.bin.json (the item bin): each item's stats (mFlat*Mod,
    mPercent*Mod, ...) and its passive numbers (mDataValues), with Riot's own
    per-mode DataValuesModeOverride for Mayhem (Kiwi) applied. Regular ARAM's
    overrides are NOT applied: Mayhem is its own game mode ("Kiwi") and doesn't
    inherit them (see MODE_LAYERS).

data/item_effects.json is hand-written: which items exist, their roles and their
passives as effect keys. Where an effect key maps to a DataValue in the bin
(BIN_EFFECTS below) the client value replaces the hand value; the hand value is
the fallback when the bin has nothing, and every changed value is logged.

    python3 simulator/tools/build_items.py

Python 3 standard library only. Downloads are cached in ~/.cache/deeparam-sim.
"""

import argparse
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
# --pbe builds the PBE (test server) patch instead, into data/pbe/, for the simulator's optional
# PBE mode. The live patch stays the default everywhere.
PBE = "--pbe" in sys.argv
if PBE:
    sys.argv.remove("--pbe")
# --rift builds the live patch as Summoner's Rift plays it, into data/rift/: no per-mode overrides at all (MODE_LAYERS
# empty). The Practice Tool is Summoner's Rift, so its drills' expected stat sheets use it
# (tools/practice_drills.py; Nico 2026-12-11: "Mayhem balances won't apply").
RIFT = "--rift" in sys.argv
if RIFT:
    sys.argv.remove("--rift")
    if PBE:
        sys.exit("--rift builds the live patch only")
DATA = os.path.join(HERE, "..", "data")
OUT_DIR = os.path.join(DATA, "pbe") if PBE else os.path.join(DATA, "rift") if RIFT else DATA
DEFAULT_CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "pbe" if PBE else "")

CDRAGON = "https://raw.communitydragon.org/" + ("pbe" if PBE else "latest")
CONTENT_METADATA = CDRAGON + "/content-metadata.json"
ITEM_LIST = CDRAGON + "/plugins/rcp-be-lol-game-data/global/default/v1/items.json"
ITEM_BIN = CDRAGON + "/game/items.cdtb.bin.json"

# Mode layers in Riot's DataValuesModeOverride, applied in order (Kiwi = Mayhem). Only Kiwi: the game looks
# overrides up by the mode's own name, so regular ARAM's don't reach Mayhem. Riot copies the ARAM value into
# Kiwi wherever Mayhem should have it too (36 of the 43 item values both modes override, 16.23), and where only
# ARAM is overridden Mayhem plays the base value: Heartsteel's permanent health is 10% in Mayhem (the wiki's
# ARAM: Mayhem page) though ARAM's override is 5%. Checked by tests/simulator/test_mode_values.py.
MODE_LAYERS = () if RIFT else ("Kiwi",)

# items.json stat key <- item bin field. Percent fields are already fractions.
BIN_STATS = {
    "ad": "mFlatPhysicalDamageMod",
    "ap": "mFlatMagicDamageMod",
    "as": "mPercentAttackSpeedMod",
    "crit": "mFlatCritChanceMod",
    "crit_damage": "mFlatCritDamageMod",
    "hp": "mFlatHPPoolMod",
    "armor": "mFlatArmorMod",
    "mr": "mFlatSpellBlockMod",
    "ah": "mAbilityHasteMod",
    "lethality": "PhysicalLethality",
    "armor_pen": "mPercentArmorPenetrationMod",
    "magic_pen": "mFlatMagicPenetrationMod",
    "magic_pen_pct": "mPercentMagicPenetrationMod",
    "lifesteal": "mPercentLifeStealMod",
    "omnivamp": "PercentOmnivampMod",
    "mana": "flatMPPoolMod",
    "mana_regen": "percentBaseMPRegenMod",
    "hp_regen": "mPercentBaseHPRegenMod",
}


def dv(name, scale=1.0, offset=0.0):
    """Effect value = DataValue `name` * scale + offset."""
    return lambda vals, calcs: None if name not in vals else vals[name] * scale + offset


def dv_product(a, b):
    return lambda vals, calcs: None if a not in vals or b not in vals else vals[a] * vals[b]


def calc_number(name):
    """A tooltip calculation that is a single constant (e.g. Wit's End's on-hit)."""
    def f(vals, calcs):
        parts = calcs.get(name, {}).get("mFormulaParts", [])
        if len(parts) == 1 and parts[0].get("__type") == "NumberCalculationPart":
            return parts[0].get("mNumber", 0.0)
        return None
    return f


def calc_stat_coef(name, scale=1.0):
    """A tooltip calculation that is one stat times a constant (Runaan's BoltDamage: 0.6 AD)."""
    def f(vals, calcs):
        v = coef(vals, calcs)
        return None if v is None else v * scale

    def coef(vals, calcs):
        parts = calcs.get(name, {}).get("mFormulaParts", [])
        if len(parts) != 1:
            return None
        p = parts[0]
        if "mCoefficient" in p:
            return p["mCoefficient"]
        return p.get("mSubpart", {}).get("mNumber")
    return f


def calc_level_breakpoint(name, level):
    """A ByCharLevelBreakpoints calculation's value at `level` (Kraken Slayer's 150, +5 per level from 9)."""
    def f(vals, calcs):
        parts = calcs.get(name, {}).get("mFormulaParts", [])
        if len(parts) != 1 or "mLevel1Value" not in parts[0]:
            return None
        v = parts[0]["mLevel1Value"]
        bps = sorted(parts[0].get("mBreakpoints", []), key=lambda b: b["mLevel"])
        # a step every level from level 2 up to the first breakpoint (Echoes of Helia's MaxCharges: 80 + 10 per level)
        first = bps[0]["mLevel"] if bps else level + 1
        if level >= 2:
            v += parts[0].get("mInitialBonusPerLevel", 0) * (min(level + 1, first) - 2)
        for i, b in enumerate(bps):
            if b["mLevel"] > level:
                break
            if "mAdditionalBonusAtThisLevel" in b:
                v += b["mAdditionalBonusAtThisLevel"]
            if "mBonusPerLevelAtAndAfter" in b:
                stop = bps[i + 1]["mLevel"] if i + 1 < len(bps) else level + 1
                v += b["mBonusPerLevelAtAndAfter"] * (min(level + 1, stop) - b["mLevel"])
        return v
    return f


def calc_part(name, what, stat=0, formula=0):
    """One part of a multi-part tooltip calculation: "start"/"end" of its by-level interpolation, or "coef" of
    the stat part with that mStat (0 AP, 2 AD) and mStatFormula (2 bonus) (Rite of Ruin's ShieldCalc)."""
    def f(vals, calcs):
        for p in calcs.get(name, {}).get("mFormulaParts", []):
            t = p.get("__type", "")
            if what in ("start", "end") and t == "ByCharLevelInterpolationCalculationPart":
                return p.get("mStartValue" if what == "start" else "mEndValue")
            if what == "coef" and t == "StatByCoefficientCalculationPart" and \
                    p.get("mStat", 0) == stat and p.get("mStatFormula", 0) == formula:
                return p.get("mCoefficient")
        return None
    return f


# Weapon of Destiny's per-takedown stats for each item, from the augment's game values
# (data/estimates/weapon_of_destiny.py: Upgrade<stat> x GoldValue / BaselineGoldAmp / stats on the item).
_DESTINY_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "estimates", "weapon_of_destiny.json")
DESTINY = ({k: v["per_takedown"] for k, v in json.load(open(_DESTINY_PATH))["items"].items() if v.get("per_takedown")}
           if os.path.exists(_DESTINY_PATH) else {})


# items.json key -> effect key -> where its value lives in the item bin. Only
# mappings whose meaning and units clearly match the simulator's effect key;
# every other effect value stays hand-written in data/item_effects.json.

def mana_charge():
    """Mana Charge as timed stacks (Tear items): one champion charge (the wiki: twice ManaPerCharge on champions) every
    ManaChargeAmmoCD seconds, up to MaxMana bonus mana."""
    def per(vals): return None if "ManaPerCharge" not in vals else vals["ManaPerCharge"] * 2
    # timed_hasted: ManaChargeAmmoCD is an item cooldown, so item haste shortens it (the wiki's item haste table).
    return {"timed_every": dv("ManaChargeAmmoCD"), "timed_hasted": lambda v, c: 1 if "ManaChargeAmmoCD" in v else None,
            "timed_mana": lambda v, c: per(v),
            "timed_max": lambda v, c: None if per(v) is None or "MaxMana" not in v else -(-v["MaxMana"] // per(v))}


BIN_EFFECTS = {
    "navori": {"attack_cdr_pct": dv("CDRAmount")},
    # Runaan's BoltMinPercent (40) is left over from before 14.10: the bolts' formula is BoltDamage (0.6 AD).
    "runaans": {"bolts_ad": calc_stat_coef("BoltDamage")},
    "collector": {"execute": dv("ExecuteThreshold")},
    "essence_reaver": {"spellblade_cd": dv("SpellbladeCooldown"), "spellblade_base_ad": dv("BaseADRatio"),
                       "spellblade_crit_flat": dv("CritChanceMultiplier")},
    "stormrazor": {"energize_magic": calc_number("TotalProcDamage")},
    "botrk": {"onhit_cur_hp": dv("MeleeValue"), "onhit_cur_hp~ranged": dv("RangedValue")},
    # Kraken's ranged multiplier is 1.0 in Mayhem (0.8 elsewhere), so ranged champions use the same values.
    "kraken": {"kraken_every": dv("AttackCount"), "kraken_missing_amp": dv("MaxAmpNumber", 1.0, -1.0),
               "kraken_damage_b1": calc_level_breakpoint("DamageAmount", 1),
               "kraken_damage_b18": calc_level_breakpoint("DamageAmount", 18)},
    "rageblade": {"onhit_magic": dv("OnHitDamage"), "seethe_as": dv("AttackSpeedPerStack"), "seethe_max": dv("MaxStacks"),
                  "seethe_duration": dv("BuffDuration")},
    "terminus": {"juxta_pen": dv("PenPerHit"), "juxta_duration": dv("BuffDuration")},
    "yuntal": {"flurry_as": dv("ASMod"), "flurry_duration": dv("ASDuration"), "flurry_cd": dv("Cooldown"),
               "flurry_cdr_hit": dv("AACDR"), "flurry_cdr_crit": dv("CritCDR")},
    "hexoptics": {"dist_amp_max": dv("MaxDamageAmp"), "dist_amp_range": dv("MaxRange")},
    "fiendhunter_bolts": {"ah_r": dv("UltimateHaste"), "barrage_attacks": dv("NumberOfAttacks"), "barrage_as": dv("BonusAS"),
                          "barrage_duration": dv("Duration"), "barrage_cd": dv("Cooldown"), "barrage_crit": dv("CritModifier"),
                          "barrage_true": dv("BonusTrueDamage")},
    "atmas": {"crit_per_bonus_hp": dv("BonusCritPerHundred", 0.01), "crit_bonus_hp_cap": dv("BonusCritCap")},
    "lord_dominiks": {"giant_slayer_max": dv("MaxBonusDamagePercent"), "giant_slayer_hp": dv("MaxBonusHealth")},
    "rapid_firecannon": {"energize_magic": dv("BonusDamage")},
    "diadem_of_songs": {"consonance_heal_mana": dv("PercentManaToHeal"), "consonance_range": dv("AllyRangeCheck")},
    "serpents_fang": {"shield_reave": dv("ShieldShred", 0.01), "shield_reave~ranged": dv("ShieldShredRange", 0.01),
                      "shield_wounds": dv("ShieldWounds", 0.01), "shield_wounds~ranged": dv("ShieldWoundsRange", 0.01),
                      "shield_wounds_duration": dv("DebuffDuration")},
    "sundered_sky": {"sky_cd": dv("Cooldown"), "sky_crit": dv("CritModifier"), "sky_heal_base_ad": dv("HealBaseADRatio"),
                     "sky_heal_base_ad~ranged": dv_product("HealBaseADRatio", "RangedHealMod"), "sky_heal_missing": dv("MissingHealthHeal")},
    "ravenous": {"trig_ad": dv("ActiveADRatio"), "trig_cd": dv("Cooldown")},
    "stridebreaker": {"trig_ad": dv("ADRatio"), "trig_cd": dv("Cooldown")},
    "profane_hydra": {"trig_cd": dv("Cooldown")},
    "titanic": {"onhit_own_hp": dv("PrimaryTargetHPRatio"), "onhit_own_hp~ranged": dv_product("PrimaryTargetHPRatio", "RangedEffectiveness"),
                "cleave_own_hp": dv("SplashHPRatio"), "cleave_own_hp~ranged": dv_product("SplashHPRatio", "RangedEffectiveness"),
                "trig_own_hp": dv("ActivePrimaryTargetHPRatio"), "trig_splash_own_hp": dv("ActiveSplashHPRatio"),
                "trig_ranged": dv("RangedEffectiveness"), "trig_cd": dv("Cooldown")},
    "ultra_hydra": {"cleave_own_hp": dv("OnHitTitanicSplashHPRatio"), "trig_own_hp": dv("ActivePrimaryTargetHPRatio"),
                    "trig_splash_own_hp": dv("ActiveSplashHPRatio"), "trig_ad": dv("RavenousProfaneActiveADRatio"),
                    "trig_splash_ad": dv("RavenousProfaneActiveADRatio"), "trig_ranged": dv("RangedEffectiveness"), "trig_cd": dv("Cooldown")},
    "deaths_dance": {"delay_duration": dv("BleedDurationWorst"), "trig_heal_bonus_ad": dv("BonusADRatio")},
    "shojin": {"focus_amp": dv("SpellDamageIncrease"), "focus_amp~ranged": dv_product("SpellDamageIncrease", "RangedMod"),
               "focus_max": dv("StackCount"), "focus_duration": dv("StackDuration"), "ah_q": dv("AHBase"), "ah_w": dv("AHBase"),
               "ah_e": dv("AHBase")},
    "hullbreaker": {"trig_base_ad": dv("SkipperADRatio"), "trig_own_hp": dv("MaxStackDamageHPRatio"), "trig_ranged": dv("RangedSkipperADRatio")},
    "hexplate": {"ah_r": dv("UltimateHaste"), "overdrive_as": dv("BonusASMelee", 0.01), "overdrive_as~ranged": dv("BonusASRanged", 0.01),
                 "overdrive_duration": dv("HasteDuration"), "overdrive_cd": dv("Cooldown")},
    "edge_of_night": {"spell_shield_cd": dv("Cooldown")},
    "banshees": {"spell_shield_cd": dv("Cooldown")},
    "voltaic": {"energize_cur_hp": dv("PercentCurrentHPMelee", 0.01), "energize_cur_hp~ranged": dv("PercentCurrentHPRanged", 0.01),
                "energize_lethality": dv("LethalityBonusModMelee"), "energize_lethality~ranged": dv("LethalityBonusModRanged"),
                "energize_lethality_duration": dv("LethalityBonusDuration")},
    "cryptbloom": {"trig_heal_flat": dv("BaseHeal"), "trig_heal_ap": dv("HealAPRatio"), "trig_cd": dv("Cooldown")},
    "shadowflame": {"low_hp_amp": dv("SpellItemDamageAmp"), "low_hp_amp_threshold": dv("HealthThreshold")},
    "malignance": {"ah_r": dv("UltimateHaste")},
    "bloodletters": {"vile_shred": dv("ShredPerStack"), "vile_max": dv("MaxStacks"), "vile_duration": dv("DebuffDuration")},
    # Warmog's Heart: MaxHealthRatio of max Health every SecondsPerHeal seconds (as a share per second), with
    # HealthThreshold bonus Health, OOCTimerChampion seconds after champion damage (Kiwi layer).
    "warmogs": {"item_hp_amp": dv("HPAmp"),
                "warmog_regen": lambda vals, calcs: None if "MaxHealthRatio" not in vals or not vals.get("SecondsPerHeal")
                else vals["MaxHealthRatio"] / vals["SecondsPerHeal"],
                "warmog_min_bonus_hp": dv("HealthThreshold"), "warmog_delay": dv("OOCTimerChampion")},
    "jaksho": {"resist_boost": dv("BonusResistPercentage"), "resist_boost_after": dv("MaxStacks")},
    "kaenic": {"magic_shield_own_hp": dv("ShieldAmount")},
    "abyssal_mask": {"magic_amp": dv("DamageAmp")},
    # Support items: their ally heals and shields count in heal_shield_out (champ.cpp allyCare, item actives).
    "moonstone": {"ally_chain_heal": dv("ChainHeal"), "ally_chain_shield": dv("ChainShield")},
    "echoes_of_helia": {"soul_rate": dv("DamageStorageRate"), "soul_conversion": dv("ChargeToHealConversion"),
                        "soul_min": dv("MinimumHealToTrigger"), "soul_max_l1": calc_level_breakpoint("MaxCharges", 1),
                        "soul_max_l18": calc_level_breakpoint("MaxCharges", 18)},
    "ardent_censer": {"censer_as": dv("AttackSpeedMin"), "censer_onhit": dv("OnHitMin"), "censer_duration": dv("Duration")},
    # Rapids: healing or shielding an ally gives you both AP and ability haste (the ally's half counts in ally gain).
    "flowing_water": {"rapids_ap": dv("APMod"), "rapids_ah": dv("AHMod"), "rapids_duration": dv("BuffDuration")},
    "imperial_mandate": {"immob_vuln": dv("DamageAmp"), "immob_vuln_duration": dv("DamageAmpDuration"),
                         "immob_ah": dv("ImmobilizingAbilityAH")},
    "locket": {"active_cd": dv("Cooldown"), "active_shield_b1": calc_level_breakpoint("ShieldAmount", 1),
               "active_shield_b18": calc_level_breakpoint("ShieldAmount", 18), "active_shield_duration": dv("ShieldDuration")},
    "redemption": {"active_cd": dv("Cooldown"), "active_heal_l1": dv("HealMin"), "active_heal_l18": dv("HealMax"),
                   "active_max_hp_true": dv("DamageToChampions"), "active_radius": dv("AOESize")},
    "mikaels": {"active_cd": dv("Cooldown"), "active_heal_l1": dv("HealAmountMin"), "active_heal_l18": dv("HealAmountMax")},
    "zekes": {"trig_flat": dv_product("DamagePerSecond", "Duration"), "trig_around_me": dv("StormRadius"), "trig_cd": dv("Cooldown")},
    "rite_of_ruin": {"stack_crit": dv("CritPerCast"), "stack_duration": dv("Duration"),
                     "trig_shield_flat_l1": calc_part("ShieldCalc", "start"), "trig_shield_flat_l18": calc_part("ShieldCalc", "end"),
                     "trig_shield_ap": calc_part("ShieldCalc", "coef"), "trig_shield_bonus_ad": calc_part("ShieldCalc", "coef", 2, 2),
                     "trig_shield_duration": dv("ShieldDuration")},
    # Peppermint: on-hit ally heal (TotalHealing: 15-45 by level + HealbADRatio x bonus AD + HealAPRatio x AP).
    "blossoming_dawn": {"as_per_hsp": dv("ASPerHS"), "pepper_heal_flat_l1": calc_part("TotalHealing", "start"),
                        "pepper_heal_flat_l18": calc_part("TotalHealing", "end"), "pepper_heal_bonus_ad": dv("HealbADRatio"),
                        "pepper_heal_ap": dv("HealAPRatio")},
    "hubris": {"stack_first_ad": dv("BaseADBonusMelee"), "stack_first_ad~ranged": dv_product("BaseADBonusMelee", "BaseADRangedMult"),
               "stack_ad": dv("ADPerStatueMelee"), "stack_ad~ranged": dv_product("ADPerStatueMelee", "ADPerStatueRangedMult"),
               "stack_duration": dv("BuffDurationMelee"), "stack_duration~ranged": dv("BuffDurationRange")},
    "archangels": {"awe_ap_bonus_mana": dv("APFromMana"), **mana_charge()},
    "seraphs": {"awe_ap_bonus_mana": dv("APFromMana"), "lifeline_max_mana": calc_stat_coef("ShieldValue"),
                "lifeline_duration": dv("ShieldDuration"), "lifeline_threshold": dv("HealthThreshold"), "lifeline_cd": dv("LifelineCooldown")},
    "manamune": {"awe_ad_max_mana": calc_stat_coef("BonusADFromMana"), **mana_charge()},
    "muramana": {"awe_ad_max_mana": calc_stat_coef("BonusADFromMana"), "onhit_phys_max_mana": calc_stat_coef("OnHitDamage"),
                 "trig_max_mana": calc_stat_coef("MeleeItemCalcValue"), "trig_max_mana~ranged": calc_stat_coef("RangedItemCalcValue")},
    "winters_approach": {"awe_hp_bonus_mana": calc_stat_coef("BonusHPFromMana"), **mana_charge()},
    "fimbulwinter": {"awe_hp_bonus_mana": calc_stat_coef("BonusHPFromMana"), "trig_cd": dv("Cooldown"),
                     "trig_shield_duration": dv("ShieldDuration")},
    "whispering_circlet": {"hsp_pct_per_bonus_mana": calc_stat_coef("BonusHSPCalc"), **mana_charge()},
    "diadem_of_songs": {"hsp_pct_per_bonus_mana": calc_stat_coef("BonusHSPCalc")},
    "dusk_and_dawn": {"spellblade_cd": dv("SpellbladeCooldown")},
    "shieldbow": {"lifeline_flat_b1": calc_level_breakpoint("ShieldAmount", 1), "lifeline_flat_b18": calc_level_breakpoint("ShieldAmount", 18),
                  "lifeline_duration": dv("ShieldDuration"), "lifeline_threshold": dv("HealthThreshold"), "lifeline_cd": dv("Cooldown")},
    "void_immolation": {"aura_bonus_hp": dv("DamageToHealthPercentage")},
    "nashors": {"onhit_magic": dv("NashorsBaseValue"), "onhit_magic_ap": dv("NashorsAPValue")},
    "wits_end": {"onhit_magic": calc_number("OnHitDamage")},
    "statikk": {"energize_magic": dv("ChainDamage"), "energize_bonus": dv("BonusEnergizedStacks")},
    "black_cleaver": {"cleaver_shred": dv_product("ShredPerStack", "MaxStacks")},
    "trinity": {"spellblade_base_ad": dv("SpellbladeMultiplier"), "spellblade_cd": dv("SpellbladeCooldown")},
    # Eclipse's Mayhem override MeleeShieldADRatio (0.5) names no value the shield formula reads: the formula
    # uses MeleeBonusADShieldRatio (0.4, as the wiki shows).
    "eclipse": {"maxhp_proc": dv("MeleePercMaxHP"), "maxhp_proc~ranged": dv_product("MeleePercMaxHP", "RangedPercMaxHPMult"),
                "maxhp_proc_window": dv("WindowDuration"), "maxhp_proc_cd": dv("Cooldown"), "proc_shield_flat": dv("MeleeBaseShield"),
                "proc_shield_bonus_ad": dv("MeleeBonusADShieldRatio"), "proc_shield_duration": dv("ShieldDuration"),
                "shield_ranged": dv("RangedShieldMult")},
    "heartsteel": {"heartsteel_flat": dv("BaseDamage"), "heartsteel_own_hp": dv("MaxHPRatio"), "heartsteel_cd": dv("PerTargetCooldown")},
    "quicksilver_sash": {"qss_cd": dv("Cooldown")},
    "mercurial_scimitar": {"qss_cd": dv("Cooldown")},
    "dead_mans": {"shipwreck_flat": dv_product("BonusDamagePerStack", "MaxStacks"), "shipwreck_base_ad": dv("MaxStacksADRatio")},
    "umbral_glaive": {"nightstalker_leth": dv("MeleeDamage"), "nightstalker_leth~ranged": dv("RangedDamage")},
    "overlords_bloodmail": {"ad_per_bonus_hp": dv("HPToADPercentage"), "ad_missing_pct": dv("MissingHealthAD"),
                            "ad_missing_at": dv("MissingHealthThreshold")},
    "thornmail": {"thorns_flat": dv("BaseDamage"), "thorns_bonus_armor": dv("BonusArmorDamageRatio")},
    "unending_despair": {"drain_bonus_hp": dv("BonusHealthDrainPercentage"), "drain_cd": dv("Cooldown"), "drain_range": dv("DrainRange"),
                         "drain_heal": dv("HealMultiplier")},
    "steraks": {"base_ad_pct": dv("ADtoAD"), "lifeline_bonus_hp": dv("BaseShieldRatio"),
                "lifeline_duration": dv("ShieldDuration"), "lifeline_threshold": dv("LowHealthThreshold"),
                "shield_ranged": dv("RangedEffectiveness"), "lifeline_cd": dv("Cooldown")},
    "maw": {"lifeline_flat": dv("ShieldSize"), "lifeline_bonus_ad": dv("ShieldADScaling"),
            "lifeline_duration": dv("ShieldDuration"), "lifeline_threshold": dv("LowHealthThreshold"),
            "shield_ranged": dv("RangedShieldMod"), "lifeline_omnivamp": dv("BuffVamp"), "lifeline_cd": dv("Cooldown")},
    "protoplasm": {"lifeline_cd": dv("Cooldown")},
    # Steadfast: Magic Resist after magic damage from champions hits you MaxStacks times (a stack a StackRefreshTimer).
    "force_of_nature": {"steadfast_mr": dv("BonusMagicResist"), "steadfast_stacks": dv("MaxStacks"),
                        "steadfast_every": dv("StackRefreshTimer")},
    # Desolate: a takedown deals ChampProcDPSMultiplier x Immolate's damage a second around the fallen champion.
    "hollow_radiance": {"desolate_mult": dv("ChampProcDPSMultiplier"), "desolate_radius": dv("ChampProcAoE")},
    "rabadons": {"ap_amp": dv("APAmp")},
    "zhonyas": {"stasis_duration": dv("Duration"), "stasis_cd": dv("Cooldown")},
    "liandrys": {"burn_max_hp": dv("BurnPercentHealthDamage"), "burn_duration": dv("BurnDuration"),
                 "ramp_amp_per_s": dv("DamageIncreasePerSecond"), "ramp_amp_max": dv("DamageIncreaseMax")},
    "blackfire": {"burn_flat": dv("BurnFlatDamagePerSecond"), "burn_ap": dv("APRatio"),
                  "burn_duration": dv("BurnDuration"), "burn_ap_stack": dv("APPerStack")},
    "ludens": {"proc_flat": dv("BaseDamage"), "proc_ap": dv("APRatio"), "proc_cd": dv("Cooldown"), "proc_targets": dv("MaxCharges"),
               "proc_leftover_amp": dv("RepeatDamageReduction")},
    "stormsurge": {"proc_flat": dv("BaseDamage"), "proc_ap": dv("APRatio"), "proc_cd": dv("Cooldown")},
    "lich_bane": {"spellblade_base_ad": dv("SpellbladeADRatio"), "spellblade_ap": dv("LichBaneAPValue"),
                  "spellblade_cd": dv("SpellbladeCooldown")},
    "riftmaker": {"ramp_amp_per_s": dv("EternityDamageIncreasePerSecond"), "ramp_amp_max": dv("EternityDamageIncreaseMax"),
                  "ap_per_bonus_hp": dv("HealthToAPConversionPercent"), "ramp_omnivamp": dv("VampAmountMelee"),
                  "ramp_omnivamp~ranged": dv("VampAmountRanged")},
    "horizon_focus": {"hypershot_amp": dv("DamageAmp"), "hypershot_range": dv("SnipeRange"), "hypershot_duration": dv("BuffDuration")},
    "haunting_guise": {"ramp_amp_per_s": dv("DamageIncreasePerSecond"), "ramp_amp_max": dv("DamageIncreaseMax")},
    "rocketbelt": {"active_flat": dv("BaseDamage"), "active_ap": dv("APRatio"), "active_cd": dv("Cooldown")},
    "gunblade": {"active_cd": dv("Cooldown")},
    "spectral_cutlass": {"active_cd": dv("Cooldown"), "anchor_return": dv("Duration")},
    # Dawncore's First Light: per 100% bonus base mana regen (1.0 of the mana_regen stat), from any source.
    "dawncore": {"ap_per_mana_regen": dv("APPerManaRegen"), "hsp_per_mana_regen": dv("HSPowerPerManaRegen")},
    "endless_hunger": {"takedown_omnivamp": dv("OmnivampOnTakedown"), "takedown_omnivamp_duration": dv("OmnivampDuration")},
    "hexdrinker": {"lifeline_threshold": dv("LowHealthThreshold"), "lifeline_duration": dv("ShieldLifetime"), "lifeline_cd": dv("Cooldown")},
    "iceborn": {"spellblade_base_ad": dv("SpellbladeMultiplier"), "spellblade_cd": dv("SpellbladeCooldown")},
    "rod_of_ages": {"timed_every": dv("SecondsPerStack"), "timed_max": dv("MaxStacks"), "timed_hp": dv("HealthPerStack"),
                    "timed_mana": dv("ManaPerStack"), "timed_ap": dv("APPerStack"), "eternity_mana_taken": dv("EternityManaRestore"),
                    "eternity_heal_spent": dv("EternityHealthRestore"), "eternity_heal_cap": dv("EternityMaxHealPerCast")},
    "randuins": {"crit_taken_cut": dv("PercentCritDamageReduction"), "active_slow": dv("SlowAmount"),
                 "active_slow_duration": dv("SlowDuration"), "active_radius": dv("Radius"), "active_cd": dv("Cooldown")},
    "bloodthirster": {"overheal_shield_b1": calc_level_breakpoint("OvershieldCalc", 1),
                      "overheal_shield_b18": calc_level_breakpoint("OvershieldCalc", 18)},
    "seryldas": {"low_hp_slow": dv("SlowAmount"), "low_hp_slow_duration": dv("SlowDuration"), "low_hp_slow_below": dv("SlowThreshold")},
    "frozen_heart": {"aura_as_slow": dv("ASPDSlow", -1.0), "aura_as_slow_radius": dv("AuraRadius")},
}


def log(*a):
    print(*a, file=sys.stderr)


def fetch(url, cache_dir, name, tries=5):
    """url's JSON, cached in cache_dir/name (name None: always fetched fresh, never cached)."""
    path = os.path.join(cache_dir, name) if name else None
    if path and os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "deeparam-sim"})
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read().decode("utf-8")
            break
        except Exception as e:  # connection resets happen; retry with backoff
            if i == tries - 1:
                raise RuntimeError(f"failed to fetch {url}: {e}") from e
            time.sleep(2 ** i)
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(body)
    return json.loads(body)


def clean(v):
    """Round off the bin's float32 noise (0.07999999821186066 -> 0.08)."""
    r = round(v, 4)
    return int(r) if r == int(r) and abs(r) >= 1 else r


def data_values(item):
    vals = {d["mName"]: d.get("mValue", 0.0) for d in item.get("mDataValues", [])}
    for mode in MODE_LAYERS:
        for d in item.get("DataValuesModeOverride", {}).get(mode, {}).get("DataValues", []):
            vals[d["mName"]] = d.get("mValue", 0.0)
    return vals


def bin_stats(item):
    return {k: clean(item[f]) for k, f in BIN_STATS.items() if item.get(f)}


# Stats the simulator reads as effect keys (move speed, tenacity, heal and shield power).
BIN_STAT_EFFECTS = {
    "ms": "mFlatMovementSpeedMod",
    "ms_pct": "mPercentMovementSpeedMod",
    "tenacity": "mPercentTenacityItemMod",
    "heal_shield_power": "mPercentHealingAmountMod",
}

# item_effects.json group -> items.json slot. Only boots and legendaries go into the build search;
# components, starters, the items augments hand out and the items stacking items turn into (Muramana,
# Seraph's Embrace, Fimbulwinter, Diadem of Songs) can be put in a build by hand.
GROUPS = {"boots": "boots", "items": "legendary", "components": "component", "starters": "starter",
          "rewards": "reward", "transforms": "transformed"}


def limit_groups(bin_doc, bins, ids):
    """{item id: [group names]}: the item bin's ownership limits (an ItemGroup with mMaxGroupOwnable 1, keyed by its
    path, named by its last part or its hash) that tie two or more of these items together. The shop enforces
    them: you can own one Last Whisper item (Lord Dominik's, Mortal Reminder, Serylda's, Terminus, Black Cleaver),
    one Lifeline item (Archangel's included), one Spellblade item, one Tear item..."""
    members = {}
    for iid in ids:
        for g in (bins.get(iid) or {}).get("mItemGroups", []):
            if (bin_doc.get(g) or {}).get("mMaxGroupOwnable") == 1:
                members.setdefault(g.rsplit("/", 1)[-1], set()).add(iid)
    out = {}
    for name, m in sorted(members.items()):
        if len(m) > 1:
            for iid in m:
                out.setdefault(iid, []).append(name)
    return {iid: sorted(v) for iid, v in out.items()}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cache", default=DEFAULT_CACHE)
    args = ap.parse_args()
    meta = fetch(CONTENT_METADATA, args.cache, None)  # fresh each run: the cache is keyed by the full build below
    version = ".".join(meta["version"].split(".")[:2])
    sub = f"items/{meta['version'].split('+')[0]}"
    listing = {it["id"]: it for it in fetch(ITEM_LIST, args.cache, f"{sub}/items.json")}
    bin_doc = fetch(ITEM_BIN, args.cache, f"{sub}/items.cdtb.bin.json")
    bins = {v["itemID"]: v for v in bin_doc.values()
            if isinstance(v, dict) and v.get("__type") == "ItemData" and "itemID" in v}
    with open(os.path.join(DATA, "item_effects.json"), encoding="utf-8") as f:
        hand = json.load(f)
    groups = limit_groups(bin_doc, bins, [int(i) for g in GROUPS for i in hand.get(g, {})])
    out, from_bin, changed = {}, 0, []
    for group, slot in GROUPS.items():
        for item_id, h in hand.get(group, {}).items():
            iid = int(item_id)
            it, b = listing.get(iid), bins.get(iid)
            if it is None or b is None:
                sys.exit(f"item {item_id} ({h['key']}) is not in the {version} client item data")
            stats = bin_stats(b)
            stats.update(h.get("stats", {}))
            for k, v in h.get("stats_add", {}).items():
                stats[k] = stats.get(k, 0) + v
            effects = {k: clean(b[f]) for k, f in BIN_STAT_EFFECTS.items() if b.get(f)}
            effects.update(h.get("effects", {}))
            vals, calcs = data_values(b), b.get("mItemCalculations", {})
            for key, getter in BIN_EFFECTS.get(h["key"], {}).items():
                v = getter(vals, calcs)
                if v is None:
                    log(f"  {h['key']}.{key}: not in the bin, keeping hand value {effects.get(key)}")
                    continue
                v = clean(v)
                from_bin += 1
                if key in effects and effects[key] != v:
                    changed.append(f"{h['key']}.{key}: {effects[key]} -> {v}")
                effects[key] = v
            out[h["key"]] = {
                "id": iid,
                "name": it["name"],
                "slot": slot,
                "cost": it["priceTotal"],
                "roles": h.get("roles", []),
                "stats": stats,
                "effects": effects,
                "confidence": h.get("confidence", "approx" if h.get("effects") else "verified"),
                # Weapon of Destiny: one takedown's stats on this item as the Weapon (game values, data/estimates).
                **({"destiny": DESTINY[str(iid)]} if str(iid) in DESTINY else {}),
                # The bin's one-per-inventory groups (LastWhisper, VoidPen, CleaveItems, LifelineItems...): two
                # items sharing one can't be held together.
                **({"groups": groups[iid]} if groups.get(iid) else {}),
                # Tear items become their transform at full Mana Charge (Manamune -> Muramana): the simulator swaps
                # them in a fight at or past the minute the stacks fill.
                **({"transforms_into": h["transforms_into"]} if h.get("transforms_into") else {}),
                **({"note": h["note"]} if h.get("note") else {}),
            }
    doc = {"meta": {"game_version": version, **({"mode": "rift"} if RIFT else {}),
                    "notes": ["stats: the game's item bin on this patch (verified). effects: data/item_effects.json "
                              "(passives; approx unless confidence says otherwise), with values the item bin holds "
                              "(Mayhem's own override over base; regular ARAM's overrides don't apply) read from it."]},
           "items": out}
    path = os.path.join(OUT_DIR, "items.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")
    if RIFT:
        # Summoner's Rift has no augments; the simulator takes a game-data dir by its augments.json (data/rift).
        with open(os.path.join(OUT_DIR, "augments.json"), "w", encoding="utf-8") as f:
            json.dump({"_note": "Summoner's Rift has no augments (tools/build_items.py --rift)", "augments": {}}, f)
            f.write("\n")
    for c in changed:
        log("  changed " + c)
    print(f"wrote {len(out)} items to {os.path.relpath(path)} (patch {version}; "
          f"{from_bin} effect values from the item bin, {len(changed)} changed)")


if __name__ == "__main__":
    main()
