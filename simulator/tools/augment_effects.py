"""How the all-champion simulator models each Mayhem augment, by augment id (AugmentPlatformId).

Used by build_augments.py. Each entry gives the augment's stats and effect keys (README.md lists
them) and where each value comes from:
  - a number: written by hand (the note says why);
  - dv("Name"): the augment spell's DataValue;
  - calc("Name"), on a key ending in "_": the spell calculation, split into the effect's amount keys
    (flat, ap, ad, bonus_ad, own_hp, bonus_hp, bonus_armor, bonus_mr; level-based parts become
    "flat_l1"/"flat_l18", which the engine reads at the fight's level);
  - lvl("Name"): a calculation that is only a value by level, as "<key>_l1"/"<key>_l18";
  - field("name"): a field of the spell itself (cooldownTime), its first rank;
  - rmult("Calc"[, "DataValue"]): the calculation's ranged multiplier (mRangedMultiplier), times the DataValue
    when one is named (the ranged champion's share or value).
A key ending in "__ranged" replaces the key without it for ranged champions (the engine picks one).
Augments not listed here, or listed in NOT_MODELED, have no effect in the simulator (allies,
gold, summoner spells, map features, random augments...). Notes say what is assumed.

Trigger codes (trig_on, stack_on): 1 attack, 2 ability hit, 3 attack or ability hit, 4 crit,
5 immobilizing an enemy, 6 casting a dash, 7 on its own (a timer), 8 takedown, 9 gaining a
shield, 10 casting the ability the augment is on, 11 channeling, 12 after taking damage.
Damage types (trig_type): 0 physical, 1 magic, 2 true, 3 adaptive.
"""

ATTACK, ABILITY, HIT, CRIT, IMMOBILIZE, DASH, TIMER, KILL, SHIELD, BOUND, CHANNEL, TAKEN = range(1, 13)
PHYS, MAGIC, TRUE, ADAPTIVE = 0, 1, 2, 3


class dv:
    """A DataValue, times `scale`, and times another DataValue when `times` names one."""
    def __init__(self, name, scale=1.0, times=None):
        self.name, self.scale, self.times = name, scale, times


class calc:
    def __init__(self, name, scale=1.0):
        self.name, self.scale = name, scale


class lvl:
    """A by-level calculation, times `scale`, and divided by a DataValue when `per` names one (per stack)."""
    def __init__(self, name, scale=1.0, per=None):
        self.name, self.scale, self.per = name, scale, per


class field:
    """A field of the augment's spell itself (cooldownTime), its first rank."""
    def __init__(self, name):
        self.name = name


class rmult:
    def __init__(self, name, times=None):
        self.name, self.times = name, times


# Real League values for the Dragon Souls these augments grant; their augment spells carry no numbers.
INFERNAL_SOUL = {"trig_on": HIT, "trig_cd": 3, "trig_type": ADAPTIVE, "trig_radius": 300, "trig_flat": 80,
                 "trig_bonus_ad": 0.225, "trig_ap": 0.135, "trig_bonus_hp": 0.0275}
MOUNTAIN_SOUL = {"start_shield_flat": 180, "start_shield_bonus_ad": 0.16, "start_shield_ap": 0.12,
                 "start_shield_bonus_hp": 0.15}

# Bin SpellIDCD / PerSpellLockout: a lockout per spell. The wiki reads it as per cast instance; read here as each
# ability's own (Q, W, E, R by slot), which past games fit better (Magic Missile, Cruelty, Courage of the Colossus
# holders, 2026-12-06), and the bin names a cast instance "CastID" elsewhere (PerTargetPerCastIDCooldown).
PER_SPELL = "(SpellIDCD read as per ability: the wiki says per cast instance, past games fit per ability better)"

SPEC = {
    1001: {"note": "Juggernauting stacks from dealing and from receiving champion damage (client text), Stacks_Max "
                   "per level (7 until 26.23, 8 from 26.24): Adaptive Force builds up during the fight, one level's share per "
                   "stack; its Armor and Magic Resist at 2 levels. Held at 2 levels (the game file's MaxLevel), though the "
                   "game doesn't stop there: the wiki says it stacks infinitely and the owner's tooltips show a highest "
                   "level of 6 to 20 in a game. Kept because real holders do 2.4 points worse than their champion's average "
                   "while the simulator already reads -0.4 (12 champions, held-out), and with no cap the fight reaches past "
                   "20 levels (Garen's damage x6.5), so more stacks would widen the miss",
           "effects": {"stack_on": HIT, "stack_also_taken": 1, "stack_max": dv("Stacks_Max", times="MaxLevel"),
                       "stack_duration": dv("Stack_Duration"), "stack_af": lvl("Calc_AF", per="Stacks_Max")},
           "stats": {"armor": lvl("Calc_Defenses", 2), "mr": lvl("Calc_Defenses", 2)}},
    1002: {"effects": {"item_haste": dv("ItemHaste")}},
    1044: {"effects": {"slow_flat": dv("ExtraSlowAmount")},
           "note": "your slows take 75 more Move Speed off (wiki); counted for enemy movement and the weighted crowd "
                   "control count"},
    1004: {"effects": {"ability_amp": dv("DamageAmp"), "heal_shield_amp": dv("HealingAmp"), "no_ult": 1},
           "stats": {"ah": dv("Haste")}},
    1007: {"effects": {"ad_pct": dv("ADAmp")}},
    1011: {"effects": {"r_invuln": dv("InvulnDuration"), "r_invuln_cd": dv("Cooldown")}},
    1013: {"stats": {"hp": dv("Health")}, "effects": {"damage_amp": dv("DamageReduction", -1)}},
    1015: {"effects": {"heal_to_damage": dv("HealToDamageConversion")}},
    1018: {"effects": {"trig_on": IMMOBILIZE, "trig_cd": dv("SpellIDCD"), "trig_per_cast": 2, "trig_shield_": calc("TotalShield"),
                       "trig_shield_duration": 3},
           "note": "shield duration 3 s from the League wiki (the client spell carries none); its 5 s cooldown is each "
                   "ability's own " + PER_SPELL},
    1019: {"effects": {"ah_dash": dv("Haste"), "attack_dash_as": 1.25},
           "note": "attack_dash_as: on a kit that dashes with its attacks (Kalista) it grants 125% bonus attack speed "
                   "instead (League wiki notes, not in the augment's game data)"},
    1020: {"effects": {"low_heal_max_hp": dv("HealAmount"), "low_heal_threshold": dv("HealthThreshold"),
                       "low_heal_cd": dv("Cooldown"), "low_heal_over": dv("Duration")},
           "note": "healed over Duration seconds (lost if you die first); back at the fight's start as often as real "
                   "fights leave a Cooldown that long back"},
    1026: {"effects": {"ms_diff_amp": dv("BonusDamagePerMSDifference")}},
    1027: {"effects": {"trig_on": DASH, "trig_cd": dv("PerwaveDamageCD"), "trig_type": PHYS,
                       "trig_around_me": dv("ExplosionRadius"), "trig_": calc("Damage")},
           "note": "the trail is taken to hit enemies near where the dash ends"},
    # Mayhem's own spell (kiwi.bin Augment_ARAM_EtherealWeapon) holds Cooldown 1.5 on 16.23 and 16.24. The Mayhem tooltip
    # text hard-codes "1 second" (it doesn't read the value) and the wiki copies that text; Arena's spell also holds 1.5
    # and Arena's tooltip shows the value itself. The game's value is used; the 1 s text is the conflict noted.
    1029: {"effects": {"trig_on": ABILITY, "trig_cd": dv("Cooldown"), "trig_per_target": 1, "trig_onhit": 1},
           "note": "1.5 s per target: Mayhem's own game data. The Mayhem tooltip text and the wiki say 1 s; that text is "
                   "written out rather than read from the value, so the data value is used"},
    1036: {"effects": {"trig_on": ATTACK, "trig_onhit_aug": 1, "trig_max_hp": dv("PercentMaxHPDamagePer5Seconds"),
                       "trig_burn_ticks": dv("BleedDuration")},
           "note": "each attack's 5 s burn is dealt at once (its 5 ticks, one a second assumed, count for Infernal "
                   "Conduit's cooldown cut); the wiki's 'refreshes with each application' is not modeled"},
    1037: {"effects": {"heal_shield_power": dv("HealShieldAmp")}},
    1038: {"effects": {"open_amp": dv("DamageAmp"), "open_duration": dv("AugDuration"),
                       "trig_on": HIT, "trig_cd": 15, "trig_below": dv("HarvestThreshold"), "trig_type": ADAPTIVE,
                       "trig_flat_l1": 138, "trig_flat_l18": 188, "trig_bonus_ad": dv("ADRatio"), "trig_ap": dv("APRatio")},
           "note": "Dark Harvest: 50-100 by level + 11 per soul with the 8 starting souls, 15 s cooldown at level 18"},
    1046: {"effects": INFERNAL_SOUL, "note": "the augment carries no numbers; Infernal Soul's usual 80 + 22.5% bonus AD "
                                             "+ 13.5% AP + 2.75% bonus Health area hit every 3 s assumed"},
    1051: {"effects": {"trig_on": ATTACK, "trig_onhit_aug": 1, "trig_every": 4, "trig_count": 4, "trig_type": MAGIC, "trig_": calc("Damage")}},
    1054: {"effects": {"stack_on": ATTACK, "stack_onhit_aug": 1, "stack_max": 999, "stack_duration": dv("StackDuration"), "stack_ap": lvl("APGained"),
                       "stack2_on": ABILITY, "stack2_max": 999, "stack2_duration": dv("StackDuration"),
                       "stack2_ad": lvl("ADGained")}},
    1057: {"effects": MOUNTAIN_SOUL, "note": "the augment carries no numbers; Mountain Soul's usual shield "
                                             "(180 + 16% bonus AD + 12% AP + 15% bonus Health) at the start of a fight assumed"},
    1060: {"effects": {"trig_on": HIT, "trig_cd": 3, "trig_heal_flat": 100, "trig_heal_bonus_ad": 0.4,
                       "trig_heal_ap": 0.3, "trig_heal_bonus_hp": 0.075},
           "note": "the augment carries no numbers; Ocean Soul's heal with the wiki's Mayhem base of 100 (Rift 160) "
                   "+ 40% bonus AD + 30% AP + 7.5% bonus Health every 3 s while hitting assumed"},
    1061: {"effects": {"trig_on": TIMER, "trig_cd": dv("BaseCooldown"), "trig_type": ADAPTIVE, "trig_radius": 150,
                       "trig_": calc("Damage")}},
    1062: {"effects": dict(**{k: v for k, v in INFERNAL_SOUL.items()}, trig_scale=0.5,
                           **{k: v * 0.5 for k, v in MOUNTAIN_SOUL.items()}),
           "note": "3 of the 6 souls at random: Infernal and Mountain Soul at half strength stand in"},
    1063: {"effects": {"dash_armor": dv("ResistsPerStack", 5), "dash_mr": dv("ResistsPerStack", 5)},
           "note": "full stacks (5) assumed for champions with a dash"},
    1067: {"spell_bind": "any", "effects": {"trig_on": BOUND, "trig_heal_": calc("HealAmount", 1.25)},
           "note": "on your strongest basic ability; the heal's bonus for long cooldowns averages +25%"},
    1068: {"stats": {"ah": dv("AbilityHaste")}},
    1071: {"effects": {"range_melee": dv("MeleeRangeIncrease"), "range_ranged": dv("RangedRangeIncrease")}},
    1074: {"effects": {"shrink": dv("DamageReduction"), "shrink_duration": 3}},
    1077: {"stats": {"crit": dv("CritChance")}, "effects": {"crit_lifesteal": dv("HealPercentage")}},
    1079: {"effects": {"stack_on": ATTACK, "stack_max": dv("StackCap"), "stack_duration": dv("Duration"),
                       "stack_as": lvl("ASMelee"), "stack_as__ranged": lvl("ASRanged"), "as_cap": dv("ASCap"),
                       "stack2_on": HIT, "stack2_max": dv("MaxStacks"), "stack2_duration": dv("BuffDuration"),
                       "stack2_af_l1": dv("MinAdaptivePerStack"), "stack2_af_l18": dv("MaxAdaptivePerStack"),
                       "stack2_full_vamp": dv("HealingPercent"), "stack2_full_vamp__ranged": dv("RangedHealingPercent")},
           "note": "Lethal Tempo's bolt at 6 stacks isn't modeled; ranged champions get its ranged attack speed "
                   "(8-12% a stack) and Conqueror's ranged heal (8%)"},
    1080: {"stats": {"crit": dv("CritChance")},
           "effects": {"crit_defend": dv("DamageReduction"), "crit_defend_cap": dv("MaxChance")}},
    1081: {"effects": {"stack_on": ATTACK, "stack_onhit_aug": 1, "stack_max": dv("MaxStack"), "stack_duration": dv("StackDuration"),
                       "stack_ms": dv("MSPerHit"), "ms_to_as": dv("MSToASConversion")}},
    1084: {"stats": {"armor_pen": dv("PercentPen"), "magic_pen_pct": dv("PercentPen")}},
    1087: {"effects": {"typhoon_ad": dv("ADRatio")}},
    1088: {"effects": {"r_refresh_cd": dv("Cooldown")}},
    1204: {"effects": {"permanent_stack_amp": 1.0, "permanent_stack_from_level": 6},
           "note": "the description's +100% permanent stacks from abilities, for stacks gained after it is taken: the "
                   "champion's assumed level-18 stacks (kit stats that grow from 0, one level's worth a level, and "
                   "stack_adds hits such as Nasus Q) grow by (level - 6) / 17 of themselves. Level 6 is the average pick "
                   "level in the archive (augment screens at 1, 7, 11, 15; 8 of 42 holders took it on the first, 33 on "
                   "the second, 1 on the third, reading the archive's augment order as pick order). Offered only to "
                   "champions with such stacks (its pool); not augment or item stacks (patch 26.14)"},
    1092: {"stats": {"crit": dv("CritChance")}, "effects": {"item_crit_damage": dv("CritDamage"), "item_crit_cd": dv("SpellIDCD")}},
    1073: {"effects": {"dash_ms": dv("MSAmount"), "dash_ms_duration": dv("BuffDuration")},
           "note": "after a dash, leap or blink ability, or as your stealth ends; a new one restarts the time"},
    1098: {"effects": {"ms_per_ah": dv("AbilityHasteToMSConversion")}},
    1103: {"effects": {"ah_q": dv("QAbilityHaste")}},
    1112: {"effects": {"r_unstoppable": dv("UnstoppableDuration"), "r_unstoppable_cd": dv("Cooldown")}},
    1113: {"effects": {"snipe_refund": dv("ReducedCooldownPercent"), "snipe_range": dv("SnipeDistance")}},
    1115: {"effects": {"range_melee": dv("MeleeRangeIncrease"), "range_ranged": dv("RangedRangeIncrease")}},
    1118: {"stats": {"crit": dv("CritChance")}, "effects": {"heal_shield_crit": dv("CritHeal")}},
    1129: {"effects": {"onhit_phys_ap": dv("APRatio")}},
    1134: {"effects": {"sword_ad": dv("BonusAD"), "sword_hp": dv("BonusHP"), "sword_as": dv("BonusAS"),
                       "sword_lifesteal": dv("BonusLifesteal"), "sword_ms": dv("BonusMS"),
                       "sword_range": dv("MeleeAttackRange"), "sword_floor": dv("ExtraStackAttackRangeFloor"),
                       "sword_ceiling": dv("ExtraStackAttackRangeCeiling")}},
    1136: {"effects": {"cc_af": 80, "stack_on": IMMOBILIZE, "stack_max": 99, "stack_cd": dv("SpellIDCD"), "stack_per_spell": 1,
                       "stack_af": dv("AdaptiveForce")},
           "note": "8 stacks from earlier fights assumed for champions that can immobilize; its 5 s cooldown is each "
                   "ability's own " + PER_SPELL},
    1138: {"stats": {"omnivamp": dv("Omnivamp")}},
    1149: {"effects": {"trig_on": IMMOBILIZE, "trig_cd": dv("Cooldown"), "trig_type": MAGIC,
                       "trig_around_me": dv("DamageRadius"), "trig_flat_l1": dv("StartingBaseDamage"),
                       "trig_flat_l18": dv("MaxBaseDamage"), "trig_bonus_hp": dv("HealthRatio", 0.01)},
           "note": "Aftershock's burst only; its resists and Glacial Augment's slows aren't modeled"},
    1150: {"effects": {"ah_w": dv("WAbilityHaste")}},
    1151: {"effects": {"ah_e": dv("EAbilityHaste")}},
    # Wooglet's Witchcap: the Rod it gives is an item in the build (and is built into Rabadon's), so no stats of its
    # own (real games: +60 AP read +22-25% too high with Rabadon's or Zhonya's); a finished quest is the wooglets item.
    1156: {"note": "no stats of its own: the Needlessly Large Rod it gives is an item in the build, and a finished "
                   "quest is the Wooglet's Witchcap item (wooglets) in place of Rabadon's and Zhonya's"},
    1170: {"effects": {"range_melee": dv("MeleeRangeIncrease"), "range_ranged": dv("RangedRangeIncrease")}},
    1180: {"effects": {"start_shield_ap": dv("APRatio")}},
    1194: {"effects": {"r_cc": dv("PolyDuration"), "r_cc_cd": dv("PolyCooldown")}},
    1195: {"effects": {"ms_pct": dv("MovespeedMod"), "damage_amp": 0.2},
           "note": "you are tiny, so 20% (of 10-30%) bonus damage by size assumed"},
    1205: {"effects": {"ad_to_ap": dv("ConversionRate"), "ap_amp": dv("APAmp")}},
    1206: {"effects": {"ap_to_ad": dv("ConversionRate"), "ad_pct": dv("ADAmp")}},
    1329: {"effects": {"mark_given": 1, "mark_ah": dv("Haste"), "mark_extra_": calc("SnowballDamage"),
                       "mark_extra_type": MAGIC},
           "note": "Mark's cooldown and extra magic damage (the tooltip tags it magic); its slow, knock-up and passing "
                   "through minions aren't modeled"},
    1358: {"effects": {"mark_given": 1, "mark_ah": dv("AbilityHaste"), "mark_true_": calc("TrueDamage"),
                       "mark_bounce_amp": dv("DamageAmp"), "mark_bounce_cdr": dv("CDRefundOnBounce"), "mark_bounces": 0},
           "note": "Mark's cooldown and extra true damage; each wall bounce adds 20% damage and refunds 30% of the "
                   "cooldown, at mark_bounces bounces a throw on average: 0, since the archive gap Pinball holders show "
                   "(sim lift about 4 of the real 11 points) is shared by Snowday, which has no bounces, so it is Mark "
                   "landing less often in the simulator, not bounces (fitting bounces would need 2 a throw)"},
    2088: {"effects": {"mark_given": 1, "mark_ah": dv("AH"), "mark_amp": dv("DamageAmp")},
           "note": "Mark's cooldown and 100% more damage (on the whole hit, with other Snowball augments' extra "
                   "damage, assumed)"},
    1211: {"effects": {"r_window": dv("MarkDuration"), "r_window_amp": dv("DamageStorePercentage"),
                       "r_window_cd": dv("Cooldown"), "r_window_true": 1},
           "note": "the stored share of post-mitigation damage detonates as true damage (League wiki); "
                   "dealt as it builds rather than all at the end"},
    1214: {"effects": {"spin_amp": lvl("SpinDamageAmp"), "spin_amp_r": lvl("{90a024ae}"), "spin_ah": dv("SpinHaste")},
           "note": "spinning abilities from the League wiki's list (flagged spinning in champion_overrides.json); "
                   "spinning passives (Katarina, Nocturne, Sylas) are left out"},
    1220: {"effects": {"trig_on": ATTACK, "trig_cd": 2, "trig_count": 3, "trig_scale": 1.25, "trig_type": PHYS,
                       "trig_can_crit": 1, "trig_onhit": dv("OnHitRatio"), "trig_": calc("DamagePerBolt")},
           "note": "an 8 s cooldown per direction, so about one volley every 2 s; 3 of the 5 bolts hitting, "
                   "at +25% for distance, assumed"},
    1301: {"effects": {"invuln_every": dv("BaseCD"), "invuln_first": dv("InitalDelay"),
                       "invuln_duration": dv("InvulnerabilityDuration")}},
    1305: {"effects": {"ms": dv("MovementSpeed")}},
    1308: {"effects": {"trig_on": TIMER, "trig_cd": dv("Cooldown"), "trig_range": dv("AcquisitionRange"),
                       "trig_type": ADAPTIVE, "trig_scale": 1.6, "trig_": calc("SingleFireDamage")},
           "note": "three flames, the second and third at 30%"},
    1310: {"effects": {"trig_on": ATTACK, "trig_onhit_aug": 1, "trig_chance": 0.3, "trig_type": PHYS, "trig_": calc("BasicAttackDamage"),
                       "trig2_on": ATTACK, "trig2_cd": field("cooldownTime"), "trig2_type": PHYS, "trig2_": calc("TotalDamage"), "trig2_behind": 0.3,
                       "trig2_behind_crit": 1.55,
                       "death_blast_max_hp": dv("FearDamage"), "death_blast_radius": dv("FearRadius"),
                       "death_blast_cc": dv("FearDuration")},
           "note": "Backstab on about 30% of attacks (from behind, assumed); Deceive's empowered attack once per cooldown "
                   "(its stealth and teleport aren't), critting for 155% plus bonus crit damage on the same 30%; "
                   "Hallucinate's death blast (max Health true damage, fear)"},
    1314: {"effects": {"stack_on": SHIELD, "stack_max": 1, "stack_cd": dv("Cooldown"),
                       "stack_duration": dv("ShieldDuration"), "stack_af": lvl("AdaptiveAmp")}},
    1315: {"effects": {"trig_on": DASH, "trig_cd": dv("Cooldown"), "trig_shield_": calc("ShieldAmount"),
                       "trig_shield_duration": dv("ShieldDuration")}},
    1322: {"effects": {"stack_on": KILL, "stack_max": 1, "stack_duration": dv("BuffDuration"),
                       "stack_as": dv("ASBuff")}},
    1323: {"note": "the 6 s cooldown is each ability's own " + PER_SPELL.replace("SpellIDCD", "PerSpellLockout"),
           "effects": {"trig_on": IMMOBILIZE, "trig_cd": dv("PerSpellLockout"), "trig_per_cast": 2,
                       "trig_type": MAGIC, "trig_radius": dv("Radius"), "trig_": calc("TotalDamage")}},
    1324: {"effects": {"heal_shield_power": dv("InitialHS", 0.01), "hsp_per_resist": dv("ConversionRate", 0.01)}},
    1325: {"effects": {"true_extra": dv("TrueDamagePerc"), "true_extra_ranged": 0.15,
                       "hp_mult": dv("HPReductionPerc", -1)},
           "note": "read as 30% less max Health and 25% (ranged 15%) of your damage again as true damage"},
    1328: {"stats": {"crit": dv("CritChance")},
           "effects": {"stack_on": CRIT, "stack_max": dv("MaxStack"), "stack_duration": dv("BuffDuration"),
                       "stack_as": dv("ASPerStack")}},
    1331: {"effects": {"heal_shield_power": dv("HSAmp")}, "note": "the Empyrean Promise summoner spell isn't modeled"},
    1056: {"effects": {"mana_to_hp": 0.5}, "note": "50% of max mana as Health (mana champions only)"},
    1311: {"effects": {"cost_mult": 1, "overflow_amp": dv("InitialAmpPercent", 0.01), "overflow_amp_per_mana": 0.00005},
           "note": "mana costs double; damage, heals and shields 10% + 0.5% per 100 max mana more effective"},
    2016: {"effects": {"onhit_mana": dv("ManaPercentDamagePercent"), "onhit_mana_ranged": rmult("Calc_Damage")},
           "note": "on-hit magic damage of 7% max mana (80% when ranged); its crits and the 300-mana-spent upgrade aren't modeled"},
    1332: {"effects": {"ms_pct": 0.25, "cast_hp_cost": dv("SpellHealthCost"), "vamp_missing": dv("MaxOmnivamp")},
           "stats": {"ap": lvl("APPerLevel")},
           "note": "20% Omnivamp grows with missing Health, full at 30% Health; Move Speed (up to 50%) is read as 25%"},
    1333: {"effects": {"lifeline_max_hp": dv("ShieldRatio"), "lifeline_threshold": dv("HealthThreshold"),
                       "lifeline_duration": dv("Duration")}},
    1335: {"effects": {"trig_on": HIT, "trig_cd": dv("TimerDuration"), "trig_per_target": 1, "trig_type": MAGIC,
                       "trig_": calc("ReaperDamage")}},
    1336: {"requires_item": "infinity_edge", "effects": {"crit_damage_per_crit": 0.25},
           "note": "random bonus crit damage up to 50% of crit chance: 25% of crit chance on average"},
    1344: {"effects": {"r_shield_max_hp": dv("MaxHealthShield"), "r_omnivamp": dv("OmniVamp"),
                       "r_buff_duration": dv("AugDuration"), "r_buff_cd": dv("Cooldown")}},
    1345: {"effects": {"kill_blast_cur_hp": dv("PercentCurrentHealthDamage"), "kill_blast_radius": dv("AoERadius")}},
    1349: {"effects": {"ah_r": dv("AH"), "r_reset_basics": 1, "r_basic_ah": dv("AdditionalHaste"),
                       "r_basic_ah_duration": dv("BuffDuration"), "r_awaken_cd": dv("Cooldown")}},
    1356: {"stats": {"crit": dv("CrtiChance")},
           "effects": {"trig_on": CRIT, "trig_cd": dv("Cooldown"), "trig_type": MAGIC, "trig_count": 1,
                       "trig_count_per_crit": dv("AdditionalMisDivision"), "trig_": calc("Damage"),
                       "trig_ad": dv("ADRatio"), "trig_ap": dv("APRatio")}},
    1373: {"effects": {"ms_pct": dv("MoveSpeedAmpPerStack", 10)}, "stats": {"ah": dv("HastePerStack", 10)},
           "note": "10 takedowns assumed"},
    1375: {"effects": {"cc_hp": 400}, "note": "about 20 immobilizes over a game assumed (only for champions that can immobilize)"},
    1388: {"stats": {"ah": 90}, "note": "60 + 3 per takedown, 10 takedowns assumed"},
    1389: {"effects": {"adaptive_amp": dv("AFAmp")}},
    1390: {"stats": {"ap": 100},
           "effects": {"stack_on": ABILITY, "stack_max": 999, "stack_cd": dv("ProcCooldown"), "stack_ap": dv("APPerProc")},
           "note": "100 AP from earlier fights assumed (40 to start as a second augment, plus stacks)"},
    1402: {"effects": {"adaptive_flat": 60}, "stats": {"hp": 400}, "note": "4 stat anvils at about 15 Adaptive Force and 100 Health each"},
    1403: {"effects": {"adaptive_flat": 45}, "stats": {"hp": 300}, "note": "3 stat anvils at about 15 Adaptive Force and 100 Health each"},
    1404: {"effects": {"shard_ap": 15, "shard_ad": 11}, "stats": {"hp": 110},
           "note": "2 Silver stat anvils (wiki shard values): one damage shard (15 AP or 11 AD) and one Health shard (110); which two shards is an estimate"},
    1413: {"effects": {"ah_r": dv("UltimateHaste"), "r_reduction": lvl("DamageMitigation"),
                       "r_reduction_duration": 2, "r_reduction_cd": dv("AugmentCooldown")},
           "note": "the taunt isn't modeled"},
    1415: {"stats": {"crit": dv("CrtiChance")},
           "effects": {"trig_on": ABILITY, "trig_cd": dv("Cooldown"), "trig_type": MAGIC, "trig_count": 1,
                       "trig_count_per_crit": dv("AdditionalMisDivision"), "trig_": calc("Damage")}},
    1416: {"effects": {"trig_on": HIT, "trig_cd": 8, "trig_type": MAGIC, "trig_radius": 400, "trig_flat_l1": 30,
                       "trig_flat_l18": 150, "trig_ap": 0.15},
           "note": "the augment carries no numbers; a chain lightning of 30-150 + 15% AP every 8 s assumed"},
    1421: {"effects": {"trig_on": TIMER, "trig_cd": dv("BaseCD"), "trig_first": 15, "trig_around_me": dv("Radius"),
                       "trig_cc": dv("CharmDuration")}},
    1996: {"effects": {"spellblade_max_hp": dv("DamageMaxHP"), "spellblade_heal_max_hp": dv("HealMaxHP")}},
    2005: {"effects": {"trig_on": HIT, "trig_cd": 8, "trig_first": 5, "trig_count": 10, "trig_type": PHYS, "trig_around_me": 600,
                       "trig_": calc("Calc_Damage_Per_Shot")},
           "note": "S Style about every 8 s while fighting assumed, the first after 5 s of building Style"},
    2006: {"effects": {"exec_flat": 0.04, "exec_bonus_hp": 0.00001, "exec_base_ad": 0.00055,
                       "exec_blast_": calc("Calc_Damage"), "exec_heal_": calc("Calc_Heal")}},
    2009: {"stats": {"as": dv("BaseAttackSpd"), "crit": dv("BaseCritChance")},
           "effects": {"as_per_ap": dv("ASAPRatio"), "crit_per_ap": dv("CritAPRatio")}},
    2010: {"stats": {"crit": 0.25}, "effects": {"crit_onhit_extra": dv("AdditionalOnHitCount")}},
    2018: {"effects": {"cdr": 0.1, "as_to_ah": dv("Haste_Per_AS")}},
    2024: {"effects": {"ah_per_crit": dv("CritToHasteConversion", 100)}},
    2054: {"spell_bind": "missile", "effects": {"spell_extra_targets": dv("Bolt"), "spell_extra_amp": dv("ReducedDamageIndex"),
                                                "spell_ah": 30},
           "note": "on your strongest missile ability; 30 of its 10-50 ability haste assumed"},
    2062: {"spell_bind": "aoe", "effects": {"spell_recast": 0.6},
           "note": "on your strongest area ability (the strongest damaging basic ability when none is an area); the copy lands where you aim, so 60% of its damage again assumed"},
    2065: {"spell_bind": "any", "effects": {"spell_fear": dv("MaximumFearDuration"), "spell_fear_radius": dv("FearRange")}},
    2055: {"spell_bind": "missile",
           "effects": {"multishot_q1": 50, "multishot_q2": 300, "multishot_q3": 1000, "multishot_q4": 3000,
                       "multishot_q5": 7000, "multishot_q6": 15000, "multishot_uptime": 0.5,
                       "spell_repeat_amp": dv("DamageDeductionRatio")},
           "note": "on your strongest missile ability: one more missile per quest tier, fanned out in a cone (wiki); "
                   "tier k once it has hit champions (50, 250, 700, 2000, 4000, 8000 more) / its base cooldown times "
                   "(MultishotQuest milestones); a cast each cooldown for half the game so far, one champion hit a cast, "
                   "assumed; other enemies within 400 of the target take a missile each, the rest hit the target again "
                   "for 30% (DamageDeductionRatio)"},
    2072: {"spell_bind": "missile", "effects": {"spell_extra_targets": 2, "spell_extra_amp": 1, "spell_split_far": 1, "spell_ah": 30},
           "note": "on your strongest missile ability: it splits in two past its range, and the split missiles apply its "
                   "full effects to other enemies they hit (wiki; the game's 30% DamageDeductionRatio is only for the "
                   "same enemy hit again), so they deal its full-range damage (Javelin Toss); 2 other enemies hit by "
                   "them and 30 of its 10-50 ability haste (AHMin, AHMax) assumed"},
    1006: {"effects": {"trig_on": TIMER, "trig_cd": field("cooldownTime"), "trig_type": PHYS, "trig_": calc("Damage"),
                       "waltz_hits": dv("TotalHits"), "waltz_cap": 6, "waltz_onhit": 0.5, "waltz_every": 0.25,
                       "waltz_range": field("castRange")},
           "confidence": "approx",
           "note": "summoner spell: 8 blinks (TotalHits) over 1.75 s, the target first and last, the rest to the nearest "
                   "other enemy; damage capped at 6 blinks' worth and on-hit at 50% (League wiki); untargetable and "
                   "unable to act while it lasts. Cooldown 76.5 s (game file) with the Mayhem aura's summoner spell "
                   "haste = 45 s (wiki). ASSUMPTIONS: the blinks land at once; the cap is spread evenly over the blinks"},
    2129: {"spell_bind": "terrain", "effects": {"terrain_": calc("TickDamage", 4), "terrain_ult_mult": 3, "terrain_radius": 300,
                                                "spell_ah": 40},
           "confidence": "approx",
           "note": "on the ability that raises terrain (Trait_CreateTerrain): enemies near the terrain take TickDamage x 4 "
                   "(20-180 + 20% AP, wiki), x3 on an ultimate; ASSUMPTIONS: every enemy within 300 of where it's cast takes "
                   "all 4 ticks, and 40 of its 20-60 ability haste (AHMin, AHMax)"},
    2073: {"spell_bind": "any", "effects": {"spell_vamp": dv("Lifesteal")}},
    2076: {"stats": {"armor": dv("AdditionalARMR"), "mr": dv("AdditionalARMR")}, "effects": {"adaptive_resist": 20},
           "note": "AdditionalARMR Armor and Magic Resist (not a first augment), plus about 20 from stacks (assumed), "
                   "each stack Armor or Magic Resist by the struck enemy's damage type (client text): split by the "
                   "enemy team's physical share"},
    2077: {"spell_bind": "cc", "effects": {"trig_on": IMMOBILIZE, "trig_bound": 1, "trig_type": MAGIC, "trig_": calc("Damage"),
                                           "trig_heal_": calc("Heal", 1.325), "trig_heal_once": 1},
           "note": "on one immobilizing ability (IsAbilityAugment, wiki: 'Upgrades one of your champion's abilities'): "
                   "damage to each enemy it immobilizes, one heal per cast (wiki 'heal you'; ASSUMPTION: the game file's "
                   "Missile_Return could carry one heal per enemy, unverified in game); the heal's +15-50% for long "
                   "cooldowns (BonusHealingPercent_Min/Max) averages +32.5% (the cooldown thresholds aren't in the game files)"},
    2083: {"stats": {"lethality": 24, "magic_pen": 24}, "note": "8 teeth assumed"},
    2087: {"effects": {"archmage": dv("RefundPercent")}},
    2091: {"effects": {"trig_on": TIMER, "trig_cd": dv("Cooldown"), "trig_cd_cut_per_outer": dv("BaseCDRPercent"),
                       "trig_cd_min": 3, "trig_type": PHYS, "trig_around_me": 460, "trig_inner_radius": 240,
                       "trig_inner_scale": dv("InnerRadiusDamageMod"), "trig_": calc("FullDamage"),
                       "trig_heal_missing": dv("BaseHealPercent")},
           "note": "460 outer and 240 inner radius, and the 3 s cooldown floor, from the League wiki (the client "
                   "spell carries none); the inner ring takes 50% and only enemies on the outer edge heal you"},
    # trig_chance: the share of Vitals real players hit, FITTED (not a game value): with every Vital hit, holders'
    # true share of their own damage ran 14.2 points above real (101 archived holders, vs the same champions'
    # other players; both halves of the games -14.4/-14.0); 0.5 left -3.6, 0.25 +2.9, so 0.36 (2026-12-11).
    2098: {"effects": {"trig_on": HIT, "trig_cd": 4, "trig_per_target": 1, "trig_type": TRUE, "trig_max_hp": 0.075,
                       "trig_heal_": calc("VitalHeal"), "trig_heal_missing": dv("MissingHealthHeal"),
                       "trig_chance": 0.36},
           "note": "each enemy's next Vital 4 s after its last one is used (wiki: a new Vital appears 4 s later), at 6% "
                   "+ one 1.5% stack assumed; 36% of Vitals hit, fitted on archived holders' true damage share"},
    2100: {"spell_bind": "any", "effects": {"spell_ah": dv("AbilityHasteReward"), "quest_hits_l1": 10, "quest_hits_l2": 30,
                                            "quest_hits_per_min": 1.5, "quest_from_minute": 0.5},
           "note": "the reward haste on the ability its card names (else the strongest basic ability), per quest level: "
                   "level 1 after 10 champion hits with it, level 2 after 30 more (SpecializedRecursionQuest milestones "
                   "10 and 30; up to 160, MaxAbilityHasteReward); about 1.5 hits a minute from the first augment round "
                   "(median of Nico's in-game Quest Progress reads, 6 games 2026-12-14 to 12-20), so level 1 from about "
                   "minute 7 and level 2 only past minute 27, after the levels the simulator plays"},
    2103: {"effects": {"trig_on": ABILITY, "trig_cd": dv("PerTargetPerCastIDCooldown"), "trig_per_target": 1, "trig_per_cast": 1,
                       "trig_min_range": dv("SnipeDistance"), "trig_type": MAGIC, "trig_scale": 1.3,
                       "trig_": calc("Damage")},
           "note": "ability hits from over 600 away, once per enemy per cast (PerTargetPerCastIDCooldown); +30% for "
                   "distance assumed"},
    2107: {"effects": {"revive_frac": lvl("Calc_Revive_Max_Health"), "revive_delay": dv("Revive_Duration"),
                       "revive_af": lvl("Calc_AdaptiveForce"), "revive_vamp": lvl("Calc_Omnivamp"),
                       "revive_cd": dv("Cooldown"), "revive_stacks": dv("Stacks_Max"), "revive_stack_time": dv("Stacks_Duration")},
           "note": "revives only at Stacks_Max stacks (one per attack, or per ability cast, that strikes a champion; all "
                   "lost Stacks_Duration seconds after the last: ASSUMPTION, the text doesn't say whether stacks refresh) "
                   "and when back from its Cooldown (drawn at the fight's start like other cooldowns)"},
    2109: {"spell_bind": "dash", "effects": {"trig_on": BOUND, "trig_type": MAGIC, "trig_around_me": 300,
                                             "trig_": calc("SnapDamage")}},
    2111: {"spell_bind": "buff", "effects": {"spell_amp": dv("DamageMultiplier")}},
    2115: {"effects": {"trig_on": TIMER, "trig_cd": dv("Cooldown"), "trig_around_me": dv("Cast_Radius"),
                       "trig_type": MAGIC, "trig_cc": dv("Stun_Duration"), "trig_": calc("Calc_Damage"),
                       "trig_shield_": calc("Calc_Shield"), "trig_shield_duration": dv("Shield_Duration")}},
    2116: {"spell_bind": "any", "effects": {"spell_amp": dv("DamageAmpReward", 0.01)},
           "note": "quest assumed done: the reward damage on your strongest basic ability"},
    2118: {"stats": {"ah": dv("Haste")}, "effects": {"ult_only_haste": 1}},
    2127: {"effects": {"item_damage_amp": lvl("Calc_Damage_Amp")}},
    2131: {"effects": {"trig_on": CHANNEL, "trig_shield_": calc("Calc_Shield")}},
    2132: {"stats": {"omnivamp": 0.1}, "effects": {"omnivamp_per_ap": 0.00035}},
    2134: {"effects": {"zone_duration": dv("Buff_Duration"), "zone_amp": lvl("{2a606923}"),
                       "zone_basic_ah": dv("ZoneAbilityHaste")},
           "note": "a summoner spell cast as the fight opens, its cooldown starting when the zone ends, so once per "
                   "fight; you stay in the zone its whole duration; its missiles (30% of damage dealt, the spell's "
                   "unnamed calculation, as magic damage) as 30% more of your own damage; its Move Speed isn't modeled"},
    2135: {"effects": {"nail_dmg": lvl("DamagePerStack"), "nail_ms": dv("MSPerStack"), "nail_ms_duration": 3},
           "note": "Nails from attacks during the ability the game tags Trait_AttackBuff_Duration (the champions it is offered on all have one), over that ability's buff or effect duration; with two tagged the later in Q, W, E, R order (the ultimate when tagged: Zeri R, Nico in game; Nilah Q+W and Warwick W+E unverified); the move speed lasts 3 s (tooltip); the spell's ASPerStack value, not in the tooltip, is left out"},
    2136: {"spell_bind": "any", "effects": {"spell_amp": 0.15}, "note": "about 3 Friendship stacks assumed"},
    2138: {"effects": {"adaptive_resist": 24},
           "note": "2 stacks of 12 assumed, each Armor or Magic Resist by the struck enemy's damage type (client text): "
                   "split by the enemy team's physical share"},
    2139: {"effects": {"trig_on": TAKEN, "trig_taken": lvl("{86966509}"), "trig_type": PHYS,
                       "trig_around_me": dv("Radius"), "trig_": calc("Calc_Damage")}},
    # Bolstered (DoubleDefense, an ability augment): the bound ability's shield grows from 0% at full Health to
    # BonusRatioMax at MinHealthThreshold Health and below (kiwi.bin; wiki "by target's missing health 0 to 70").
    2144: {"spell_bind": "shield", "effects": {"bound_shield_amp": dv("BonusRatioMax"), "bound_shield_amp_hp": dv("MinHealthThreshold")},
           "note": "on one ability that shields; ASSUMPTION: an ally's shield grows by your own missing Health (the ally's isn't tracked outside the 5v5 care pick)"},
    1025: {"effects": {"death_blast_max_hp": dv("PercentMaxHPDamage"), "death_blast_radius": dv("ExplosionRadius")}},
    1034: {"effects": {"spell_shield_cd": dv("Cooldown")}},
    1152: {"requires_item": "heartsteel", "stats": {"hp": 800},
           "note": "the simulator's Heartsteel stands in for 400 stacks; tripled, that's 800 more Health"},
    1320: {"requires_item": "collector", "effects": {"execute": dv("ExecutionInc", 5)},
           "note": "five executes assumed (+2.5% threshold); the Gold has no effect"},
    1326: {"effects": {"takedown_stealth": dv("StealthDuration"), "takedown_stealth_cd": dv("Cooldown")},
           "note": "a takedown makes you invisible, which re-arms passives that need you unseen (Kha'Zix Unseen Threat; "
                   "Nico 2026-12-10); the invisibility's own effect on enemy targeting and its move speed aren't modeled"},
    2099: {"effects": {"kill_reset_basics": dv("Windup_Duration")},
           "note": "every takedown, kills and assists alike (client text: 'Champion takedowns'), leaves an Essence that is "
                   "always picked up; its Movement Speed isn't modeled"},
    2123: {"spell_bind": "any", "effects": {"bound_reset_on_cast": 1}},
    2140: {"requires_item": "ravenous", "effects": {"ability_cleave_cd": dv("Cooldown")},
           "note": "the Gold has no effect"},
    # Season 3 augments (Pentakill's HEAVY, POWER, THRASH, DOOM are live from 26.21).
    3170: {"effects": {"ah_q": 20, "amp_q": 0.1},
           "note": "HEAVY: the augment carries no numbers; its tooltip's 20 haste, 10% damage and 10% healing "
                   "and shielding on Q"},
    3171: {"effects": {"ah_w": 20, "amp_w": 0.1},
           "note": "POWER: the augment carries no numbers; its tooltip's 20 haste, 10% damage and 10% healing "
                   "and shielding on W"},
    3172: {"effects": {"ah_e": 20, "amp_e": 0.1},
           "note": "THRASH: the augment carries no numbers; its tooltip's 20 haste, 10% damage and 10% healing "
                   "and shielding on E"},
    3173: {"effects": {"ah_r": 20, "amp_r": 0.1},
           "note": "DOOM: the augment carries no numbers; its tooltip's 20 haste, 10% damage and 10% healing "
                   "and shielding on R"},
    3018: {"stats": {"crit_damage": lvl("{d130a2db}"), "ad": dv("FlatAD")},
           "effects": {"bonus_ad_pct": lvl("{cdab7380}"), "as_to_crit": lvl("{5615d931}"),
                       "as_crit_rate": dv("ConversionCritNum", 100)}},
    3048: {"stats": {"ad": 60},
           "effects": {"trig_on": ATTACK, "trig_cast_window": dv("BounceProcDuration"), "trig_type": PHYS, "trig_onhit": 1,
                       "trig_ad": lvl("{7a4416b1}")},
           "note": "the next attack within 10 s of an ability cast bounces to a second enemy; 2 quest levels "
                   "(+60 AD) assumed"},
    3163: {"effects": {"butterfly_max": 7, "butterfly_": calc("SingleFireDamage"), "butterfly_repeat": 0.75},
           "note": "each heal or shield on an ally gathers a Butterfly; at 7 (the spell's unnamed 7 constant, assumed to be "
                   "MaxButterfly) the next damage to an enemy fires them all, the first at SingleFireDamage and the rest at "
                   "75% (RepeatDamageMod). No cooldown between volleys assumed (none in the augment spell). Butterflies are "
                   "kept between fights: a fight starts with 0-6 at even odds (assumed)"},
    1401: {"effects": {"trig_on": TIMER, "trig_cd": 76.5, "trig_around_me": dv("AoERadius"), "trig_cc": dv("KnockbackDuration"),
                       "trig_grow_hp_": calc("TotalBonusHealth"), "trig_grow_duration": dv("BuffDuration")},
           "note": "summoner spell (76.5 s cooldown from the spell's Cooldown), cast once enemies are within its radius: "
                   "knocks them up for 1 s and gives max Health for 7 s. The knock-up counts as a stun; abilities that need "
                   "an airborne target (Yasuo R) aren't gated on it in the simulator"},
    3079: {"effects": {"dance_duration": dv("Buff_Duration"), "dance_min_hp": dv("MinHealth"), "dance_heal_": calc("Calc_Heal"),
                       "dance_cd": 120},
           "note": "A Dance with Death (summoner spell, 120 s cooldown from the spell's Cooldown): Unkillable for 5 s; a "
                   "takedown in that time heals, else you die. Assumed cast on the hit that would kill; the blink and the "
                   "20 s cooldown refund (longer than a fight) are left out"},
    3086: {"effects": {"trig_on": ABILITY, "trig_cd": lvl("{4b11fb1c}"), "trig_type": MAGIC,
                       "trig_radius": dv("AoE_Radius"), "trig_": calc("Calc_Damage"), "trig_onhit": 0.4, "trig_onhit_times": 4},
           "note": "the hive's damage lands at once, with its 4 on-hit applications at 40% (wiki); its slow isn't modeled"},
    3049: {"effects": {"trig_on": ATTACK, "trig_cast_window": dv("Cooldown"), "trig_type": PHYS,
                       "trig_radius": dv("AOEStartSize"), "trig_radius_per_armor": dv("AOEScalePercentPerArmor"),
                       "trig_": calc("ArmorDamage")},
           "note": "the next attack within 10 s of an ability cast is empowered, with no cooldown (the game file names "
                   "that 10 s window Cooldown; wiki and client text: 'your next basic attack within 10 seconds'); the "
                   "area grows 0.5% per armor (game files AOEScalePercentPerArmor, read as its radius)"},
    3088: {"spell_bind": "any", "effects": {"trig_on": ATTACK, "trig_cd": 5, "trig_type": MAGIC, "trig_": calc("Calc_Damage")},
           "note": "a marked enemy attacked about every 5 s; the cooldown refund isn't modeled"},
    3036: {"stats": {"mana": 850},
           "effects": {"trig_on": ABILITY, "trig_every": 2, "trig_per_target": 1, "trig_cd": dv("ManaGainCD"),
                       "trig_type": MAGIC, "trig_max_mana": 0.1},
           "note": "every second ability hit on an enemy counts as two abilities in time; 10% of max mana as damage "
                   "(the tooltip's value); max mana +850, the median of 7 tooltip totals after minute 10 in the owner's games "
                   "(175 to 1,450, 34 procs of ManaGain 25; was 250 assumed)"},
    3085: {"spell_bind": "any", "effects": {"stack_on": BOUND, "stack_max": 1, "stack_duration": dv("Buff_Duration"),
                                            "stack_as": lvl("Calc_Attack_Speed")}},
    3052: {"effects": {"trig_on": ATTACK, "trig_type": PHYS, "trig_chance": 0.3, "trig_ranged": 2.5,
                       "trig_": calc("AdditionalDamage")},
           "note": "attacks from over 75% of max range: about 75% of a ranged champion's attacks and 30% of a melee "
                   "champion's assumed"},
    3123: {"spell_bind": "ult", "stats": {"crit": lvl("CritChance")}, "effects": {"spell_crit": lvl("{af5cdd21}")},
           "note": "your ultimate can crit for 145% plus bonus critical strike damage (wiki); with Jeweled Gauntlet both "
                   "crits roll and add up"},
    3094: {"stats": {"ap": 30}, "effects": {"ap_per_bonus_hp": 0.04}},
    3134: {"stats": {"as": dv("ASPerEnemy", 2), "armor": dv("ArmorPerEnemy", 2), "mr": dv("MRPerEnemy", 2)},
           "note": "two enemy champions within range on average assumed"},
    3053: {"spell_bind": "any", "stats": {"hp": lvl("{b6bcdeac}", 0.5)},
           "note": "the Health lasts while the ability does, counted as half of it all fight; takedown growth and "
                   "the slow aren't modeled"},
    3059: {"effects": {"mana_to_ap": 0.1, "ap_amp": dv("APAmp")},
           "note": "1 AP per 10 item mana (tooltip calculations {f717dc88}/{8e5ab46a}; wiki the same; was 0.08)"},
    3075: {"spell_bind": "any", "effects": {"spell_amp": lvl("DamageAmp")},
           "note": "the knockback on yourself isn't modeled"},
    3039: {"effects": {"trig_on": TIMER, "trig_self_below": dv("HealthPercentTrigger"), "trig_cd": dv("AuraCooldown"),
                       "trig_type": MAGIC, "trig_around_me": dv("KnockbackRange"), "trig_": calc("Damage"),
                       "trig_heal_": calc("TotalHeal")},
           "note": "goes off once your Health drops under half; the knockback and the heal on allies aren't modeled"},
    3129: {"effects": {"trig_on": ATTACK, "trig_cd": 12, "trig_onhit_empower": 1, "trig_type": PHYS, "trig_": calc("{6e2963c5}"),
                       "trig_heal_": calc("{21ee825e}")},
           "note": "20 s cooldown less 3 s per ability cast: about every 12 s assumed; an on-hit empowered attack, so it "
                   "also lands with that attack's Runaan's bolts (as The Boom and the Bass)"},
    3131: {"effects": {"as_missing": dv("ASPerMissingPercentHP", 70), "lifesteal_missing": dv("OmnivampPerMissingPercentHP", 70)},
           "note": "attack speed and life steal per missing Health, full at 30% Health; its haste isn't counted"},
    3116: {"effects": {"trig_on": HIT, "trig_onhit_aug": 1, "trig_type": MAGIC,
                       "trig_ranged": rmult("{c75ec8fe}"), "trig_": calc("{c75ec8fe}", 1.4)},
           "note": "every attack and ability hit, no cooldown (wiki, game text); an average of 2 earlier stacks (+40%) on "
                   "each hit; the burst at 5 stacks isn't modeled"},
    3078: {"effects": {"trig_on": ATTACK, "trig_charges_max": dv("Max_Counters"), "trig_charge_duration": dv("Charge_Duration"),
                       "trig_charge_as": lvl("Calc_Attack_Speed"), "trig_charge_ms": lvl("Calc_Move_Speed"),
                       "trig_charge_ms_duration": dv("Move_Speed_Duration"), "trig_type": MAGIC, "trig_ranged": rmult("Calc_Damage"), "trig_": calc("Calc_Damage"),
                       "trig_onhit_empower": 1},
           "note": "each ability cast stores an empowered attack (2 at most, 6 s each; game files Max_Counters, "
                   "Charge_Duration); the empowered attack gets +200% attack speed (Calc_Attack_Speed) and gives move speed "
                   "(Calc_Move_Speed, decaying over Move_Speed_Duration: counted as half of it for the whole time); its on-hit damage also lands with the attack's Runaan's bolts "
                   "(Nico, in game 2026-12-04)"},
    3016: {"effects": {"trig_on": ATTACK, "trig_onhit_aug": 1, "trig_every": 3, "trig_type": TRUE, "trig_ranged": rmult("Calc_Damage"),
                       "trig_max_hp": lvl("Calc_Damage"), "trig_flat": 320},
           "note": "32 stacks from earlier fights (+320 true damage at 10 a stack): the median of 5 tooltip totals after "
                   "minute 10 in the owner's games (16 to 45; was 20 assumed)"},
    3058: {"effects": {"ad_to_as": dv("CalcASVal"), "trig_on": ATTACK, "trig_onhit_aug": 1, "trig_type": MAGIC, "trig_flat": lvl("{8577d32c}")}},
    3063: {"stats": {"lethality": lvl("{18255baa}")}, "effects": {"hp_to_lethality": 0.05}},
    3055: {"effects": {"ah_r": lvl("UltimateHaste")}},
    3132: {"stats": {"ad": dv("InitialFlatAD"), "ap": dv("InitialFlatAP")},
           "effects": {"bonus_ad_pct": 0.3, "ap_amp": 0.3, "total_as_mult": 0.3, "ms_pct": -0.15},
           "note": "4 Burden stacks assumed: +30% bonus AD, AP and attack speed, 15% less move speed"},
    3150: {"requires_item": "stormsurge",
           "effects": {"trig_on": HIT, "trig_cd": 30, "trig_type": MAGIC, "trig_radius": dv("BlastRadius"), "trig_max_hp": 0.1,
                       "trig_max_hp_per_ap": 0.0002},
           "note": "Squall's blast (10% + 2% per 100 AP of the target's max Health, wiki) on Stormsurge's 30 s cooldown; the "
                   "secondary blasts on champions it hits and the Gold are not modeled"},
    3265: {"stats": {"armor": dv("FlatArmor")}, "effects": {"bonus_armor_pct": dv("BonusArmorPercent")}},
    3264: {"stats": {"mr": dv("FlatMR")}, "effects": {"bonus_mr_pct": dv("BonusMRPercent")}},
    3263: {"effects": {"tenacity": dv("PassiveTenacity"), "bonus_resist_pct": dv("PassiveResistPercent"),
                       "low_resist_threshold": dv("EmpoweredHealthPercent"), "low_resist_pct": dv("EmpoweredResistPercent")},
           "note": "the doubled tenacity below 40% Health is not modeled (crowd control is drawn before the fight); "
                   "the doubled resists are"},
    3051: {"effects": {"mana_shield": lvl("{fbcf6ee7}"), "mana_shield_cap": lvl("ShieldMax"),
                       "mana_shield_duration": dv("ShieldDuration")}},
    3118: {"effects": {"kill_refund_r": lvl("UltimateRefund")},
           "note": "takedowns within 3 s of damaging the champion; the 5v5 counts kills and assists (assists by its 10 s window), the single-target mode only your kills"},
    3060: {"spell_bind": "any", "effects": {"spell_no_haste": 1, "spell_amp_per_ah": 0.0075},
           "note": "7.5% more damage per 10 ability haste, basic ability haste or (since 26.24) its own slot's ability haste "
                   "(Pursuit of Haste, Bread and Butter, Spear of Shojin, Dashing), and none of them shortens its cooldown "
                   "(wiki 2026-12; client 75 per 100; 26.24 notes 'Converts slot Ability Haste'); the game picks the "
                   "ability per champion, the simulator its best basic ability by damage per cooldown"},
    2133: {"spell_bind": "ally", "effects": {"cast_empower_max_hp": dv("HealthPercentBase"), "cast_empower_max_hp_per_hsp": dv("HSPercent")},
           "note": "the attack after the bound cast deals 2.5% (client; the wiki says 3%) + 2% per 10% heal and shield power of "
                   "the target's max Health; its 300 range and 75% attack speed are not modeled; bound to the basic "
                   "ability that heals or shields an ally (client text: 'After healing or shielding your ally with'; "
                   "Bard W, Nico 2026-12-10). Ability charges (Bard W's 2) aren't modeled, so it arms once per cooldown"},
    1053: {"effects": {"mad_scientist": 1, "mad_ap_amp": dv("APAmp"), "mad_ad_amp": dv("ADAmp"), "mad_hp_pct": dv("HealthAmp"),
                       "mad_ah": dv("Haste"), "mad_ms_pct": dv("MovespeedAmp")},
           "note": "each fight rolls one form, half the time each: 30% more AP and bonus AD (client APAmp/ADAmp; the wiki says "
                   "adaptive force) and 20% more max Health (HealthAmp read as % max Health), or 70 ability haste and 40% move "
                   "speed; size is not modeled"},
    3159: {"effects": {"rise_recasts": 2, "rise_amp": lvl("{a4fddd2e}"), "rise_duration": lvl("{2cba9193}")},
           "note": "killing a champion with the ultimate itself (game text: use it to kill) gives a recast, up to 2 per cast, "
                   "each 25% more damage than the cast before; the recast keeps the ultimate's own cooldown. Assists and kills "
                   "by other damage don't count; 2 recasts from the game text"},

    1379: {"requires_item": "blossoming_dawn", "stats": {"as": dv("AttackSpeed")},
           "note": "100% attack speed; Peppermint's ally heal (250%) is not modeled, nor is the client's AttackDamageNerf "
                   "(0.5), which no text explains"},  # Upgrade Sword of Blossoming Dawn

    # Upgrade Death's Dance: Ignore Pain delays 40% (ranged 15%) of damage taken, up from the item's 30% / 10%, and
    # Defy heals 125% bonus AD, up from 100% (client MeleeItemCalcValue / RangeItemCalcValue, HealPercent and
    # BonusHealPercentTT 0.25). Written as the extra over the item's own values (item_effects.json), which it adds to.
    2157: {"requires_item": "deaths_dance",
           "effects": {"delay_taken": 0.1, "delay_taken__ranged": 0.05, "trig_on": KILL, "trig_heal_bonus_ad": dv("BonusHealPercentTT")},
           "note": "the extra over Death's Dance: delay 30% -> 40% (ranged 10% -> 15%), takedown heal 100% -> 125% bonus AD"},
    # Upgrade Sundered Sky: Lightshield Strike's per-target cooldown 10 s -> 5 s and its missing-Health heal 4% -> 15%
    # (client PerTargetCooldown 5, MissingHealthRatio 0.15 in 16.24; read as the new totals, the tooltip and wiki show
    # them that way).
    2143: {"requires_item": "sundered_sky", "effects": {"sky_cd_cut": 5, "sky_heal_missing": 0.11},
           "note": "per-target cooldown 10 -> 5 s and missing-Health heal 4% -> 15% (client values read as totals; "
                   "written as the change to the item's own)"},

    # --- removed from Mayhem (data/removed, tools/build_removed_augments.py): values from the last patch each was in
    1082: {"stats": {"ad": dv("AD"), "ah": dv("AbilityHaste"), "lethality": dv("Lethality")}},  # The Brutalizer
    1346: {"stats": {"omnivamp": dv("OmniVamp")},  # Vampirism
           "note": "its downside (no healing from allies, no Health regen) changes nothing in a simulated fight"},
    1032: {"effects": {"low_target_amp": dv("BonusDamage"), "low_target_below": dv("HealthThreshold"), "kill_reset_basics": 0.001},
           "note": "10% more damage below 30% Health; a kill resets basic abilities (kills only, assists not seen)"},  # Executioner
    1052: {"effects": {"total_as_mult": dv("TotalASValue"), "onhit_magic_at_as": dv("OnHitDamage"), "onhit_at_as": dv("Breakpoint1")},
           "note": "20% total attack speed; 40 on-hit magic damage while at 1.75 attacks per second or more"},  # Lightning Strikes
    1085: {"effects": {"trig_on": IMMOBILIZE, "trig_cd": dv("SpellIDCD"), "trig_per_cast": 2, "trig_type": MAGIC,
                       "trig_max_hp": dv("PercentMaxHPDamagePer5Seconds")},
           "note": "the 5 s burn (4% max Health) dealt when it lands; its 5 s cooldown is each ability's own "
                   + PER_SPELL},  # Tormentor
    1042: {"effects": {"trig_on": IMMOBILIZE, "trig_cd": dv("SpellIDCD"), "trig_per_cast": 2, "trig_heal_": calc("TotalHeal")},
           "note": "its 5 s cooldown is each ability's own " + PER_SPELL},  # Guilty Pleasure
    1108: {"effects": {"trig_on": TIMER, "trig_cd": dv("BaseCooldown"), "trig_first": dv("BombDelay"), "trig_type": TRUE,
                       "trig_max_hp": dv("MaxHealthDamage"), "trig_around_me": dv("Radius"), "trig_cc": dv("KnockupDuration")},
           "note": "the first bomb goes off 5 s into the fight, then every 25 s"},  # Self Destruct
    1409: {"effects": {"trig_on": HIT, "trig_cd": dv("SpawnFrequency_Seconds"), "trig_type": TRUE, "trig_max_hp": dv("MaxHealthRatio")},
           "note": "a Poro gathers every 3.5 s and all fire on your next hit: one Poro per 3.5 s while fighting; the "
                   "knock back at 5 Poros is not modeled"},  # Poro Blaster
    1086: {"effects": {"trig_on": HIT, "trig_min_range": dv("SnipeDistance"), "trig_cd": dv("Cooldown"), "trig_type": MAGIC,
                       "trig_": calc("Damage")},
           "note": "its 1 s delay is not modeled"},  # Trueshot Prodigy
    1075: {"effects": {"trig_on": TIMER, "trig_cd": 1, "trig_around_me": dv("Range"), "trig_type": MAGIC, "trig_own_hp": 0.02,
                       "trig_burn_stack": 1, "trig_burn_duration": 3},
           "note": "a 3 s Burn of 2% max Health (client {0a242b94}) applied every second to enemies in range, stacking "
                   "infinitely, each application restarting every stack (Mayhem Burn, wiki), so it grows while they stay"},  # Slow Cooker
    1321: {"stats": {"as": dv("AS")}, "effects": {"trig_on": ATTACK, "trig_type": TRUE, "trig_": calc("MeleeItemCalcValue"),
                                                  "trig_ranged": 0.5},
           "note": "on-hit true damage 20-40 by level + 35% bonus Armor (melee); ranged 10-20 + 30% bonus Armor, here half "
                   "the melee value (17.5% bonus Armor)"},  # Gash
    1107: {"effects": {"trig_on": ATTACK, "trig_every": dv("ProcCadence"), "trig_onhit": 1},
           "note": "every third attack applies on-hit effects again; the client's ProcMultiplier (1.5) is not in the text and "
                   "not used"},  # Twice Thrice
    1023: {"effects": {"trig_on": ATTACK, "trig_cd": dv("GRTriggerTime"), "trig_type": MAGIC,
                       "trig_own_hp": dv("GRPercentHealthDamage", 0.01), "trig_heal_own_hp": dv("GRPercentHealthHeal"),
                       "trig_ranged": dv("GRRangedPenaltyMod")},
           "note": "Grasp of the Undying only: every 4 s in combat the next attack deals 3.5% of your max Health and heals "
                   "1.2% (40% when ranged); its permanent Health and Fleet Footwork are not modeled"},  # Demon's Dance
    2031: {"effects": {"death_aoe_radius": 300, "death_aoe_flat_l1": 250, "death_aoe_flat_l18": 750, "death_aoe_ap": 1.0,
                       "death_aoe_stun": dv("StunDuration")},
           "note": "on death 250-750 by level + 100% AP magic damage (client AoEDamage; its pen conversions are not modeled) "
                   "and a 0.5 s stun around you; 300 radius from the impact particle (no spell value); Tibbers' chase is not "
                   "modeled"},  # DropBear
    1066: {"effects": {"trig_on": TIMER, "trig_cd": dv("AutoCastCooldown"), "trig_range": dv("BlastLength"), "trig_type": PHYS,
                       "trig_": calc("BaseDamageTotal"), "trig_max_hp": dv("OuterConeMaxHPDamage"),
                       "trig_heal_dealt": dv("OuterConeHealingRatio", 0.01)},
           "note": "every 30 s a 650-range slash at your target: 200-350 by level + 75% bonus AD + 45% AP, + 10% max Health "
                   "and a heal of 80% of the damage in the outer half, where the target is assumed to stand; the max-Health "
                   "part's growth with AD, AP and bonus Health and the other enemies in the cone are not modeled"},  # Quantum Computing
    1397: {"effects": {"trig_on": ATTACK, "trig_every": dv("HitsRequired"), "trig_per_target": 1, "trig_type": ADAPTIVE,
                       "trig_flat_l1": dv("MinDamage"), "trig_flat_l18": dv("MaxDamage"), "trig_bonus_ad": dv("BonusADRatio"),
                       "trig_ap": dv("APRatio")},
           "note": "Press the Attack's burst only (120-360, read as level 1 to 18, + 40% bonus AD + 30% AP on every third "
                   "attack on a target); its 15% damage amp for 5 s and Hail of Blades' attack speed are not modeled, so it "
                   "is undervalued"},  # Cerberus
    1039: {"effects": {"trig_on": TIMER, "trig_cd": dv("Cooldown"), "trig_around_me": dv("Radius"),
                       "trig_root": dv("RootDuration")},
           "note": "every 6.5 s roots enemies within 450 for 1.25 s: they can't move but still attack and cast. The "
                   "simulator's incoming damage doesn't depend on where enemies stand, so it only counts as crowd control "
                   "(and holds enemies in your areas); its peel against melee divers is not modeled"},  # Frost Wraith
    1327: {"effects": {"stack_on": IMMOBILIZE, "stack_max": dv("MaxStacks"), "stack_duration": dv("AugDuration"),
                       "stack_cd": dv("SpellIDCD"), "stack_per_spell": 1,
                       "stack_armor": lvl("ResistsPerLevel"), "stack_mr": lvl("ResistsPerLevel")},
           "note": "2-10 Armor and Magic Resist by level per immobilize for 10 s, up to 10 stacks; the client's 5 s lockout "
                   "is each ability's own " + PER_SPELL},  # Adamant
    # Slime Time: an autocast burst around you; the slime blob's heal needs walking over it.
    3262: {"effects": {"trig_on": TIMER, "trig_cd": dv("Cooldown"), "trig_around_me": dv("Radius"), "trig_type": MAGIC,
                       "trig_": calc("BaseDamage"), "trig_max_hp_l1": 0.03, "trig_max_hp_l18": 0.08,
                       "trig_max_hp_per_ap": 0.00015, "trig_max_hp_per_bonus_ad": 0.00015},
           "note": "the blob's 6-15% max Health heal isn't modeled; the max Health part (3-8% by level + 1.5% per 100 "
                   "AP and per 100 bonus AD) is the client's PercentDamage written out"},
    # Pressure Cooker: a Burn every second on enemies within 300; each lasts BleedDuration (client 2 s, wiki 3 s).
    2102: {"effects": {"trig_on": TIMER, "trig_cd": 1, "trig_around_me": dv("Range"), "trig_type": MAGIC,
                       "trig_": calc("{0a242b94}"), "trig_burn_ticks": dv("BleedDuration"), "trig_burn_stack": 1,
                       "trig_burn_duration": dv("BleedDuration")},
           "note": "every second, a Burn of 0.5% max Health a second for 2 s on enemies within 300; it stacks "
                   "infinitely and each application restarts every stack (wiki; Mayhem Burn), so an enemy that stays "
                   "close takes more each second; its ticks count for Infernal Conduit; the quest's range and rate "
                   "rewards aren't modeled"},
    # Weapon of Destiny: the first Legendary item gains its Destiny stats per takedown (items.json "destiny").
    3081: {"effects": {"destiny_minutes": 9.0},
           "note": "the first Legendary item is the Weapon, with the champion's real takedowns per minute (champions.json "
                   "takedowns_pm) times 9 minutes. Measured on 171 holders in the owner's archived lobbies: a Weapon holds "
                   "5.0 minutes' worth of takedowns averaged over the game and 13.3 at game end; the accuracy check's damage "
                   "share favours the first and win rates the second (each fails alone), so 9 is between them (fitted)"},
    # Ultra Hydra: Tiamat, Profane, Ravenous and Titanic Hydra together, each Cleave and active its own (wiki notes).
    # The free Tiamat shows in the inventory as an item; the quest's Ultra Hydra item is its own item.
    2141: {"lifts_limit": ["tiamat", "profane_hydra", "ravenous", "titanic"],
           "note": "lets Tiamat, Profane, Ravenous and Titanic Hydra be held together, each Cleave and active its own "
                   "(wiki); the free Tiamat and the quest's Ultra Hydra item are items in the build"},
    # Icathia's Fall: Hollow Radiance and Sunfire Aegis "in spite of the item limit imposed by Immolate" (wiki). The
    # item bin puts both in ImmolateItems (one per inventory); in Nico's archive 90 players bought both, 84 of the 88
    # holders of this augment. Its gold, free Bami's Cinder and quest reward are items, not an effect.
    1361: {"lifts_limit": ["hollow_radiance", "sunfire"],
           "note": "lets Hollow Radiance and Sunfire Aegis be held together (wiki); the free Bami's Cinder and the "
                   "quest's Void Immolation are items in the build"},
}

# Listed with the reason they have no effect in a simulated fight.
NOT_MODELED = {
    "allies": [3025, 3149, 1005, 1072, 1076, 1095, 1104, 1141, 1420, 2004, 2082, 2104, 2108, 2137, 1372, 2082, 2108, 2137],
    "summoner spells, Snowball or Flash": [3004, 3071, 1116, 1187, 1347, 1348, 1386, 1392, 2034, 2063,
                                           2080, 1334, 1342, 2034, 2063],
    "gold, items or random augments": [1237, 1238, 1243, 1318, 1319, 1337, 1384, 2089,
                                       2095, 2128, 12317, 1343, 1313, 1391, 2089, 2095, 2128, 1338, 1340, 1411, 1317, 1341, 2001],
    "dying, reviving or takedowns": [3121, 2026, 2031, 2032, 1400],
    "movement or brush": [1105, 2042, 2043, 2119, 2125, 1070, 1316, 1405, 2042],
    "abilities the simulator can't tell apart": [1154, 2064, 2078, 2096, 2126, 2148],
}
