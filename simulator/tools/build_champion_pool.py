#!/usr/bin/env python3
"""Build data/champions.json: every champion's stats and ability damage for the
all-champion ARAM Mayhem simulator.

Sources (all fetched live, then cached; CommunityDragon's latest/ is the live patch):
  - The client's champion list (champion-summary.json) and per-champion game
    data (v1/champions/{id}.json: roles, cooldown fallbacks).
  - Each champion's bin: base stats (CharacterRecord), ability values,
    scalings, cooldowns, targeting, and Riot's own ARAM/Mayhem (Kiwi) overrides
    of ability values and cooldowns.
  - The English string table (tooltips, which say whether a number is magic,
    physical or true damage).
  - The official League wiki, only for the per-champion modifiers Riot applies
    on the server and ships in no client file (damage dealt/taken, healing,
    shielding, tenacity, ability haste, attack speed), read from
    data/wiki/mayhem_modifiers.json, which the guide shares.
  - simulator/data/cn_enemy_pool.json (built by build_enemy_pool.py): role,
    CC rating and China-server Mayhem damage shares, used to check results.

The ability parser is generic. It reads each ability's tooltip, finds every
number tagged as magic, physical or true damage, and evaluates the game's own
formula for it at level 18 with max ranks (R rank 3, others rank 5). That gets
most damage abilities right but not every special case (stacking passives,
empowered recasts, on-hit steroids, transformations). Each champion carries a
`parse_quality` and notes; data/champion_overrides.json fixes the ones that
matter most by hand.

    python3 simulator/tools/build_champion_pool.py
    python3 simulator/tools/build_champion_pool.py --only Ahri,Lux

Python 3 standard library only.
"""

import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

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
DEFAULT_OUT = os.path.join(DATA, "pbe" if PBE else "rift" if RIFT else "", "champions.json")
DEFAULT_POOL = os.path.join(DATA, "cn_enemy_pool.json")
DEFAULT_CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "pbe" if PBE else "")

CDRAGON = "https://raw.communitydragon.org/" + ("pbe" if PBE else "latest")
GAME_DATA = CDRAGON + "/plugins/rcp-be-lol-game-data/global/default/v1"
CONTENT_METADATA = CDRAGON + "/content-metadata.json"
STRINGTABLE = CDRAGON + "/game/en_us/data/menu/en_us/lol.stringtable.json"
CHAMP_BIN = CDRAGON + "/game/data/characters/{c}/{c}.bin.json"
# Per-champion Mayhem modifiers, read from the official wiki by the Info tools (shared with the guide).
MAYHEM_MODIFIERS = os.path.join(HERE, "..", "..", "data", "wiki", "mayhem_modifiers.json")
# The League wiki's ability data (data/wiki/ability_tags.py): its cast time per ability.
WIKI_ABILITIES = os.path.join(HERE, "..", "..", "data", "wiki", "ability_tags.json")
KIT_FACTS = os.path.join(HERE, "..", "..", "data", "wiki", "kit_facts.json")

LEVEL = 18
RANKS = {"Q": 5, "W": 5, "E": 5, "R": 3}
# The ranks of the champion being parsed, where its kit differs from RANKS (level18_ranks).
CUR_RANKS = {}


def rank_for(slot):
    return CUR_RANKS.get(slot, RANKS.get(slot, 1))


def level_count(spell_obj):
    """How many ranks the game's own level-up tooltip lists for an ability (mTooltipData LevelUp levelCount)."""
    sp = (spell_obj or {}).get("mSpell") or {}
    return ((((sp.get("mClientData") or {}).get("mTooltipData") or {}).get("mLists") or {}).get("LevelUp") or {}).get("levelCount")


def level18_ranks(spell_objs):
    """Each ability's rank at level 18. Most kits are 5/5/5/3 (RANKS), but some list other rank counts in the
    game's level-up tooltip: Karma's Mantra, Elise's and Nidalee's forms have 4 ranks (they begin the game with one),
    Jayce's Q/W/E and Yuumi's Q have 6 (League wiki: "Jayce begins the game with Transform but cannot increase its
    rank"; "Yuumi starts with a skill point in You and Me! and Prowling Projectile instead has 6 ranks"). Those
    counts are used when the ranks that take skill points fit level 18's 18 points plus one starting rank; Udyr's
    four 6-rank stances (24) don't, so his keep the defaults. Slots without a level-up list keep RANKS."""
    counts = {slot: level_count(obj) for slot, obj in spell_objs.items()}
    counts = {slot: n for slot, n in counts.items() if isinstance(n, int) and n > 0}
    if not counts or sum(counts.values()) > 19:
        return {}
    return {slot: n for slot, n in counts.items() if n != RANKS.get(slot)}
DEFAULT_COOLDOWN, DEFAULT_R_COOLDOWN = 8.0, 90.0
# "refreshes <spellName>Edge of Ixtal</spellName>'s Cooldown", "refreshes the Cooldown of <spellName>Void Surge</spellName>"
RESET_RE = re.compile(r"(?i)(?:refresh|reset)\w*\s+(?:the\s+cooldowns?\s+of\s+)?<spellName>([^<]+)</spellName>")
DEFAULT_OVERRIDES = os.path.join(DATA, "champion_overrides.json")
DEFAULT_ANIMS = os.path.join(HERE, "..", "viewer", "replay-data", "anims.json")
DEFAULT_PASSIVES = os.path.join(DATA, "passives.json")
YUNARA_ID = 804

# Stat ids used by the game's ability formulas (mStat). Inferred from how
# abilities use them (e.g. 12 is max health on Braum Q, 29 lethality on Pyke R).
STAT = {0: "ap", 1: "armor", 2: "ad", 4: "as", 6: "mr", 8: "crit", 12: "hp", 29: "lethality"}
# mStatFormula: missing = total, 1 = base, 2 = bonus.

AOE_TARGETING = {"Area", "AreaClamped", "SelfAoe", "Cone", "Location", "LocationClamped", "TargetOrLocation", "Self"}
LINE_TARGETING = {"Direction", "DragDirection"}

# Words right before a damage number that mark it as an alternative to the
# main hit (an empowered or maximum version) rather than extra damage.
ALT_WORDS = ("up to", "increased to", "instead", "empowered", "maximum of", "minimum of", "at most")
# Formula names that are never champion damage.
SKIP_CALC = re.compile(r"minion|monster|structure|turret|tower|heal(?!th)|shield", re.I)
# Mode layers in Riot's DataValuesModeOverride, applied in order.
# Riot's per-mode overrides that Mayhem plays (Kiwi). Regular ARAM's are NOT applied: the game looks overrides up
# by the mode's own name, and Riot copies an ARAM value into Kiwi wherever Mayhem should have it too. Where only
# ARAM is overridden, Mayhem plays the base value: the wiki's ARAM: Mayhem page lists Sona Q 8 s (ARAM 10),
# Sona W 30% AP heal (ARAM 20%), Volibear E 14% shield (ARAM 11%) and Karma Q 40-220 (ARAM 40-190), exactly the
# base values. Checked by tests/simulator/test_mode_values.py.
MODE_LAYERS = () if RIFT else ("Kiwi",)
# Per-mode cooldowns sit under this hashed key in each spell, with the same mode layers.
COOLDOWN_OVERRIDE = "{f9c2333e}"


def log(*a):
    print(*a, file=sys.stderr)


def fetch(url, cache_dir, name=None, tries=5):
    path = os.path.join(cache_dir, name) if name else None
    if path and os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            return f.read()
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "deeparam-sim"})
            with urllib.request.urlopen(req, timeout=60) as r:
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
    return body


def build_cache(root):
    """(cache folder for the game build CommunityDragon serves now, its content metadata). The metadata is read fresh on
    every run and the cache is keyed by the full build, so a new build (a PBE build each day, a live hotfix within a
    patch) never reuses an older build's files."""
    meta = json.loads(fetch(CONTENT_METADATA, root))
    return os.path.join(root, "builds", meta["version"].split("+")[0]), meta


def level_stat(base, per_level, level=LEVEL):
    n = level - 1
    return base + per_level * n * (0.7025 + 0.0175 * n)


# ---------------------------------------------------------------------------
# Formula evaluation: every part becomes a linear form {stat key: coefficient}
# with "const" for the flat part, at a fixed rank and champion level.
# ---------------------------------------------------------------------------

class Lin(dict):
    def __add__(self, o):
        r = Lin(self)
        for k, v in o.items():
            r[k] = r.get(k, 0.0) + v
        return r

    def scale(self, s):
        return Lin({k: v * s for k, v in self.items()})

    def const(self):
        return self.get("const", 0.0)

    def is_const(self):
        return all(k == "const" or abs(v) < 1e-12 for k, v in self.items())


class Evaluator:
    def __init__(self, spell, rank, base_stats, notes):
        self.spell = spell
        self.rank = rank
        self.base = base_stats  # level-18 base values: ad, hp, armor, mr (and mana)
        self.notes = notes
        self.values = {}
        self.mode_overrides = []

        def load(dvs, mode=None):
            for dv in dvs or []:
                name = dv.get("name") or dv.get("mName")
                vals = dv.get("values") or dv.get("mValues") or []
                if name and vals:
                    if mode and self.values.get(name.lower()) != vals:
                        self.mode_overrides.append(f"{mode}:{name}")
                    self.values[name.lower()] = vals

        load(spell.get("DataValues"))
        # Riot's own per-mode ability values for Mayhem (Kiwi); regular ARAM's don't apply (MODE_LAYERS).
        overrides = spell.get("DataValuesModeOverride") or {}
        for mode in MODE_LAYERS:
            load((overrides.get(mode) or {}).get("SpellDataValues"), mode)
        self.calcs = {k: v for k, v in (spell.get("mSpellCalculations") or {}).items()}
        self.calcs_lower = {k.lower(): v for k, v in self.calcs.items()}
        self.depth = 0

    def dv(self, name):
        vals = self.values.get((name or "").lower())
        if not vals:
            self.notes.add(f"missing value {name}")
            return 0.0
        return float(vals[min(self.rank, len(vals) - 1)])

    def stat(self, stat_id, formula, coef):
        key = STAT.get(stat_id)
        if key is None:
            self.notes.add(f"unsupported stat {stat_id}")
            return Lin()
        if key in ("as", "crit", "lethality"):
            return Lin({key: coef})
        if formula == 1:  # base only
            return Lin({"const": coef * self.base.get(key, 0.0)})
        if formula == 2:  # bonus only
            return Lin({"bonus_" + key if key != "ap" else "ap": coef})
        if key == "ap":
            return Lin({"ap": coef})
        return Lin({"const": coef * self.base.get(key, 0.0), "bonus_" + key: coef})

    def part(self, p):
        t = p.get("__type")
        if t == "NamedDataValueCalculationPart":
            return Lin({"const": self.dv(p.get("mDataValue"))})
        if t == "NumberCalculationPart":
            return Lin({"const": float(p.get("mNumber", 0.0))})
        if t == "StatByCoefficientCalculationPart":
            return self.stat(p.get("mStat", 0), p.get("mStatFormula", 0), float(p.get("mCoefficient", 0.0)))
        if t == "StatByNamedDataValueCalculationPart":
            return self.stat(p.get("mStat", 0), p.get("mStatFormula", 0), self.dv(p.get("mDataValue")))
        if t == "StatBySubPartCalculationPart":
            outer, self.notes = self.notes, set()
            sub = self.part(p.get("mSubpart") or {})
            inner, self.notes = self.notes, outer
            self.notes |= inner
            r = self.stat(p.get("mStat", 0), p.get("mStatFormula", 0), sub.const())
            if any(n.startswith("unsupported stat") for n in inner):
                return r  # the growth uses a stat we can't read (Caitlyn's headshot: crit damage), so it stays out
            # A stat ratio that itself grows with another stat (Katarina R: 16% bonus AD x (1 + 3.125 per bonus attack
            # speed)) keeps that growth as a product key "<stat>_x_<other>", e.g. bonus_ad_x_as.
            for k, v in sub.items():
                if k == "const" or abs(v) < 1e-12:
                    continue
                for sk, sv in self.stat(p.get("mStat", 0), p.get("mStatFormula", 0), 1.0).items():
                    if sk == "const":
                        r = r + Lin({"const": sv * 0})  # a base-stat part times a stat isn't modeled
                        self.notes.add("base stat times a stat simplified")
                    else:
                        r = r + Lin({f"{sk}_x_{k}": sv * v})
            return r
        if t == "EffectValueCalculationPart":
            idx = int(p.get("mEffectIndex", 1)) - 1
            eff = self.spell.get("mEffectAmount") or []
            if 0 <= idx < len(eff):
                vals = eff[idx].get("value") or []
                if vals:
                    return Lin({"const": float(vals[min(self.rank, len(vals) - 1)])})
            return Lin()
        if t == "ByCharLevelInterpolationCalculationPart":
            a, b = float(p.get("mStartValue", 0.0)), float(p.get("mEndValue", 0.0))
            return Lin({"const": b if LEVEL >= 18 else a + (b - a) * (LEVEL - 1) / 17})
        if t == "ByCharLevelBreakpointsCalculationPart":
            v = float(p.get("mLevel1Value", 0.0))
            per = float(p.get("{02deb550}", p.get("mInitialBonusPerLevel", 0.0)) or 0.0)
            bps = sorted(p.get("mBreakpoints") or [], key=lambda b: b.get("mLevel", 0))
            for lvl in range(2, LEVEL + 1):
                for b in bps:
                    if b.get("mLevel") == lvl:
                        v += float(b.get("mAdditionalBonusAtThisLevel", 0.0))
                        # A breakpoint always sets the per-level bonus from here on; the
                        # bin omits it when it is 0 (Senna's passive stops growing at 11).
                        hashed = [x for k, x in b.items() if k.startswith("{")]
                        per = float(b.get("mBonusPerLevelAtAndAfter", hashed[0] if hashed else 0.0))
                v += per
            return Lin({"const": v})
        if t == "ByCharLevelFormulaCalculationPart":
            # values[i] is the number at champion level i (values[0] is level 0: Katarina's
            # passive is 0 there, Lux's Illumination 30 at level 1 and 200 at 18 per the wiki).
            vals = p.get("values") or [0.0]
            return Lin({"const": float(vals[min(LEVEL, len(vals) - 1)])})
        if t == "SumOfSubPartsCalculationPart":
            r = Lin()
            for s in p.get("mSubparts") or []:
                r = r + self.part(s)
            return r
        if t == "ProductOfSubPartsCalculationPart":
            a, b = self.part(p.get("mPart1") or {}), self.part(p.get("mPart2") or {})
            if a.is_const():
                return b.scale(a.const())
            if b.is_const():
                return a.scale(b.const())
            self.notes.add("product of two scalings simplified")
            return Lin({"const": a.const() * b.const()})
        if t == "ClampSubPartsCalculationPart":
            r = Lin()
            for s in p.get("mSubparts") or []:
                r = r + self.part(s)
            if r.is_const():
                c = min(max(r.const(), float(p.get("mFloor", -1e9))), float(p.get("mCeiling", 1e9)))
                return Lin({"const": c})
            return r
        if t in ("BuffCounterByNamedDataValueCalculationPart", "BuffCounterByCoefficientCalculationPart"):
            self.notes.add("stack-based scaling ignored")
            return Lin()
        if t == "CooldownMultiplierCalculationPart":
            return Lin({"const": 1.0})
        if t == "AbilityResourceByCoefficientCalculationPart":
            # Max mana: bonus mana (items) as bonus_mana; the base pool at level 18 as a constant.
            coef = float(p.get("mCoefficient", 0.0))
            if p.get("mStatFormula", 0) == 2:
                return Lin({"bonus_mana": coef})
            return Lin({"const": coef * self.base.get("mana", 0.0), "bonus_mana": coef})
        if t:
            self.notes.add(f"unsupported part {t}")
        return Lin()

    def calc(self, name):
        c = self.calcs.get(name) or self.calcs_lower.get((name or "").lower())
        if c is None:
            vals = self.values.get((name or "").lower())
            if vals:
                return Lin({"const": float(vals[min(self.rank, len(vals) - 1)])}), False
            return None, False
        if self.depth > 8:
            return None, False
        self.depth += 1
        try:
            t = c.get("__type")
            if t == "GameCalculationModified":
                base, pct = self.calc(c.get("mModifiedGameCalculation"))
                if base is None:
                    return None, False
                mult = self.part(c.get("mMultiplier") or {"__type": "NumberCalculationPart", "mNumber": 1.0})
                return base.scale(mult.const() if mult.is_const() else 1.0), pct
            if t == "GameCalculationConditional":
                return self.calc(c.get("mDefaultGameCalculation"))
            r = Lin()
            for p in c.get("mFormulaParts") or []:
                r = r + self.part(p)
            if c.get("mMultiplier"):
                m = self.part(c["mMultiplier"])
                if m.is_const():
                    r = r.scale(m.const())
            return r, bool(c.get("mDisplayAsPercent"))
        finally:
            self.depth -= 1


# ---------------------------------------------------------------------------
# Tooltips: which formulas are damage, and of which type.
# ---------------------------------------------------------------------------

DAMAGE_TAG = re.compile(r"<(magicDamage|physicalDamage|trueDamage)>(.*?)</\1>", re.S | re.I)
REF = re.compile(r"@(?:spell\.[A-Za-z0-9_]+:)?([A-Za-z0-9_.{}]+?)(?:\*(-?[0-9.]+))?@")
TYPE = {"magicdamage": "magic", "physicaldamage": "physical", "truedamage": "true"}
# "over N seconds" / "over the (next) @Duration@ seconds" / "over the duration" right after a damage tag.
OVER_TIME = re.compile(r"\s*(?:@[^@]+@\s*times\s+)?over\s+(?:the\s+next\s+)?(?:(?:@(?:spell\.[A-Za-z0-9_]+:)?([A-Za-z0-9_.]+)(?:\*[0-9.]+)?@|([0-9.]+))\s*seconds?\b|(?:the|its)\s+duration\b)", re.I)


def clean(text):
    text = re.sub(r"<br>", " ", text or "", flags=re.I)
    return html.unescape(re.sub(r"\s+", " ", text))


def tooltip_for(spell, strings):
    keys = (((spell.get("mClientData") or {}).get("mTooltipData") or {}).get("mLocKeys") or {})
    for k in ("keyTooltip", "keyTooltipSimple"):
        key = keys.get(k)
        if key and key.lower() in strings:
            return strings[key.lower()]
    return ""


def resolve_includes(text, strings, depth=0):
    if depth > 3:
        return text

    def sub(m):
        # Keys can pick a variant by a runtime value ("Spell_KarmaQ_Tooltip_@IsEmpowered@"): use the base state.
        key = m.group(1).lower()
        if "@" in key:
            stem = re.sub(r"@[^@]*@", "", key)
            key = next((stem + v for v in ("0", "1", "") if stem + v in strings), stem)
        return resolve_includes(strings.get(key, ""), strings, depth + 1)
    return re.sub(r"\{\{\s*([A-Za-z0-9_@.]+)\s*\}\}", sub, text)


def flat_is_range(inner, refs, i):
    """True when ref i is the upper end of an "X to Y" range."""
    return i > 0 and bool(re.search(r"\bto\s*$|-\s*$", inner[refs[i - 1].end():refs[i].start()].lower()))


def round_coef(v):
    """4 decimals, but small coefficients (a percent of max Health per AP) keep 3 significant digits."""
    return round(v, 4) if abs(v) >= 0.01 else float(f"{v:.3g}")


def round_lin(lin):
    return {k: round_coef(v) for k, v in lin.items() if abs(v) > 1e-9}


def parse_spell(slot, spell_obj, strings, base_stats, attack_range=125):
    spell = spell_obj.get("mSpell") or {}
    rank = rank_for(slot)
    notes = set()
    ev = Evaluator(spell, rank, base_stats, notes)
    text = clean(resolve_includes(tooltip_for(spell, strings), strings))
    main = re.search(r"<mainText>(.*?)</mainText>", text, re.S)
    body = main.group(1) if main else text

    hits = []
    for m in DAMAGE_TAG.finditer(body):
        kind, inner = TYPE[m.group(1).lower()], m.group(2)
        before = body[max(0, m.start() - 30):m.start()].lower()
        after = body[m.end():m.end() + 30].lower()
        flat, flat_names, health = [], [], []
        refs = list(REF.finditer(inner))
        for i, ref in enumerate(refs):
            name, mult = ref.group(1), ref.group(2)
            if SKIP_CALC.search(name):
                continue
            lin, is_pct = ev.calc(name)
            if lin is None:
                continue
            nxt = refs[i + 1].start() if i + 1 < len(refs) else len(inner)
            tail = inner[ref.end():nxt].lower()
            words = (tail + " " + (after if i + 1 == len(refs) else "")).lower()
            health_part = "health" in words[:25] and not flat_is_range(inner, refs, i)
            if tail.startswith("%") or is_pct or (flat and health_part):
                # A percent: target health damage if the text says so, else a ratio display.
                if "health" not in words:
                    continue
                if "bonus health" in words[:40]:
                    # % of the target's bonus Health: champions in a Mayhem fight carry about 30% of
                    # their Health as bonus, so count it as a share of max Health.
                    lin = lin.scale(0.3)
                    notes.add("target bonus health counted as 30% of max health")
                target = ("target_missing_hp" if "missing" in words else
                          "target_current_hp" if "current" in words else "target_max_hp")
                if mult:
                    lin = lin.scale(float(mult) / 100.0)  # "@X*100@%" shows a fraction as a percent
                elif lin.const() > 1.0 or tail.startswith("%"):
                    lin = lin.scale(0.01)
                health.append((target, lin, name))
            else:
                if mult and float(mult) not in (100.0, 1.0):
                    lin = lin.scale(float(mult))  # e.g. "@BaseDamage*0.5@"
                ranged = bool(flat) and re.search(r"\bto\s*$|-\s*$", inner[refs[i - 1].end():ref.start()].lower())
                if ranged:  # "X to Y": use the middle of the range
                    flat[-1] = (flat[-1] + lin).scale(0.5)
                    flat_names[-1] += "~" + name
                elif not flat:
                    flat.append(lin)
                    flat_names.append(name)
        # "... damage @NumberOfStrikes@ times": a multi-hit count.
        count = 1.0
        cm = re.match(r"\s*(?:@([A-Za-z0-9_]+)@|([0-9]+))\s*times", body[m.end():m.end() + 40])
        if cm:
            if cm.group(2):
                count = float(cm.group(2))
            else:
                c_lin, _ = ev.calc(cm.group(1))
                if c_lin is None or c_lin.const() <= 0:
                    for cname in list(ev.calcs) + list(ev.values):
                        if re.search(r"strikes|hits|ticks|times|count", cname, re.I):
                            c_lin, _ = ev.calc(cname)
                            if c_lin is not None and c_lin.const() > 0:
                                break
                if c_lin is not None and c_lin.const() > 0:
                    count = c_lin.const()
            if count > 1:
                flat = [f.scale(count) for f in flat]
                health = [(t, l.scale(count), n) for t, l, n in health]
                notes.add(f"multi-hit x{count:g}")
        if not flat and not health:
            continue
        inner_l = inner.lower()
        per_second = "per second" in inner_l or "per second" in after or "every second" in after
        # Damage dealt over time ("... magic damage over @Duration@ seconds", "over the duration"): the
        # seconds its ticks spread over, for effects that count each tick (Bloodletter's Curse's Vile Decay).
        over = 0.0
        om = OVER_TIME.match(body[m.end():m.end() + 80])
        if om and not per_second:
            if om.group(2):
                over = float(om.group(2))
            elif om.group(1):
                o_lin, _ = ev.calc(om.group(1))
                over = o_lin.const() if o_lin is not None and o_lin.is_const() else 0.0
            else:
                over = -1.0  # the ability's own duration, read below
        alt = any(w in before for w in ALT_WORDS) or re.match(r"\s*(?:\S+\s+){0,1}instead\b", after) is not None
        extra = {"over": round(over, 3)} if over else {}
        if flat:
            hits.append({"type": kind, "calc": flat_names[0], "scaling": round_lin(flat[0]), "target": "flat",
                         "per_second": per_second, "alt": alt, **extra})
        for target, lin, name in health:
            hits.append({"type": kind, "calc": name, "scaling": round_lin(lin), "target": target,
                         "per_second": per_second, "alt": alt, **extra})

    cooldown = spell.get("cooldownTime") or [0.0] * 7
    for mode in MODE_LAYERS:
        mode_cd = ((spell.get(COOLDOWN_OVERRIDE) or {}).get(mode) or {}).get("value")
        if mode_cd:
            if mode_cd != cooldown:
                notes.add(f"{mode} cooldown")
            cooldown = mode_cd
    cd = float(cooldown[min(rank, len(cooldown) - 1)])
    recharge = spell.get("mAmmoRechargeTime") or []
    max_ammo = spell.get("mMaxAmmo") or []
    ammo = {}
    if recharge and float(recharge[min(rank, len(recharge) - 1)]) > cd:
        # Ammo abilities: sustained use is one cast per recharge; the charges stored beyond the first can go
        # right after it (mMaxAmmo, with the spell's own cooldown between casts).
        n_ammo = int(max_ammo[min(rank, len(max_ammo) - 1)]) if max_ammo else 1
        if n_ammo > 1:
            ammo = {"ammo": n_ammo, "ammo_gap": round(cd, 3)}
        cd = float(recharge[min(rank, len(recharge) - 1)])
        notes.add("cooldown is the ammo recharge time")
    durations = [v for k, v in ev.values.items() if "duration" in k and v]
    duration = float(durations[0][min(rank, len(durations[0]) - 1)]) if durations else 0.0
    buffs = parse_buffs(body, ev)
    more_heal = parse_heal_more(body, ev)
    for h in hits:  # "over the duration": the ability's own duration, if it has one
        if h.get("over", 0) < 0:
            if duration > 0:
                h["over"] = round(duration, 3)
            else:
                del h["over"]
    targeting = (spell.get("mTargetingTypeData") or {}).get("__type", "")
    area = "aoe" if targeting in AOE_TARGETING else "line" if targeting in LINE_TARGETING else "single"
    return {
        "slot": slot,
        "name": spell_obj.get("mScriptName", ""),
        "rank": rank,
        "cooldown": round(cd, 3),
        **ammo,
        **cast_timing(spell, rank, targeting),
        **({"cc": cc} if (cc := parse_cc(text, ev)) else {}),
        **({"shield": sh} if (sh := parse_shield(body, ev)) else {}),
        **({"heal": hl} if (hl := parse_heal(body, ev) or more_heal[1]) else {}),
        **({"heal_duration": hd} if hl and (hd := heal_over(body, ev, duration)) else {}),
        **more_heal[0],
        **({"buff": bf} if (bf := buffs[0]) else {}),
        **({"passive_stats": buffs[1]} if buffs[1] else {}),
        # a heal or shield the text says can go to allies (Moonstone, Helia and Ardent react to those); self-only
        # ones (Garen W, Vladimir Q) don't name allies. A hand fix ("ally": false) covers text that names allies for
        # another part (Kled R's trail).
        **({"ally": True} if (sh or hl) and ALLY_TEXT.search(re.sub(r"<[^>]+>", " ", body)) else {}),
        **({"cost": c} if (c := spell_cost(spell, rank)) else {}),
        "targeting": targeting,
        "area": area,
        "duration": round(duration, 3),
        "geometry": parse_geometry(spell, slot, area, attack_range),
        "hits": hits,
        # Its damage to a minion where the spell sets one apart (calc MinionDamage: Irelia Q, Akali Q, Hecarim Q);
        # used by the 5v5 minion waves. Other minion modifiers (execute thresholds, penalties) are not read yet.
        **({"minion_hit": {"scaling": round_lin(ml)}} if hits and (ml := Evaluator(spell, rank, base_stats, set()).calc("MinionDamage")[0]) is not None else {}),
        "mode_overrides": ev.mode_overrides,
        "notes": sorted(notes),
    }


ALLY_TEXT = re.compile(r"\ball(?:y|ies|ied)\b", re.I)

# Stats an ability grants its caster (tooltip word -> buff key). Percent move speed is ms_pct, flat is ms.
BUFF_STATS = {"attack speed": "as", "move speed": "ms", "movement speed": "ms", "attack damage": "ad",
              "ability power": "ap", "armor": "armor", "magic resist": "mr", "omnivamp": "omnivamp",
              "life steal": "omnivamp", "lifesteal": "omnivamp", "armor penetration": "armor_pen"}
BUFF_RX = re.compile(r"(@[^@]+@)(%?)\s*(?:\([^)]*\)\s*)?(?:bonus\s+)?(" + "|".join(sorted(BUFF_STATS, key=len, reverse=True))
                     + r")\b", re.I)
BUFF_SELF = re.compile(r"\b(gains?|grants? (?:himself|herself|itself|themselves))\b", re.I)
BUFF_NOT_SELF = re.compile(r"\b(enem\w*|target\w*|reduc\w*|slow\w*|shred\w*|steal\w*|loses?|all(?:y|ies|ied)|wraiths?|"
                           r"minions?|soldiers?|clones?|units?)\b", re.I)
# Conditions a fight never or rarely meets, or that the fight model can't follow: left to hand fixes.
BUFF_SKIP = re.compile(r"next (?:two|three|\d|@[^@]+@) (?:basic )?attacks|out of combat|not taking damage|hasn't been "
                       r"damaged|haven't been damaged|feared|while (?:camouflaged|invisible)|after exiting|recast|"
                       r"empower|toward (?:the )?mark|for each|per (?:additional|stack|rank)|\bBonus:|Upgraded|"
                       r"Camouflag|Invisib|True Sight|Stealth|while casting", re.I)
BUFF_DURATION = re.compile(r"\b(?:for|over|lasting) (?:the next |up to )?@([^@*]+)(?:\*[^@]*)?@ seconds?", re.I)


def buff_value(ref, pct_sign, ev):
    """(value, ratios) of a tooltip number: a share when the tooltip shows it as a percent."""
    m = REF.fullmatch(ref)
    if not m:
        return None, {}
    name, mult = m.group(1), m.group(2)
    lin, as_pct = ev.calc(name)
    if lin is None:
        return None, {}
    scale = 1.0
    if mult:
        scale = 1.0 if float(mult) == 100 else float(mult) / 100.0 if pct_sign else float(mult)
    elif pct_sign and not as_pct:
        scale = 0.01
    lin = lin.scale(scale)
    return lin.const(), {k: v for k, v in lin.items() if k != "const" and abs(v) > 1e-9}


def parse_buffs(body, ev):
    """Stats the tooltip says the caster gains: ({buff with duration}, {passive stats}). A passive part
    ("Passive: ... gains 30% Attack Speed") holds all fight; an active one lasts the duration its sentence names
    (a decaying bonus counts at half). Conditional bonuses the fight can't follow are left out (BUFF_SKIP)."""
    buff, passive = {}, {}
    section = "active"
    for raw in re.split(r"(?<=[.!?])\s+|<br\s*/?>", body):
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw)).strip()
        mark = re.match(r"(Passive|Active|Innate)\b", text)
        if mark:
            section = "passive" if mark.group(1) in ("Passive", "Innate") else "active"
        if not text or BUFF_SKIP.search(text):
            continue
        found = []
        for m in BUFF_RX.finditer(text):
            pre = text[:m.start()]
            if not BUFF_SELF.search(pre) or BUFF_NOT_SELF.search(pre[-80:]):
                continue
            if re.search(r"(increased to|up to|instead|doubled to)\s*$", pre, re.I) or re.search(r"ally", m.group(1), re.I):
                continue  # an alternative value (moving toward a champion, empowered) or a bonus for allies
            stat = BUFF_STATS[m.group(3).lower()]
            val, ratios = buff_value(m.group(1), m.group(2), ev)
            if not val and not ratios:
                continue
            is_pct = bool(m.group(2)) or "*100" in m.group(1) or (stat == "ms" and 0 < val < 3)
            if stat == "ms" and is_pct:
                stat = "ms_pct"
            if stat in ("armor", "mr") and (is_pct or set(ratios) == {"bonus_" + stat}):
                # A share of the caster's own total Armor or Magic Resist ("gains 30% Armor", Malphite W; "gains
                # 16% of Armor as bonus Armor", Poppy W: base share as const plus the same share of bonus): held
                # all fight when it is a passive part with no duration. A share of bonus only stays a lead.
                share = val if is_pct and not ratios else ratios["bonus_" + stat] if val > 1e-9 else 0.0
                if section == "passive" and share > 0 and not BUFF_DURATION.search(text[m.end():]):
                    key = f"{stat}_total_pct"
                    passive[key] = max(passive.get(key, 0.0), round(share, 4))
                continue
            if stat == "armor_pen" and not is_pct:
                continue  # flat penetration is lethality, scaled differently: a hand fix
            after = text[m.end():]
            if re.match(r"\W*decaying", after, re.I):
                val, ratios = val * 0.5, {k: v * 0.5 for k, v in ratios.items()}
            # Its duration: the first "for/over N seconds" after it (several stats can share one at the end).
            d = BUFF_DURATION.search(after)
            found.append((stat, val, ratios, ev.dv(d.group(1)) if d else 0.0))
        if not found:
            continue
        if section == "passive" and not any(f[3] for f in found):
            for stat, val, ratios, _ in found:
                if not ratios:  # a stat that grows with another stat is a kit passive's job (kit_passives.json)
                    passive[stat] = max(passive.get(stat, 0.0), round(val, 4))
            continue
        for stat, val, ratios, dur in found:
            if dur <= 0:
                continue
            # One duration per ability: the longest; a stat that lasts less counts for its share of it.
            if buff.get("duration") and dur != buff["duration"]:
                longest = max(dur, buff["duration"])
                for k in [k for k in buff if k != "duration"]:
                    buff[k] = round(buff[k] * buff["duration"] / longest, 6)
                val, ratios = val * dur / longest, {k: v * dur / longest for k, v in ratios.items()}
                buff["duration"] = longest
            buff.setdefault("duration", round(dur, 3))
            buff[stat] = round(max(buff.get(stat, 0.0), val), 4)
            for k, r in ratios.items():
                buff[f"{stat}_{k}"] = round(max(buff.get(f"{stat}_{k}", 0.0), r), 6)
    return (buff if len(buff) > 1 else {}), passive


# Crowd control named in a tooltip's <status> tags, strongest first, with typical durations
# (seconds) for when the tooltip gives none.
CC_KINDS = [("suppress", r"suppress", 1.5), ("stun", r"stun", 1.0), ("knockup", r"knock|airborne|pull", 0.75),
            ("charm", r"charm", 1.25), ("fear", r"fear|flee|terrif", 1.25), ("taunt", r"taunt", 1.25),
            ("sleep", r"sleep|drows", 1.5), ("polymorph", r"polymorph", 1.25), ("root", r"root|snare|immobil", 1.25),
            ("silence", r"silenc", 1.25), ("slow", r"slow", 1.5)]


def slow_amount(sentence, ev):
    """The slow's strength as a fraction, from the sentence after the slow tag: first a slow or speed
    number ("@SlowPercentage*-100@%", a negative fraction shown as a percent; "@SpeedSteal@%";
    "@MoveSpeedMod@"), else the first other percent that is not a health or damage share (Renata E's
    plain "30%"). "between @A@ and @B@%" takes the middle, like damage ranges. A slow "decaying
    over" its duration counts at half, the average of a linear decay. Before this, a multiplier in
    the reference broke the match and 52 slows fell back to 30% (Lissandra Q is 36%, Lulu Q 80%)."""
    def value(m):
        lin = ev.calc(m.group(1))[0]
        eff = re.fullmatch(r"effect(\d+)amount", m.group(1).lower())
        if lin is None and eff:  # older spells keep the slow in mEffectAmount (Vel'Koz R's "@Effect3Amount@%")
            vals = ((ev.spell.get("mEffectAmount") or [{}] * 99)[int(eff.group(1)) - 1] or {}).get("value") or []
            lin = Lin({"const": float(vals[min(ev.rank, len(vals) - 1)])}) if vals else None
        if lin is None or lin.const() == 0:  # a stat-scaled slow (Poppy Q) keeps its base part
            return None
        v = abs(lin.const() * (float(m.group(2)) if m.group(2) else 1.0))
        return v / 100.0 if v > 1 else v
    ref = r"@(?:spell\.[A-Za-z0-9_]+:)?([A-Za-z0-9_.]+?)(?:\*(-?[0-9.]+))?@"  # Jayce Q: @spell.JayceToTheSkies:Slow*-100@
    amt = None
    for m in re.finditer(ref, sentence):
        if re.search(r"slow|speed", m.group(1), re.I) and not re.search(r"duration|time|haste", m.group(1), re.I):
            amt = value(m)
            if amt is not None:
                rng = re.match(r"\s*and\s*" + ref, sentence[m.end():])
                if re.search(r"between\s*$", sentence[:m.start()]) and rng and value(rng) is not None:
                    amt = (amt + value(rng)) / 2
                break
    if amt is None:
        for m in re.finditer(ref + r"\s*%|(?<![@\w.])([0-9]+(?:\.[0-9]+)?)\s*%", sentence):
            if re.search(r"health|damage", sentence[m.end():m.end() + 30], re.I):
                continue
            if m.group(3):
                amt = float(m.group(3)) / 100.0
            elif not re.search(r"duration|time", m.group(1), re.I):
                amt = value(m)
            if amt is not None:
                break
    if amt is None:
        return 0.3
    if re.search(r"\bdecay", sentence, re.I):
        amt *= 0.5
    return round(min(0.9, amt), 3)


def parse_cc(text, ev):
    """The strongest crowd control an ability's tooltip names, and how long it lasts."""
    tags = [m for m in re.finditer(r"<status>([^<]+)</status>", text)]
    for kind, pat, default in CC_KINDS:
        # "Slowing himself" (Varus Q while charging) and "Vladimir is Slowed" (E at full charge)
        # are on the caster, not crowd control on enemies.
        hit = next((m for m in tags if re.search(pat, m.group(1), re.I)
                    and not re.match(r"\s*(?:him|her|it|them)sel(?:f|ves)\b", text[m.end():m.end() + 20], re.I)
                    and not re.search(r"(?:\b[Hh]e|\b[Ss]he|\b[A-Z][a-z']+)\s+is\s*$", text[max(0, m.start() - 40):m.start()])), None)
        if not hit:
            continue
        # The duration is usually the next "...Duration@" number in the same sentence.
        dur = None
        sentence = text[hit.end():hit.end() + 220].split(". ")[0]
        for ref in re.finditer(r"@(?:spell\.[A-Za-z0-9_]+:)?([A-Za-z0-9_.]+?)(?:\*[0-9.]+)?@", sentence):
            name = ref.group(1)
            # "...Length" too: Thresh Q's stun is TauntLength (1.5 s, was the 1 s default).
            if re.search(r"duration|time|length", name, re.I) and not re.search(r"cooldown|recharge", name, re.I):
                lin, _ = ev.calc(name)
                if lin is not None and lin.is_const() and 0.1 <= lin.const() <= 5:
                    dur = lin.const()
                    # "for up to @MaxStunDuration@ seconds based on distance" (Xerath E, 0.75 to
                    # 2.25 s): the middle of the min-max range, as for damage ranges.
                    other = re.sub(r"^(max|min)", lambda x: "min" if x.group(1).lower() == "max" else "max", name.lower())
                    lo, _ = ev.calc(other) if other != name.lower() else (None, None)
                    if lo is not None and lo.is_const() and lo.const() > 0:
                        dur = (dur + lo.const()) / 2
                    break
        if dur is None:
            # Not in the sentence: a value named for this crowd control and its duration anywhere
            # in the spell (TwistedFate's gold card "StunDuration", Ryze W "RootDuration").
            # A plain "<cc>Duration" wins; otherwise only a single such name (Aatrox Q's
            # "QKnockupDuration"), since two (Lux E's zone and linger) leave the choice open.
            names = [n for n in sorted(set(ev.values) | set(ev.calcs_lower))
                     if re.search(pat, n, re.I) and re.search(r"duration|length", n, re.I)
                     and not re.search(r"cooldown|recharge", n, re.I)]
            plain = [n for n in names if re.fullmatch(r"(?:base)?(?:" + pat + r")[a-z]*(?:duration|length)", n, re.I)]
            plain += [n for n in ("ccduration",) if n in ev.values]  # Ryze W roots for its CCDuration
            plain.sort(key=lambda n: not n.startswith(pat.split("|")[0]))  # Zoe E: sleep before drowsy
            pick = plain[:1] or (names if len(names) == 1 else [])
            for name in pick:
                lin, _ = ev.calc(name)
                if lin is not None and 0.1 <= lin.const() <= 5:
                    dur = lin.const()
        out = {"type": kind, "duration": round(dur if dur is not None else default, 3)}
        if kind == "slow":
            out["amount"] = slow_amount(sentence, ev)
        return out
    return None


SHIELD_TAG = re.compile(r"<shield>(.*?)</shield>", re.S | re.I)


def parse_shield(body, ev):
    """The shield an ability gives (its first <shield> amount) and how long it lasts."""
    for m in SHIELD_TAG.finditer(body):
        ref = REF.search(m.group(1))
        if not ref:
            continue
        lin, is_pct = ev.calc(ref.group(1))
        if lin is None or is_pct or ref.group(2) or "%" in m.group(1)[ref.end():ref.end() + 2]:
            continue
        if lin.const() <= 0 and not any(k != "const" for k in round_lin(lin)):
            continue
        dur = 2.5
        sentence = body[m.end():m.end() + 160].split(". ")[0]
        for d in REF.finditer(sentence):
            if re.search(r"duration|time|length", d.group(1), re.I) and not re.search(r"cooldown|recharge", d.group(1), re.I):
                dl, _ = ev.calc(d.group(1))
                if dl is not None and dl.is_const() and 0.5 <= dl.const() <= 8:
                    dur = dl.const()
                    break
        return {"scaling": round_lin(lin), "duration": round(dur, 3)}
    return None


def spell_cost(spell, rank):
    """Mana or energy per cast at this rank."""
    costs = spell.get("mana") or []
    return round(float(costs[min(rank, len(costs)) - 1]), 2) if costs else 0.0


# Resource types in the CharacterRecord (AbilityResourceSlotInfo.arType) and its value hashes.
RESOURCES = {0: "mana", 1: "energy"}
AR_BASE, AR_PER_LEVEL, AR_REGEN, AR_REGEN_PER_LEVEL = "{726ee5cd}", "{6216bf7b}", "{c4ab3550}", "{3a509002}"


def resource(record):
    """The champion's ability resource: kind, pool and regeneration per second (base and per level)."""
    ar = record.get("primaryAbilityResource") or {}
    kind = RESOURCES.get(ar.get("arType", 0) if ar else 0)
    num = lambda k: round(float((ar.get(k) or {}).get("baseValue", 0.0)), 4)  # noqa: E731
    if not kind or num(AR_BASE) <= 0:
        return {"kind": "none"}
    return {"kind": kind, "pool": num(AR_BASE), "pool_per_level": num(AR_PER_LEVEL),
            "regen": num(AR_REGEN), "regen_per_level": num(AR_REGEN_PER_LEVEL)}


HEAL_TAG = re.compile(r"<healing>(.*?)</healing>", re.S | re.I)


def parse_heal(body, ev):
    """The Health an ability restores to its caster (its first flat <healing> amount). Heals that
    are a share of damage dealt or of missing Health are left out."""
    m = first_flat_heal(body, ev)
    return {"scaling": round_lin(m[1])} if m else None


def first_flat_heal(body, ev):
    """(the <healing> match, its amount) of an ability's first flat heal, or None."""
    for m in HEAL_TAG.finditer(body):
        ref = REF.search(m.group(1))
        if not ref:
            continue
        lin, is_pct = ev.calc(ref.group(1))
        if lin is None or is_pct or ref.group(2) or "%" in m.group(1):
            continue
        if lin.const() <= 0 and not any(k != "const" for k in round_lin(lin)):
            continue
        return m, lin
    return None


def heal_over(body, ev, duration):
    """Seconds the first flat heal is restored over ("<healing>X Health</healing> over @HoTDuration@ seconds",
    "to nearby allies over ...", "over the duration": the ability's own duration): Soraka Q, Janna R, Milio W,
    Master Yi W. 0 for an instant heal. The 5v5 lands these a tick at a time, so a heal over time counts the Health
    it fills as it comes in rather than one lump at the cast."""
    m = first_flat_heal(body, ev)
    if not m:
        return 0.0
    after = plain_text(body[m[0].end():m[0].end() + 160])
    om = re.match(r"\s*(?:to [^.]{0,40}?)?" + OVER_TIME.pattern.lstrip("\\s*"), after, re.I)
    if not om:
        return 0.0
    if om.group(2):
        d = float(om.group(2))
    elif om.group(1):
        o_lin, _ = ev.calc(om.group(1))
        d = o_lin.const() if o_lin is not None and o_lin.is_const() else 0.0
    else:
        d = duration
    return round(d, 3) if 0.5 <= d <= 30 else 0.0


def wiki_cast_time(field):
    """The League wiki's cast time when it is one plain number or "none" (0); None for forms, formulas and notes."""
    f = (field or "").strip()
    if f.lower() == "none":
        return 0.0
    m = re.fullmatch(r"(?:\{\{fd\|)?(\d+(?:\.\d+)?)(?:\}\})?", f)
    return float(m.group(1)) if m else None


def wiki_lifesteal(a, kit, game_name):
    """lifesteal_eff from the League wiki's kit text (data/wiki/kit_facts.json "lifesteal"): the ability's damage
    applies life steal (Samira's Q and R, Warwick's Q, Smolder's Q at 50%). Matched by the ability's name, so the
    other form of a two-form slot doesn't take it (Nidalee's Takedown applies it; her Javelin Toss, modeled, doesn't).
    Hand overrides still win."""
    name = game_name.split(" / ")[0].strip().lower()
    for w in kit:
        if w.get("slot") == a["slot"] and w.get("name", "").lower() == name and w.get("lifesteal"):
            eff = w["lifesteal"]["effectiveness"] / 100
            a["lifesteal_eff"] = round(eff, 3)
            a["notes"].append(f"applies life steal at {eff:.0%} (League wiki)")


def wiki_cast_fix(a, wiki_ability):
    """A cast time the game record leaves out: none in the record (and none read from it) but one on the wiki
    (Aatrox Q, Cassiopeia R, Pyke R, self-cast ultimates). Hand overrides still win. Archive check 2026-11-30 (1,244
    games): champion share rank 0.710 -> 0.718, error 5.84 -> 5.82. The other direction (the record's 0.25 template
    where the wiki says none: 79 abilities, mostly dashes) is NOT applied: it made the archive worse (champion error
    2.42 -> 2.44; Vayne, Orianna, Riven, already over-credited, got more), so revisit it after the attack over-credit."""
    w = wiki_cast_time((wiki_ability or {}).get("cast time"))
    if w is not None and a["cast_time"] == 0 and w > 0:
        a["cast_time"] = round(min(w, 1.5), 3)
        a["notes"].append("cast time from the League wiki (the game record has none)")
REF_OR_NUM = r"(?:@(?:spell\.[A-Za-z0-9_]+:)?([A-Za-z0-9_.{}]+?)(?:\*(-?[0-9.]+))?@|\b(\d+(?:\.\d+)?)(?=%))"
HEAL_DEALT = re.compile(REF_OR_NUM + r"\s*%?\s*(?:\(\+[^)]*\)\s*)?of (?:all |the )?(?:post-mitigation )?damage(?! taken)", re.I)
HEAL_MISSING = re.compile(REF_OR_NUM + r"\s*%\s*(?:of (?:his|her|its|their) )?missing Health", re.I)
HEAL_MAX_HP = re.compile(REF_OR_NUM + r"\s*%\s*(?:of (?:his|her|its|their) )?max(?:imum)? Health", re.I)


def heal_share(m, ev):
    """A heal's share (0-1) from a REF@...@ or a literal number before '%': a *100 display or a percent calc
    already holds the fraction; otherwise the shown number is a percent."""
    if m.group(3):
        return Lin({"const": float(m.group(3)) / 100})
    lin, is_pct = ev.calc(m.group(1))
    if lin is None:
        return None
    if m.group(2) or is_pct:
        return lin
    shown_pct = m.string[m.end(1):m.end(1) + 3].lstrip("@").startswith("%")
    return lin.scale(0.01) if shown_pct or lin.const() > 1.5 else lin


def parse_heal_more(body, ev):
    """The self-heals parse_heal leaves out, from each <healing> text: a share of the ability's damage
    (heal_dealt), a share of missing Health (heal_missing: per champion hit up to max_hits when the text says
    "per enemy champion ... up to a max of", one hit when it says "On champion hit", else once per cast) and a
    share of max Health restored over a duration (heal_over). Passive parts (the kit's, not the cast's),
    alternative forms ("Instead") and heals for allies only are skipped. Returns (fields, flat heal or None):
    the flat heal written beside a missing-Health share (Gangplank W), which parse_heal skips."""
    out, flat = {}, None
    for m in HEAL_TAG.finditer(body):
        t = m.group(1)
        before = re.split(r"(?<=[.!?])\s+|<br\s*/?>", body[:m.start()])[-1]
        so_far = plain_text(body[:m.start()])
        after = body[m.end():m.end() + 120]
        if (so_far.rfind("Passive") > so_far.rfind("Active") or re.search(r"Instead|^\s*Allies", plain_text(before))
                or re.match(r"\s*to (?:them|allies|\w+ allies)", plain_text(after))):
            continue
        if (d := HEAL_DEALT.search(t)) and "heal_dealt" not in out:
            lin = heal_share(d, ev)
            if lin is not None and (lin.const() > 0 or not lin.is_const()):
                out["heal_dealt"] = round_lin(lin)
                flat = flat_before(t, d, ev) or flat
            continue
        if (mm := HEAL_MISSING.search(t)) and "heal_missing" not in out:
            lin = heal_share(mm, ev)
            if lin is None or not lin.is_const() or lin.const() <= 0:
                continue
            hm = {"share": round(lin.const(), 4)}
            cap = re.search(r"per enemy champion.{0,80}?up to a max of\s*<healing>\s*" + REF_OR_NUM, body[m.start():], re.S)
            if cap and (cl := heal_share(cap, ev)) is not None and cl.is_const():
                hm["max_hits"] = max(1, round(cl.const() / lin.const()))
            elif re.search(r"On (?:enemy )?champion hit", before, re.I):
                hm["max_hits"] = 1
            out["heal_missing"] = hm
            flat = flat_before(t, mm, ev) or flat
            continue
        if (mx := HEAL_MAX_HP.search(t)) and "heal_over" not in out:
            dur = re.match(r"\s*over\s*(?:@([A-Za-z0-9_.{}]+?)@|(\d+(?:\.\d+)?))\s*seconds", plain_text(after))
            lin = heal_share(mx, ev)
            if dur and lin is not None and lin.is_const():
                dl = Lin({"const": float(dur.group(2))}) if dur.group(2) else ev.calc(dur.group(1))[0]
                d = dl.const() if dl is not None and dl.is_const() else 0
                if 0.5 <= d <= 30:
                    out["heal_over"] = {"scaling": {"max_hp": round(lin.const(), 4)}, "duration": round(d, 3)}
    return out, flat


def flat_before(t, share_match, ev):
    """The flat heal written before a share in the same <healing> text ("@BaseHeal@ plus @Pct@% missing Health")."""
    first = REF.search(t)
    if not first or first.start() >= share_match.start() or t[first.end():first.end() + 1] == "%":
        return None
    fl, is_pct = ev.calc(first.group(1))
    if fl is None or is_pct or (fl.is_const() and fl.const() <= 0):
        return None
    return {"scaling": round_lin(fl)}


def plain_text(s):
    return re.sub(r"<[^>]+>", "", s)


def attack_windup(record):
    """Share of an attack's time spent winding up before it fires: the game's 30% base plus the
    champion's offset, or its own cast/total attack time when the record gives them."""
    ba = record.get("basicAttack") or {}
    if ba.get("mAttackCastTime") and ba.get("mAttackTotalTime"):
        return round(float(ba["mAttackCastTime"]) / float(ba["mAttackTotalTime"]), 4)
    return round(0.3 + float(ba.get("mAttackDelayCastOffsetPercent") or 0.0), 4)


def cast_timing(spell, rank, targeting):
    """How long the ability holds the caster: its cast time (the wind-up before it fires) and,
    for channels, how long it keeps the caster busy afterwards (lock). Missing cast times are
    instant. Self-targeted buffs and toggled auras go off at once in game whatever the record's
    template says; casts that borrow the attack's wind-up (cast_from_attack) scale with
    attack speed like an attack."""
    raw = spell.get("spellCastTime")
    older = spell.get("mCastTime") or 0
    # The newer field is often left at its template (0.25, or 0 with no total time); then the
    # older field holds the real cast time.
    if raw is None or (older > 0.01 and (raw == 0.25 or (raw == 0 and not spell.get("spellTotalTime")))):
        raw = older
    cast = max(0.0, float(raw or 0.0))
    if targeting == "Self" or (spell.get("bIsToggleSpell") and targeting in ("SelfAoe", "")):
        cast = 0.0
    out = {"cast_time": round(min(cast, 1.5), 3)}
    channel = per_level(spell.get("mChannelDuration"), rank) or 0.0
    if spell.get("mUseChargeChanneling"):
        channel *= 0.5  # charged abilities are usually let go halfway
    if channel > 0:
        out["lock"] = round(channel, 3)
    auto = spell.get("mUseAutoattackCastTimeData")
    if isinstance(auto, dict):
        parts = ((auto.get("mAutoattackCastTimeCalculation") or {}).get("mFormulaParts") or [])
        mult = next((float(x["mNumber"]) for x in parts if "mNumber" in x), 1.0)
        out["cast_from_attack"] = round(mult, 3)
    return out


def per_level(v, rank):
    """A FloatPerSpellLevel or plain number at this rank (lists start at rank 0)."""
    if isinstance(v, dict):
        vals = v.get("mPerLevelValues")
        return float(vals[min(rank, len(vals) - 1)]) if vals else None
    if isinstance(v, list):
        return float(v[min(rank, len(v) - 1)]) if v else None
    if isinstance(v, (int, float)):
        return float(v)
    return None


SELF_TARGETING = {"Self", "SelfAoe"}
FAKE_RANGE = 5000  # castRange 25000 (or 10000) means "aimed anywhere"; the targeter has the real range


def parse_geometry(spell, slot, area, attack_range):
    """Where an ability reaches and what it covers, in game units, from the targeter
    the game draws when aiming it (mTargeterDefinitions), falling back to the spell's
    own cast range, radius and line width. Missile speed 0 means it lands at once."""
    rank = rank_for(slot)
    targeting = (spell.get("mTargetingTypeData") or {}).get("__type", "")
    targeters = ((spell.get("mClientData") or {}).get("mTargeterDefinitions")) or []
    by_type = {}
    for t in targeters:
        by_type.setdefault(t.get("__type", ""), t)
    line, aoe, cone = by_type.get("TargeterDefinitionLine"), by_type.get("TargeterDefinitionAoe"), by_type.get("TargeterDefinitionCone")
    rng = by_type.get("TargeterDefinitionRange")
    arc = by_type.get("TargeterDefinitionArc")
    missile = (spell.get("mMissileSpec") or {})
    speed = per_level((missile.get("movementComponent") or {}).get("mSpeed"), rank) or 0.0
    if speed < 300:
        speed = per_level(spell.get("missileSpeed"), rank) or 0.0
    if speed < 300 or speed > 6000:
        speed = 0.0
    cast_range = per_level(spell.get("castRangeDisplayOverride"), rank) or per_level(spell.get("castRange"), rank) or 0.0
    anywhere = cast_range >= FAKE_RANGE
    if anywhere:
        cast_range = 0.0

    g = {"shape": "single", "range": 0.0, "radius": 0.0, "width": 0.0, "angle": 0.0, "speed": round(speed),
         "on_self": targeting in SELF_TARGETING}
    if cone:
        g.update(shape="cone", range=per_level(cone.get("coneRange"), rank) or cast_range,
                 angle=per_level(cone.get("coneAngleDegrees"), rank) or 45.0)
    elif line and area == "line" or line and not aoe:
        width = per_level(line.get("lineWidth"), rank) or per_level(spell.get("mLineWidth"), rank) or \
            per_level(missile.get("mMissileWidth"), rank) or 80.0
        g.update(shape="line", range=per_level(line.get("overrideBaseRange"), rank) or cast_range, width=width)
    elif aoe or arc or area == "aoe":
        t = aoe or arc or {}
        radius = per_level(t.get("overrideRadius"), rank) or per_level(spell.get("castRadius"), rank) or 0.0
        reach = per_level(t.get("constraintRange"), rank) or cast_range
        if g["on_self"]:
            radius = radius or reach
            reach = 0.0
        if g["on_self"] and radius < 150:
            # No real area (a placeholder castRadius): a self buff whose damage lands
            # through the champion's attacks, so it reaches whatever they can attack.
            g.update(shape="single", range=float(attack_range), self_buff=True)
        else:
            g.update(shape="circle", range=reach, radius=radius or 300.0)
    if rng and per_level(rng.get("overrideBaseRange"), rank):
        g["range"] = max(g["range"], per_level(rng.get("overrideBaseRange"), rank))
    if g["shape"] == "single" and g["on_self"]:
        g.update(range=float(attack_range), self_buff=True)
    elif g["shape"] == "single":
        g["range"] = cast_range if 0 < cast_range < FAKE_RANGE else 0.0
    if not g["range"] and not (g["on_self"] and g["shape"] in ("circle", "single")):
        # Nothing usable: melee-ish abilities reach a little past the attack, others a typical cast range.
        if anywhere and g["shape"] in ("line", "circle"):
            g["range"] = 1500.0 if g["shape"] == "line" else 900.0  # long-range or global: far, but fought nearby
        else:
            g["range"] = max(attack_range + 100, 600.0) if g["shape"] != "single" or attack_range >= 300 else attack_range + 50
        g["range_guessed"] = True
    if g["on_self"]:
        g["speed"] = 0
    for k in ("range", "radius", "width", "angle"):
        g[k] = round(float(g[k]), 1)
    return g


def parse_passives(bin_data, record, rules, strings, base, attack_range, notes, spell_objs=None, wiki_lifesteal=0.0):
    """The champion's passive damage (its tooltip's damage numbers, as for abilities) with
    when it lands, from data/passives.json."""
    path = record.get("mCharacterPassiveSpell")
    obj = find_spell(bin_data, path) if rules and path else None
    if obj is None:
        if rules:
            notes.append("P: passive spell data not found")
        return []
    parsed = parse_spell("P", obj, strings, base, attack_range)
    ev = Evaluator(obj.get("mSpell") or {}, RANKS.get("P", 1), base, set())

    def value(v, default, ev=ev):
        if isinstance(v, (int, float)):
            return float(v)
        if isinstance(v, str):
            lin, _ = ev.calc(v)
            if lin is not None and lin.is_const():
                return lin.const()
            notes.append(f"P: value {v} not found")
        return default

    out = []
    for rule in rules:
        want = rule.get("calcs")
        src, rev = parsed, ev
        if rule.get("spell"):  # numbers from an ability's spell (Blitzcrank's Static Field passive is R's)
            sobj = (spell_objs or {}).get(rule["spell"])
            if sobj is None:
                notes.append(f"P: {rule['spell']} spell data not found")
                continue
            src = parse_spell(rule["spell"], sobj, strings, base, attack_range)
            rev = Evaluator(sobj.get("mSpell") or {}, RANKS.get(rule["spell"], 1), base, set())
        hits = [dict(h, per_second=False) for h in src["hits"]
                if (want is None and not h["alt"]) or (want and h["calc"].split("~")[0] in want)]
        if rule.get("hits"):  # whole hits by hand: an ability's passive on-hit that the passive tooltip lacks
            hits = [dict(h, per_second=False) for h in rule["hits"]]
        elif rule.get("scaling"):  # the hit's numbers by hand (e.g. without the attack's own AD it replaces)
            hits = [dict(h, scaling=dict(rule["scaling"])) for h in hits[:1]] or [
                {"type": rule.get("type", "magic"), "calc": "Manual", "scaling": dict(rule["scaling"]),
                 "target": "flat", "per_second": False, "alt": False}]  # a passive scripted without tooltip numbers (Bard's meeps)
        mult = float(rule.get("mult", 1.0))
        if mult != 1.0:
            for h in hits:
                h["scaling"] = {k: round_coef(c * mult) for k, c in h["scaling"].items()}
        hits = [h for h in hits if h["scaling"]]
        if not hits:
            notes.append(f"P: no damage for {rule.get('calcs') or 'its passive'}")
            continue
        # aoe_calcs: what the other enemies near the target take instead of the main hit (Sylas' Petricite Burst).
        aoe_hits = [dict(h, per_second=False) for h in parsed["hits"]
                    if rule.get("aoe_calcs") and h["calc"].split("~")[0] in rule["aoe_calcs"] and h["scaling"]]
        if rule.get("aoe_calcs") and not aoe_hits:
            notes.append(f"P: no damage for {rule['aoe_calcs']}")
        out.append({
            "trigger": rule["trigger"],
            "every": max(1, int(round(value(rule.get("every"), 1)))),
            "cooldown": round(value(rule.get("cooldown"), 0.0), 3),
            "per_target": bool(rule.get("per_target")),
            "charges": int(rule.get("charges", 1)),
            "max_charges": max(1, int(round(value(rule.get("max_charges"), 1)))),
            "aoe": bool(rule.get("aoe")),
            "below_hp": round(value(rule.get("below_hp"), 0.0), 3),
            "ability_cdr": round(value(rule.get("ability_cdr"), 0.0), 3),
            **({"restore": float(rule["restore"])} if rule.get("restore") else {}),
            **({"basic_cdr": float(rule["basic_cdr"])} if rule.get("basic_cdr") else {}),
            **({"needs_hit": True} if rule.get("needs_hit") else {}),
            **({"needs_stunned": True} if rule.get("needs_stunned") else {}),
            **({"legs": int(rule["legs"])} if rule.get("legs") else {}),
            # Known League bugs (data/known_bugs.json): the passive's own crit multiplier, extra on-hit applications.
            **({"crit_mult": float(rule["crit_mult"])} if rule.get("crit_mult") else {}),
            **({"onhit_extra": int(rule["onhit_extra"])} if rule.get("onhit_extra") else {}),
            **({"own_instance": True} if rule.get("own_instance") else {}),
            **({"line": rule["line"]} if rule.get("line") else {}),
            **({"onhit": float(rule["onhit"])} if rule.get("onhit") else {}),
            **({"crits": True} if rule.get("crits") else {}),
            **({"aoe_hits": aoe_hits, "aoe_radius": round(value(rule.get("aoe_radius"), 350.0), 3)} if aoe_hits else {}),
            **({"charged_as": round(value(rule["charged_as"], 0.0), 4)} if rule.get("charged_as") else {}),
            **({"charge_duration": round(value(rule["charge_duration"], 0.0), 3)} if rule.get("charge_duration") else {}),
            **({"ready_slot": rule["ready_slot"]} if rule.get("ready_slot") else {}),
            **({"stack_tick": round(value(rule["stack_tick"], 0.0, rev), 3)} if rule.get("stack_tick") else {}),
            **({"ability_damage": True} if rule.get("ability_damage") else {}),
            **({"onhit_effect": True} if rule.get("onhit_effect") else {}),
            # Re-armed whenever the champion becomes unseen (Kha'Zix Unseen Threat): stealth resets its cooldown.
            **({"unseen": True} if rule.get("unseen") else {}),
            # Samira's blade (League wiki): attacks only within reach, hits from the listed abilities, more damage the
            # more Health the target is missing.
            **({"within": float(rule["within"])} if rule.get("within") else {}),
            **({"slots": rule["slots"]} if rule.get("slots") else {}),
            **({"missing_amp": float(rule["missing_amp"])} if rule.get("missing_amp") else {}),
            **({"missing_max": float(rule["missing_max"])} if rule.get("missing_max") else {}),
            # The innate's damage applies life steal (League wiki kit text, data/wiki/kit_facts.json); "lifesteal": false
            # in passives.json when the wiki's sentence is about another part of the innate.
            **({"lifesteal_eff": wiki_lifesteal} if wiki_lifesteal and rule.get("lifesteal", True) else {}),
            "hits": hits,
        })
    return out


def eval_hits(specs, spell_obj, slot, base):
    """Hits named by calc and evaluated from a spell's own formulas: {"calc", "type", "target", "mult"}."""
    out = []
    for h in specs:
        if "scaling" in h:
            out.append({"alt": False, "per_second": False, "target": "flat", **h})
            continue
        notes = set()
        ev = Evaluator((spell_obj or {}).get("mSpell") or {}, rank_for(slot), base, notes)
        lin, _ = ev.calc(h["calc"])
        mult = h.get("mult", 1.0)
        out.append({"calc": h["calc"], "type": h.get("type", "magic"),
                    "scaling": {k: round_coef(v * mult) for k, v in (lin or {}).items() if abs(v) > 1e-9},
                    "target": h.get("target", "flat"), "per_second": h.get("per_second", False), "alt": False})
    return out


def spell_cooldown(spell, rank):
    """The spell's cooldown at this rank, as parse_spell reads it (Mayhem's own cooldown layer; an ammo ability's
    recharge time when it is longer)."""
    cooldown = spell.get("cooldownTime") or [0.0] * 7
    for mode in MODE_LAYERS:
        mode_cd = ((spell.get(COOLDOWN_OVERRIDE) or {}).get(mode) or {}).get("value")
        if mode_cd:
            cooldown = mode_cd
    cd = float(cooldown[min(rank, len(cooldown) - 1)])
    recharge = spell.get("mAmmoRechargeTime") or []
    if recharge and float(recharge[min(rank, len(recharge) - 1)]) > cd:
        cd = float(recharge[min(rank, len(recharge) - 1)])
    return cd


def add_rank_values(a, spell_obj, base):
    """Values at every rank below the level-18 one, for fights at lower levels with a skill order (the simulator's
    --skill-order): each hit's "by_rank" scaling (index = rank - 1) and the ability's "cooldown_by_rank". A hit's
    final scaling (after hand fixes) is scaled term by term by how its calculation changes with rank, so fixes that
    multiply it (hit_mults, weights) carry over; terms its calculation doesn't have stay as they are. A cooldown set by
    hand (it differs from the spell's own) gets no per-rank list."""
    spell = (spell_obj or {}).get("mSpell") or {}
    top = int(a.get("rank") or 1)
    if not spell or top <= 1:
        return
    evs = {r: Evaluator(spell, r, base, set()) for r in range(1, top + 1)}
    for h in a.get("hits", []):
        name = h.get("calc")
        if not name:
            continue
        lin_top = evs[top].calc(name)[0]
        if lin_top is None:
            continue
        rows, differs = [], False
        for r in range(1, top + 1):
            lin = evs[r].calc(name)[0] if r != top else lin_top
            if lin is None:
                rows = None
                break
            row = {}
            for k, v in h["scaling"].items():
                t = lin_top.get(k, 0.0)
                row[k] = round_coef(v * lin.get(k, 0.0) / t) if abs(t) > 1e-12 else v
            differs = differs or row != h["scaling"]
            rows.append(row)
        if rows and differs:
            h["by_rank"] = rows
    try:
        cds = [spell_cooldown(spell, r) for r in range(1, top + 1)]
    except (TypeError, ValueError, IndexError):
        return
    if abs(cds[-1] - a.get("cooldown", -1)) < 1e-6 and any(abs(c - cds[-1]) > 1e-6 for c in cds):
        a["cooldown_by_rank"] = [round(c, 3) for c in cds]


def apply_fix(a, fix, spell_obj, base):
    """A hand fix (champion_overrides.json) on one parsed ability."""
    # ally_only ["heal"/"shield"]: the parsed amount goes to allies only (Soraka W): kept as ally_heal/ally_shield
    # for what you produce for the team, before a "heal": null in the same fix takes it off yourself.
    for part in fix.get("ally_only", []):
        if a.get(part):
            a["ally_" + part] = a[part]
    for k, v in fix.items():
        if k == "geometry":
            a["geometry"].update(v)
        elif k == "hit_mults":  # {calc name: multiplier}, e.g. a recast or a hit count
            for h in a["hits"]:
                if h["calc"] in v:
                    h["scaling"] = {s: round_coef(c * v[h["calc"]]) for s, c in h["scaling"].items()}
        elif k in ("hit_adds", "stack_adds"):  # {calc name: {stat: amount}} added to a hit (Renekton's Rampage);
            # stack_adds: permanent stacks assumed at level 18 (Nasus Q), kept apart too so Stackosaurus Rex can double them
            for h in a["hits"]:
                for stat, amt in v.get(h["calc"], {}).items():
                    h["scaling"][stat] = round_coef(h["scaling"].get(stat, 0) + amt)
                    if k == "stack_adds":
                        h.setdefault("stack_adds", {})[stat] = amt
        elif k == "true_share":  # {calc name: share or {base, per_level}} dealt as true damage (Gwen Q centre)
            for h in a["hits"]:
                if h["calc"] in v:
                    h["true_share"] = v[h["calc"]]
        elif k == "hit_while":  # {calc name: slots}: the hit lands only while one of those slots' casts lasts (Zed's shadows)
            for h in a["hits"]:
                if h["calc"] in v:
                    h["while"] = v[h["calc"]]
        elif k == "alt_calcs":  # damage numbers that replace the main hit rather than add to it
            for h in a["hits"]:
                if h["calc"] in v:
                    h["alt"] = True
        elif k == "calcs":  # only these of the parsed numbers count (one of several spells in a slot)
            a["hits"] = [dict(h, alt=False) for h in a["hits"] if h["calc"] in v]
        elif k == "hits":  # hits given outright, or named by calc and evaluated from the spell
            a["hits"] = eval_hits(v, spell_obj, a["slot"], base)
        elif k == "cooldown_calc":  # a cooldown kept in one of the spell's formulas
            notes = set()
            lin, _ = Evaluator((spell_obj or {}).get("mSpell") or {}, rank_for(a["slot"]), base, notes).calc(v)
            if lin:
                a["cooldown"] = round(lin.const(), 3)
        elif k == "debuff":  # {duration, mr_shred, armor_shred, mr_reduce, armor_reduce, damage_taken, own_hits}:
            # a number, or the name of one of the spell's own values, read at the level-18 rank (percent
            # values become shares; duration and the flat *_reduce amounts stay as they are)
            ev = Evaluator((spell_obj or {}).get("mSpell") or {}, rank_for(a["slot"]), base, set())
            out = {}
            for dk, dval in v.items():
                if isinstance(dval, str):
                    x = abs(ev.dv(dval))
                    share = dk not in ("duration", "ramp") and not dk.endswith("_reduce")
                    dval = round(x / 100.0 if share and x > 1 else x, 4)
                out[dk] = dval
            a["debuff"] = out
        elif k == "buff":  # {duration, as, ms_pct, ms_ap, ...}: a number, or the name of one of the spell's own values
            # at the level-18 rank (a percent written as a whole number, like 35, becomes 0.35; duration stays)
            ev = Evaluator((spell_obj or {}).get("mSpell") or {}, rank_for(a["slot"]), base, set())
            out = {}
            for bk, bval in v.items():
                if isinstance(bval, str):
                    x = ev.dv(bval)
                    bval = round(x / 100.0 if bk != "duration" and abs(x) > 1 else x, 6)
                out[bk] = bval
            a["buff"] = out
        elif k == "no_crit":  # the spell value of the flat damage a crit doesn't multiply (Yasuo's Q: TotalDamageCrit
            # is BaseDamage + AD x crit damage), read at the level-18 rank
            ev = Evaluator((spell_obj or {}).get("mSpell") or {}, rank_for(a["slot"]), base, set())
            a["no_crit_flat"] = round(ev.dv(v), 3)
        elif k == "pet" and isinstance(v, dict):
            a["pet"] = {pk: (eval_hits(pv, spell_obj, a["slot"], base) if pk in ("hits", "slam") else pv) for pk, pv in v.items()}
        elif k not in ("why", "variants", "ally_only"):
            a[k] = v


def make_variant(base_ability, spec, bin_data, slot_spell, strings, base, attack_range):
    """One version of an ability slot: a copy of the parsed ability, or another spell of the champion
    ("spell"), with its own hand fixes."""
    import copy
    slot = base_ability["slot"]
    spell_obj = find_spell(bin_data, spec["spell"]) if spec.get("spell") else slot_spell
    if spec.get("spell") and spell_obj:
        v = parse_spell(slot, spell_obj, strings, base, attack_range)
        v["cost"] = base_ability.get("cost", 0.0)
    else:
        v = copy.deepcopy({k: x for k, x in base_ability.items() if k != "variants"})
    apply_fix(v, {k: x for k, x in spec.items() if k != "spell"}, spell_obj, base)
    v["notes"] = []
    v.pop("mode_overrides", None)
    return v


# A line skillshot that ends on the first unit it hits, so a minion in front of a champion takes it (Ezreal Q,
# Morgana Q, Thresh Q): its text says "the first enemy/unit/target hit", or its missile has DestroyOnHit (Blitzcrank Q,
# whose text says only "the first enemy hit" too). Not one the text gives to champions only, which flies through
# minions (Ashe R, Varus R, Ezreal W: "the first champion hit"), nor one that hits all enemies on its line (Braum R,
# Gwen R, whose recast missile alone has DestroyOnHit).
FIRST_UNIT_RX = re.compile(r"\b(?:first (?:enemy |unit |target )(?:unit )?(?:hit|struck)|stops on the first (?:enemy|unit))\b", re.I)
CHAMPION_ONLY_RX = re.compile(r"\bfirst (?:enemy )?champion\b|\b(?:sticks|attaches) to (?:the first |an )?(?:enemy )?champion\b", re.I)
ALL_HIT_RX = re.compile(r"\ball enemies\b|\benemies (?:hit|in (?:a|the|its) (?:line|path))\b|\ball others hit\b", re.I)


def missile_stops(text, destroy_on_hit):
    if CHAMPION_ONLY_RX.search(text) or ALL_HIT_RX.search(text):
        return False
    return bool(FIRST_UNIT_RX.search(text)) or destroy_on_hit


def find_spell(bin_data, path):
    if path in bin_data:
        return bin_data[path]
    low = path.lower()
    for k, v in bin_data.items():
        if k.lower() == low:
            return v
    tail = path.split("/")[-1].lower()
    for k, v in bin_data.items():
        if isinstance(v, dict) and v.get("__type") == "SpellObject" and k.lower().endswith("/" + tail):
            return v
    return None


# ---------------------------------------------------------------------------
# ARAM Mayhem balance table
# ---------------------------------------------------------------------------

# AramHex's per-champion summoner-spell pairs (data/aramhex/patches/<patch>/spells.json: "a+b" -> [games, wins]).
ARAMHEX_PATCHES = os.path.join(HERE, "..", "..", "data", "aramhex", "patches")
MARK_ID = "32"  # SummonerSnowball


def load_mark_shares(version):
    """Share of each champion's games (by numeric id) with Mark, from AramHex's summoner pairs for this patch (or the
    latest patch before it that AramHex has), and the patch used."""
    have = sorted((d for d in os.listdir(ARAMHEX_PATCHES) if os.path.isfile(os.path.join(ARAMHEX_PATCHES, d, "spells.json"))),
                  key=lambda d: [int(x) for x in d.split(".")])
    use = [d for d in have if [int(x) for x in d.split(".")] <= [int(x) for x in version.split(".")]] or have
    if not use:
        return {}, None
    with open(os.path.join(ARAMHEX_PATCHES, use[-1], "spells.json"), encoding="utf-8") as f:
        pairs = json.load(f)
    out = {}
    for cid, rows in pairs.items():
        games = sum(v[0] for v in rows.values())
        if games > 0:
            out[cid] = round(sum(v[0] for k, v in rows.items() if MARK_ID in k.split("+")) / games, 4)
    return out, use[-1]


TAKEDOWN_RATES = os.path.join(HERE, "..", "..", "research", "headliners", "takedown_rates.json")


def load_takedown_rates():
    """Takedowns (kills + assists) per minute by champion id, and by role for champions with too few games: the owner's
    archived lobbies, all ten players (research/headliners/takedown_rates.py; aggregates)."""
    if not os.path.exists(TAKEDOWN_RATES):
        return {}, {}
    with open(TAKEDOWN_RATES, encoding="utf-8") as f:
        d = json.load(f)
    return ({k: v["takedowns_pm"] for k, v in d.get("champions", {}).items()},
            {k: v["takedowns_pm"] for k, v in d.get("roles", {}).items()})


def load_mayhem_balance(path):
    """Per-champion Mayhem modifiers from data/wiki/mayhem_modifiers.json (fractions, ability haste in
    points), as the multipliers and bonuses the engine reads. Champions it leaves out have none."""
    with open(path, encoding="utf-8") as f:
        src = json.load(f)
    out = {}
    for name, e in src["champions"].items():
        m = e.get("mayhem") or {}
        out[norm(name)] = {"damage_dealt": round(1.0 + m.get("damage_dealt", 0), 4),
                           "damage_taken": round(1.0 + m.get("damage_taken", 0), 4),
                           "ability_haste": float(m.get("ability_haste", 0)),
                           "attack_speed": float(m.get("attack_speed", 0)),
                           "healing": round(1.0 + m.get("healing", 0), 4),
                           "shielding": round(1.0 + m.get("shielding", 0), 4),
                           "tenacity": float(m.get("tenacity", 0))}
    return out, f"wiki read {src.get('read', '?')}"


def norm(name):
    return re.sub(r"[^a-z]", "", name.lower())


def record_stat(record, *names):
    """A base stat from the champion's CharacterRecord (plain number or {baseValue})."""
    for n in names:
        v = record.get(n)
        if isinstance(v, dict):
            v = v.get("baseValue")
        if v is not None:
            return round(float(v), 4)
    return 0.0


# ---------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--pool", default=DEFAULT_POOL, help="cn_enemy_pool.json for roles and CN stats")
    ap.add_argument("--cache", default=DEFAULT_CACHE)
    ap.add_argument("--only", default="", help="comma-separated champion names (for debugging)")
    ap.add_argument("--overrides", default=DEFAULT_OVERRIDES, help="hand fixes per champion and ability")
    ap.add_argument("--anims", default=DEFAULT_ANIMS, help="anims.json with which abilities dash or blink")
    ap.add_argument("--passives", default=DEFAULT_PASSIVES, help="when each champion's passive deals its damage")
    args = ap.parse_args()
    cache, meta = build_cache(args.cache)
    version = ".".join(meta["version"].split(".")[:2])
    summary = json.loads(fetch(GAME_DATA + "/champion-summary.json", cache, f"gd/{version}/champion-summary.json"))
    # Ids from 60000 up are mode copies (e.g. Jade); -1 is "None".
    # The client spells one alias differently from everywhere else (FiddleSticks).
    alias = lambda a: "Fiddlesticks" if a == "FiddleSticks" else a  # noqa: E731
    champs = {alias(c["alias"]): {"id": alias(c["alias"]), "name": c["name"], "key": str(c["id"])}
              for c in summary if 0 < c["id"] < 10000}
    log(f"game version {version}: {len(champs)} champions")
    strings = {k.lower(): v for k, v in json.loads(fetch(STRINGTABLE, cache, "stringtable.json"))["entries"].items()}
    balance, balance_patch = load_mayhem_balance(MAYHEM_MODIFIERS)
    if RIFT:  # Summoner's Rift has no Mayhem balance table: every champion gets the neutral values
        balance = {}
    log(f"Mayhem balance table ({balance_patch}): {len(balance)} champions")
    mark_shares, mark_patch = load_mark_shares(version)
    takedowns_pm, takedowns_role = load_takedown_rates()
    log(f"Mark pick shares (AramHex {mark_patch}): {len(mark_shares)} champions")

    with open(args.pool, encoding="utf-8") as f:
        pool = json.load(f)
    with open(args.overrides, encoding="utf-8") as f:
        overrides = {k: v for k, v in json.load(f).items() if not k.startswith("_")}
    with open(WIKI_ABILITIES, encoding="utf-8") as f:
        wiki_abilities = json.load(f)
    with open(KIT_FACTS, encoding="utf-8") as f:  # League wiki kit text, data/wiki/kit_facts.py
        kit_facts = json.load(f)["champions"]
    with open(os.path.join(DATA, "kit_passives.json"), encoding="utf-8") as f:
        kit_passives = {k: v for k, v in json.load(f).items() if not k.startswith("_")}
    with open(args.passives, encoding="utf-8") as f:
        passive_rules = {k: v for k, v in json.load(f).items() if not k.startswith("_")}
    cn = {int(e["champion_id"]): e for e in pool["enemies"]}
    anims = {}
    if os.path.exists(args.anims):
        with open(args.anims, encoding="utf-8") as f:
            anims = json.load(f)

    only = {norm(x) for x in args.only.split(",") if x}
    todo = [c for c in champs.values() if not only or norm(c["id"]) in only or norm(c["name"]) in only]

    def load(c):
        detail = json.loads(fetch(f"{GAME_DATA}/champions/{c['key']}.json", cache, f"gd/{version}/champions/{c['key']}.json"))
        c["tags"] = [r.capitalize() for r in detail.get("roles") or []]
        c["spells"] = detail.get("spells") or []
        return c, json.loads(fetch(CHAMP_BIN.format(c=c["id"].lower()), cache, f"bins/{c['id'].lower()}.json"))

    with ThreadPoolExecutor(8) as ex:
        loaded = list(ex.map(load, todo))

    out = []
    for c, bin_data in sorted(loaded, key=lambda x: x[0]["name"]):
        cid = int(c["key"])
        record = next((v for k, v in bin_data.items() if isinstance(v, dict) and v.get("__type") == "CharacterRecord"
                       and k.lower().endswith("/root")), {})
        st = lambda *n: record_stat(record, *n)  # noqa: E731
        s = {
            "hp": st("baseHPModifiable", "baseHP"), "hpperlevel": st("hpPerLevelModifiable", "hpPerLevel"),
            "armor": st("baseArmorModifiable", "baseArmor"), "armorperlevel": st("armorPerLevelModifiable", "armorPerLevel"),
            "spellblock": st("baseMR", "baseSpellBlock"), "spellblockperlevel": st("mrPerLevel", "spellBlockPerLevel"),
            "attackdamage": st("baseDamageModifiable", "baseDamage"),
            "attackdamageperlevel": st("damagePerLevelModifiable", "damagePerLevel"),
            "attackspeed": st("attackSpeedModifiable", "attackSpeed"),
            "attackspeedperlevel": st("attackSpeedPerLevelModifiable", "attackSpeedPerLevel"),
            "attackrange": st("attackRangeModifiable", "attackRange"),
            "movespeed": st("baseMoveSpeedModifiable", "baseMoveSpeed"),
            # Health regeneration per second; a record without the base value uses the game's default of 1.0
            # (Yuumi, Zac, Rakan...: Data Dragon gives them 5 per 5 seconds).
            "hpregen": st("baseStaticHPRegenModifiable", "baseStaticHPRegen") if any(
                n in record for n in ("baseStaticHPRegenModifiable", "baseStaticHPRegen")) else 1.0,
            "hpregenperlevel": st("hpRegenPerLevelModifiable", "hpRegenPerLevel"),
        }
        base = {
            "ad": level_stat(s["attackdamage"], s["attackdamageperlevel"]),
            "hp": level_stat(s["hp"], s["hpperlevel"]),
            "armor": level_stat(s["armor"], s["armorperlevel"]),
            "mr": level_stat(s["spellblock"], s["spellblockperlevel"]),
        }
        res = resource(record)
        if res["kind"] == "mana":
            base["mana"] = level_stat(res["pool"], res["pool_per_level"])
        spell_paths = record.get("spells") or []
        abilities, notes, spell_objs, destroy_on_hit, kill_stats = [], [], {}, {}, None
        CUR_RANKS.clear()
        CUR_RANKS.update(level18_ranks({slot: find_spell(bin_data, path) for slot, path in zip("QWER", spell_paths)}))
        if CUR_RANKS:
            notes.append("ranks at level 18 from the game's level-up tooltips: " + ", ".join(f"{k} {v}" for k, v in CUR_RANKS.items()))
        for slot, path in zip("QWER", spell_paths):
            obj = find_spell(bin_data, path)
            spell_objs[slot] = obj
            if obj is None:
                notes.append(f"{slot}: spell data not found")
                continue
            abilities.append(parse_spell(slot, obj, strings, base, s["attackrange"]))
            # The game tags the spells that reset the basic attack timer (Trait_AttackReset), on the slot's
            # spell or a recast form of it (K'Sante's Q3, Katarina's E). Overrides turn off the ones the wiki
            # lists as tagged by mistake.
            box = path.rsplit("/", 1)[0] + "/"
            if any("Trait_AttackReset" in ((v.get("mSpell") or {}).get("mSpellTags") or [])
                   for k, v in bin_data.items() if isinstance(v, dict) and (k == path or k.startswith(box))):
                abilities[-1]["attack_reset"] = True
            # Trait_AttackBuff_Duration: an ability with a duration that empowers basic attacks (Ashe Q, Kog'Maw W).
            # Pin Cushion and Lil' Extra Help are offered only on champions with one (every pick in the stats).
            if any("Trait_AttackBuff_Duration" in ((v.get("mSpell") or {}).get("mSpellTags") or [])
                   for k, v in bin_data.items() if isinstance(v, dict) and (k == path or k.startswith(box))):
                abilities[-1]["attack_buff_duration"] = True
            # Trait_CreateTerrain: the ability raises terrain (Trundle E, Jarvan IV R, Anivia W...): Terrain'd goes on it.
            if any("Trait_CreateTerrain" in ((v.get("mSpell") or {}).get("mSpellTags") or [])
                   for k, v in bin_data.items() if isinstance(v, dict) and (k == path or k.startswith(box))):
                abilities[-1]["creates_terrain"] = True
            # DestroyOnHit: the ability's missile (its own spell or a sibling in its folder, LuxLightBindingAbility/
            # LuxLightBindingMis, as build_vfx.py reads it) ends on the first unit it hits. Read with the text below.
            destroy_on_hit[slot] = any(
                any(isinstance(b, dict) and b.get("__type") == "DestroyOnHit"
                    for b in (((v.get("mSpell") or {}).get("mMissileSpec") or {}).get("behaviors") or []))
                for k, v in bin_data.items() if isinstance(v, dict) and (k == path or k.startswith(box)))
            # Kill stacks the game data names (used by the stacks_from_cs model key, README.md "Minion waves"):
            # stacks an ability gains per minion and per large minion it kills (Nasus Q BasicStacks/BigStacks), and
            # Health gained per kill, large kill and champion takedown (Sion W HPPerKill/HPPerLargeKill/HPPerChampKill).
            # Read through Evaluator, so Mayhem's own mode overrides (Kiwi) apply.
            vals = {}
            for k, v in bin_data.items():
                if isinstance(v, dict) and (k == path or k.startswith(box)) and v.get("mSpell"):
                    ev = Evaluator(v["mSpell"], rank_for(slot), base, set())
                    for name in ("BasicStacks", "BigStacks", "HPPerKill", "HPPerLargeKill", "HPPerChampKill"):
                        lin = ev.calc(name)[0] if name not in vals else None
                        if lin is not None:
                            vals[name] = round(lin.const(), 3)
            if "BasicStacks" in vals and "BigStacks" in vals:
                abilities[-1]["kill_stacks"] = {"unit": vals["BasicStacks"], "large": vals["BigStacks"]}
            if "HPPerKill" in vals and "HPPerLargeKill" in vals:
                kill_stats = {"stat": "hp", "unit": vals["HPPerKill"], "large": vals["HPPerLargeKill"],
                              "champion": vals.get("HPPerChampKill", vals["HPPerLargeKill"])}
        if any(a["cooldown"] <= 0 for a in abilities):
            # A few abilities keep their cooldown outside the spell record; the client's champion data has it.
            for a, sp in zip(abilities, c["spells"]):
                cds = sp.get("cooldownCoefficients") or []
                if a["cooldown"] <= 0 and any(cds):
                    a["cooldown"] = float(cds[min(a["rank"], len(cds)) - 1])
                    a["notes"].append("cooldown from the champion's ability list")

        for a in abilities:
            if a["cooldown"] < 1.0 and not (a["hits"] and all(h["per_second"] for h in a["hits"])):
                # Passives, resource-gated and charge abilities keep no usable cooldown.
                a["cooldown"] = DEFAULT_R_COOLDOWN if a["slot"] == "R" else DEFAULT_COOLDOWN
                a["notes"].append(f"cooldown unknown; assumed {a['cooldown']:g}s")
        # An ability whose text refreshes another of the champion's abilities' cooldown: Qiyana's W refreshes her
        # Q; Bel'Veth's W, when it hits a champion, one direction of her Q (her Q is one ability here, so all of
        # it). "resets": the slots it brings back; "resets_on_hit": only when the cast hits.
        spell_slot = {}
        for sp in c["spells"]:
            for n in (sp.get("name") or "").split(" / "):
                spell_slot[n.strip().lower()] = (sp.get("spellKey") or "").upper()
        by_key = {(sp.get("spellKey") or "").upper(): sp for sp in c["spells"]}
        for a in abilities:
            text = (by_key.get(a["slot"]) or {}).get("dynamicDescription") or ""
            for m in RESET_RE.finditer(text):
                slots = {spell_slot.get(x.strip().lower()) for x in m.group(1).split(" / ")} - {None, a["slot"]}
                if slots:
                    a["resets"] = "".join(sorted(slots))
                    sentence = text[:m.start()].rsplit(".", 1)[-1]
                    if re.search(r"(?i)\bif\b[^.]*\bhit", sentence):
                        a["resets_on_hit"] = True
                    a["notes"].append("refreshes " + a["resets"] + "'s cooldown (ability text)")
        for a in abilities:
            wiki_cast_fix(a, (wiki_abilities.get(c["id"]) or wiki_abilities.get(c["name"]) or {}).get(a["slot"]))
        kit = (kit_facts.get(c["id"]) or kit_facts.get(c["name"]) or {}).get("abilities", [])
        for a in abilities:
            wiki_lifesteal(a, kit, (by_key.get(a["slot"]) or {}).get("name") or "")
        for slot, fix in overrides.get(c["id"], {}).items():
            if slot == "death":
                continue
            for a in abilities:
                if a["slot"] == slot:
                    apply_fix(a, fix, spell_objs.get(slot), base)
                    if "variants" in fix:  # versions of the slot the kit swaps in mid-fight (Hwei, Aphelios)
                        a["variants"] = [make_variant(a, v, bin_data, spell_objs.get(slot), strings, base, s["attackrange"])
                                         for v in fix["variants"]]
                    a["notes"].append("hand override: " + fix.get("why", ""))
        abilities = [a for a in abilities if not a.get("skip")]
        for a in abilities:
            add_rank_values(a, spell_objs.get(a["slot"]), base)
        for a in abilities:
            move = (anims.get(c["id"], {}).get(a["slot"]) or {}).get("move")
            if move and "move" not in a["geometry"]:
                a["geometry"]["move"] = move  # "dash" or "blink": the caster travels with the ability
        for a in abilities:
            # A dash with no missile of its own (Zeri E) carries the caster, not a skillshot a minion can stop.
            text = re.sub(r"<[^>]+>", " ", (by_key.get(a["slot"]) or {}).get("dynamicDescription") or "")
            dho = destroy_on_hit.get(a["slot"], False)
            dash_only = "move" in a["geometry"] and not a["geometry"]["speed"] and not dho
            if a["geometry"]["shape"] == "line" and not dash_only and missile_stops(text, dho):
                a["geometry"]["missile_stops"] = True

        innate_ls = max([w["lifesteal"]["effectiveness"] / 100 for w in kit if w.get("slot") == "P" and w.get("lifesteal")] or [0.0])
        passives = parse_passives(bin_data, record, passive_rules.get(c["id"]), strings, base, s["attackrange"], notes, spell_objs,
                                  round(innate_ls, 3))

        bal = balance.get(norm(c["name"])) or balance.get(norm(c["id"]))
        if not bal:
            notes.append("no Mayhem damage dealt/taken modifiers listed")

        damaging = sum(1 for a in abilities if a["hits"])
        flagged = sum(1 for a in abilities for n in a["notes"] if "ignored" in n or "unsupported" in n)
        quality = "good" if damaging >= 2 and flagged == 0 else "partial" if damaging >= 1 else "none"
        p = cn.get(cid)
        entry = {
            "id": c["id"],
            "name": c["name"],
            "champion_id": cid,
            "tags": c.get("tags", []),
            "role": (p or {}).get("role") or (c.get("tags") or ["Fighter"])[0].lower(),
            "ranged": s["attackrange"] >= 300,
            "stats": {
                "hp": s["hp"], "hp_per_level": s["hpperlevel"],
                "hp_regen": s["hpregen"], "hp_regen_per_level": s["hpregenperlevel"],
                "armor": s["armor"], "armor_per_level": s["armorperlevel"],
                "mr": s["spellblock"], "mr_per_level": s["spellblockperlevel"],
                "ad": s["attackdamage"], "ad_per_level": s["attackdamageperlevel"],
                "attack_speed": s["attackspeed"], "attack_speed_per_level": s["attackspeedperlevel"] / 100.0,
                "attack_speed_ratio": round(float((record.get("attackSpeedRatioModifiable") or {}).get("baseValue")
                                                  or s["attackspeed"]), 4),
                "attack_range": s["attackrange"],
                "attack_windup": attack_windup(record),
                "attack_windup_mod": round(float((record.get("basicAttack") or {}).get(
                    "mAttackDelayCastOffsetPercentAttackSpeedRatio", 1.0)), 4),
                "move_speed": s["movespeed"],
                # The in-game hitbox: most champions 65, some 55, 70 or 80.
                "gameplay_radius": float(record.get("overrideGameplayCollisionRadius") or 65.0),
            },
            "mayhem": {
                "damage_dealt": (bal or {}).get("damage_dealt", 1.0),
                "damage_taken": (bal or {}).get("damage_taken", 1.0),
                "ability_haste": (bal or {}).get("ability_haste", 0.0),
                "attack_speed": (bal or {}).get("attack_speed", 0.0),
                "healing": (bal or {}).get("healing", 1.0),
                "shielding": (bal or {}).get("shielding", 1.0),
                "tenacity": (bal or {}).get("tenacity", 0.0),
            },
            # Share of its games with Mark (AramHex summoner pairs), for the simulator's Mark throws.
            "summoners": {"mark": mark_shares.get(c["key"], 0.0)},
            # Takedowns per minute in real games (its role's when it has under 20 players), for takedown effects.
            "takedowns_pm": takedowns_pm.get(c["id"]) or takedowns_role.get((p or {}).get("role") or (c.get("tags") or ["Fighter"])[0].lower())
            or round(sum(takedowns_role.values()) / max(1, len(takedowns_role)), 3),
            "resource": resource(record),
            "cn": {k: p[k] for k in ("weight", "damage_share", "damage_taken_share", "win_rate", "cc", "phys_share")} if p else None,
            "abilities": abilities,
            **({"passives": passives} if passives else {}),
            "parse_quality": quality,
            "notes": notes,
        }
        kit = kit_passives.get(c["id"])
        if kit:  # stat and stacking passives (data/kit_passives.json)
            entry["kit"] = {k: dict(v) for k, v in kit.items() if k in ("stats", "effects")}
        # Stats an ability's passive grants all fight ("Passive: Kog'Maw gains 25% Attack Speed"), unless the kit
        # passives already carry that stat (a hand entry wins: it can grow with level or another stat).
        for a in abilities:
            for stat, v in (a.pop("passive_stats", None) or {}).items():
                kit = entry.setdefault("kit", {})
                held = set(kit.get("stats", {})) | set(kit.get("effects", {}))
                if any(stat == h or h.startswith(stat + "_") for h in held):
                    continue
                part = "effects" if stat in ("ms", "ms_pct") or stat.endswith("_total_pct") else "stats"
                kit.setdefault(part, {})[stat] = v
                a.setdefault("notes", []).append(f"passive {stat} {v} from the tooltip (kit {part})")
        if kill_stats:  # its stat that grows by kills (Sion's Health), for stacks_from_cs
            entry["kill_stats"] = kill_stats
        death = overrides.get(c["id"], {}).get("death")
        if death:  # cheating death once a fight (champion_overrides.json)
            entry["death"] = {k: v for k, v in death.items() if k != "why"}
        out.append(entry)

    if YUNARA_ID not in cn and pool.get("yunara"):
        for e in out:
            if e["champion_id"] == YUNARA_ID:
                y = pool["yunara"]
                e["cn"] = {"weight": y.get("pick_rate"), "damage_share": y.get("damage_share"),
                           "damage_taken_share": y.get("damage_taken_share"), "win_rate": y.get("win_rate"),
                           "cc": 1, "phys_share": 1.0}

    doc = {
        "meta": {
            "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "game_version": version,
            "cdragon": "pbe" if PBE else "latest",
            **({"mode": "rift"} if RIFT else {}),
            "mayhem_balance_patch": None if RIFT else balance_patch,
            "mark_share_patch": mark_patch,
            "level": LEVEL,
            "ranks": RANKS,
            "notes": [
                "Ability damage is parsed from Riot's game data (CommunityDragon) and tooltips: every number tagged as "
                "magic, physical or true damage, evaluated at level 18 with max ranks. scaling keys: const, ap, bonus_ad, "
                "bonus_hp, bonus_armor, bonus_mr, bonus_mana, as (bonus attack speed), crit, lethality.",
                "target is flat or a fraction of the target's max/current/missing health. alt marks numbers that look like "
                "alternatives (empowered, maximum, recast) rather than extra hits.",
                "mayhem holds the server-side ARAM Mayhem modifiers (damage dealt/taken, healing, shielding, tenacity, "
                "ability haste, attack speed) from the official League wiki; ability values and cooldowns use Riot's own Mayhem (Kiwi) overrides from each bin (regular ARAM's don't apply to Mayhem).",
                "cn holds 101.qq.com China-server Mayhem stats: damage_share is the average share of the team's damage.",
            ],
        },
        "champions": out,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")
    q = {k: sum(1 for e in out if e["parse_quality"] == k) for k in ("good", "partial", "none")}
    log(f"wrote {len(out)} champions to {os.path.relpath(args.out)} (parse quality {q})")


if __name__ == "__main__":
    main()
