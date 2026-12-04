#!/usr/bin/env python3
"""Sweep every item and Mayhem augment the Simulator models against the game files and the League wiki.

For each object it compares what the Simulator uses (data/items.json, data/augments.json, and where each value comes
from: tools/build_items.py BIN_EFFECTS, tools/build_augments.py MAPPING, tools/augment_effects.py SPEC) with:

  game files  the item bin (stats, DataValues with the Mayhem (Kiwi) overrides (regular ARAM's don't apply), calculations, unique
              groups) and kiwi.bin (each augment spell's DataValues and calculations), plus the client's own text
              (data/text_watch.json: item descriptions with numbers, augment tooltips with @Placeholders@)
  wiki        Module:ItemData/data (stats, unique limits, passive text) and Module:MayhemAugmentData/data
              (data/wiki/mayhem_augments.json)

Checks (severity in brackets; "high" and "medium" make an object not clean):
  stat_vs_bin          [high]   an item stat the Simulator uses differs from the item bin
  mode_value_unread    [high]   the bin changes a value for Mayhem that the Simulator never reads, and the
                                Simulator models that part of the item (a hand value or an effect of that family)
  hand_unsourced       [high]   a hand-written amount (not a rule code) found in no game-file value, client text or
                                wiki text, and no note explains it as an assumption
  tooltip_value_unread [medium] an augment tooltip shows a game-file value (@Name@) that no Simulator value reads,
                                although the augment has an effect in the Simulator (a part may be missing)
  passive_unmodeled    [medium] the wiki gives a modeled item a passive or active with numbers, and the item has no
                                Simulator effect at all (stats only)
  group_mismatch       [medium] the bin's one-per-inventory groups and the Simulator's groups disagree on a pair
  documented_gap       [low]    one of the above, but the object's note says the part is assumed or left out
  hand_wiki_only       [low]    a hand value matches the wiki (Summoner's Rift text) but no game-file value
  hand_mappable        [low]    a hand value equals a game-file value: it could be read from the bin instead
  stat_vs_wiki         [info]   the bin's stat differs from the wiki's (usually a mode change or a stale wiki)
  wiki_number_unmatched[info]   a number in the wiki text no Simulator or game-file value explains

Objects are ranked by how often they are bought or picked (AramHex, all champions, the data patch). The coverage
number is the share of picks (and of objects) whose model came out clean.

    python3 tools/object_sweep.py [--out report.md] [--json sweep.json] [--min-severity medium]

Python 3 standard library. Downloads are cached in ~/.cache/deeparam-sim (shared with the builders).
"""
import argparse
import collections
import json
import os
import re
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import augment_effects as AE  # noqa: E402
import build_augments as BA  # noqa: E402
import build_items as BI  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
DATA = os.path.join(REPO, "simulator", "data")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim")
WIKI_ITEMS = "https://wiki.leagueoflegends.com/en-us/Module:ItemData/data?action=raw"
SEVERITY = {"stat_vs_bin": "high", "mode_value_unread": "high", "hand_unsourced": "high",
            "tooltip_value_unread": "medium", "passive_unmodeled": "medium", "group_mismatch": "medium",
            "hand_wiki_only": "low", "documented_gap": "low", "hand_mappable": "low", "stat_vs_wiki": "info", "wiki_number_unmatched": "info"}
RANK = {"high": 0, "medium": 1, "low": 2, "info": 3}
MODE_LAYERS = BI.MODE_LAYERS
# Rule codes and switches, not amounts: trigger codes, damage types, yes/no flags, counts of targets or attacks.
CODE_KEYS = re.compile(r"(^|_)(on|type|ult|reset|magic|energized|grievous|per_target|ranged_only|melee_only|"
                       r"spell_bind|no_ult|onhit|bounce_onhit|again|crits?|true)$")
# A note that says a value is an assumption (the sweep reports it as assumed, not unsourced).
ASSUMED = r"assum|estimat|stand[s]? in|average|isn't counted|approx|about|roughly|typical|real league|dragon soul"
# A note that says a part is left out on purpose.
LEFT_OUT = ASSUMED + r"|n[o']t (modeled|counted)|aren't|isn't|not seen|ignored|left out|counted at|counted\b"
# Game-file values for parts the Simulator leaves out by design (gold, size, what is lost on death, display-only
# tooltip copies): reported as info, not as a missing part.
BY_DESIGN = re.compile(r"gold|size|lost|death|tooltip|^tt|display|vfx|sfx|icon", re.I)
# wiki stat name -> items.json stat key, and the unit the wiki writes it in (x0.01 for percents)
WIKI_STATS = {"ad": ("ad", 1), "ap": ("ap", 1), "as": ("as", 0.01), "crit": ("crit", 0.01), "hp": ("hp", 1),
              "armor": ("armor", 1), "mr": ("mr", 1), "ah": ("ah", 1), "lethality": ("lethality", 1),
              "armpen": ("armor_pen", 0.01), "mpen": ("magic_pen", 1), "mpenp": ("magic_pen_pct", 0.01),
              "lifesteal": ("lifesteal", 0.01), "omnivamp": ("omnivamp", 0.01), "mana": ("mana", 1)}


def log(*a):
    print(*a, file=sys.stderr)


def fetch_text(url, path, max_age=6 * 3600):
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < max_age:
        with open(path, encoding="utf-8") as f:
            return f.read()
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-sim"})
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read().decode("utf-8")
            break
        except OSError:
            if i == 3:
                if os.path.exists(path):  # stale cache beats nothing
                    with open(path, encoding="utf-8") as f:
                        return f.read()
                raise
            time.sleep(2 ** i)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    return body


# --- a small reader for the wiki's Lua data tables --------------------------------------------------------------

class Lua:
    """Parses a Lua table constructor (the wiki's Module:*/data pages): strings, numbers, booleans, nested tables."""

    def __init__(self, text):
        self.s, self.i = text, 0

    def ws(self):
        s = self.s
        while self.i < len(s):
            if s[self.i].isspace():
                self.i += 1
            elif s.startswith("--[[", self.i):
                self.i = s.index("]]", self.i) + 2
            elif s.startswith("--", self.i):
                j = s.find("\n", self.i)
                self.i = len(s) if j < 0 else j + 1
            else:
                break

    def value(self):
        self.ws()
        c = self.s[self.i]
        if c == "{":
            return self.table()
        if c in "\"'":
            return self.string()
        if self.s.startswith("[[", self.i) or self.s.startswith("[=[", self.i):
            close = "]]" if self.s.startswith("[[", self.i) else "]=]"
            j = self.s.index(close, self.i)
            v = self.s[self.i + (2 if close == "]]" else 3):j]
            self.i = j + len(close)
            return v
        m = re.compile(r"-?(0x[0-9a-fA-F]+|\d+\.?\d*(e-?\d+)?|\.\d+)").match(self.s, self.i)
        if m:
            self.i = m.end()
            t = m.group(0)
            return int(t, 16) if "x" in t else (float(t) if re.search(r"[.e]", t) else int(t))
        m = re.compile(r"[A-Za-z_]\w*").match(self.s, self.i)
        self.i = m.end()
        return {"true": True, "false": False, "nil": None}.get(m.group(0), m.group(0))

    def string(self):
        q = self.s[self.i]
        self.i += 1
        out = []
        while self.s[self.i] != q:
            if self.s[self.i] == "\\":
                self.i += 1
                out.append({"n": "\n", "t": "\t"}.get(self.s[self.i], self.s[self.i]))
            else:
                out.append(self.s[self.i])
            self.i += 1
        self.i += 1
        return "".join(out)

    def table(self):
        self.i += 1
        arr, obj = [], {}
        while True:
            self.ws()
            if self.s[self.i] == "}":
                self.i += 1
                break
            if self.s[self.i] == "[" and not self.s.startswith("[[", self.i):
                self.i += 1
                k = self.value()
                self.ws()
                self.i += 1  # ]
                self.ws()
                self.i += 1  # =
                obj[k] = self.value()
            else:
                m = re.compile(r"([A-Za-z_]\w*)\s*=(?!=)").match(self.s, self.i)
                if m:
                    self.i = m.end()
                    obj[m.group(1)] = self.value()
                else:
                    arr.append(self.value())
            self.ws()
            if self.s[self.i] in ",;":
                self.i += 1
        return obj if obj or not arr else arr


def wiki_items():
    text = fetch_text(WIKI_ITEMS, os.path.join(CACHE, "wiki", "itemdata.lua"), 24 * 3600)
    start = text.index("{", text.index("return"))
    data = Lua(text[start:]).value()
    return {v["id"]: {"name": k, **v} for k, v in data.items() if isinstance(v, dict) and "id" in v}


# --- numbers ----------------------------------------------------------------------------------------------------

NUM = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?")


WORDS = {"once": 1, "twice": 2, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "half": 0.5,
         "double": 2, "doubled": 2, "triple": 3, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "ten": 10}


def numbers(text):
    """Every number written in a text (wiki templates and markup included, which only adds candidates), plus the
    counting words ("every third attack", "twice")."""
    out = {float(v) for w, v in WORDS.items() if re.search(rf"\b{w}\b", text or "", re.I)}
    for t in NUM.findall(text or ""):
        try:
            out.add(float(t))
        except ValueError:
            pass
    return out


def close(a, b):
    return abs(a - b) <= max(1e-6, 0.005 * max(abs(a), abs(b)))


def found(v, pool):
    """Is v (or v as a percent, or a percent of v) one of the pool's numbers?"""
    for x in pool:
        if close(v, x) or close(v * 100, x) or close(v, x * 100):
            return True
    return False


def calc_numbers(calcs):
    """Constants inside tooltip calculations: numbers, coefficients, by-level start/end values, breakpoints."""
    out = set()

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool) and k.startswith("m") and k not in (
                        "mStat", "mStatFormula", "mLevel", "mPrecision", "mDisplayAsPercent"):
                    out.add(float(v))
                else:
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(calcs)
    return out


def calc_dv_names(c):
    """DataValue names a calculation reads."""
    names = set()

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("mDataValue", "mDataValueName") and isinstance(v, str):
                    names.add(v)
                else:
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(c)
    return names


def is_code(key, value):
    if value in (99, 999, 9999):  # "no cap"
        return True
    base = key.split("~")[0].split("__")[0]
    return bool(CODE_KEYS.search(base)) or (value in (0, 1) and not re.search(
        r"(amp|pct|ratio|_ad|_ap|_hp|flat|max|shred|heal|shield|as|crit|ms)$", base))


# --- AramHex picks ----------------------------------------------------------------------------------------------

def picks(patch):
    """{("item"|"augment", id): games} summed over champions, from AramHex's held-at-game-end counts."""
    d = os.path.join(REPO, "data", "aramhex", "patches", patch)
    if not os.path.isdir(d):
        d = os.path.join(REPO, "data", "aramhex", "patches", sorted(os.listdir(os.path.dirname(d)))[-2])
    out = collections.Counter()
    for name, kind in (("items.json", "item"), ("boots.json", "item"), ("augments.json", "augment")):
        path = os.path.join(d, name)
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        for champ in doc.values():
            table = champ.get("items", champ) if isinstance(champ, dict) else {}
            for oid, gw in table.items():
                if isinstance(gw, list) and oid.isdigit():
                    out[(kind, int(oid))] += gw[0]
    return out


# --- items ------------------------------------------------------------------------------------------------------

def getter_names(getter):
    """DataValue / calculation names a build_items.py getter reads (from its closure)."""
    names = set()
    for c in getter.__closure__ or []:
        x = c.cell_contents
        if isinstance(x, str):
            names.add(x)
        elif callable(x) and getattr(x, "__closure__", None):
            names |= getter_names(x)
    return names


def item_findings(key, item, hand, b, wiki, client_text, partner_groups):
    out = []
    vals = BI.data_values(b)
    calcs = b.get("mItemCalculations", {})
    base_vals = {d["mName"]: d.get("mValue", 0.0) for d in b.get("mDataValues", [])}
    mode_vals = {}
    for mode in MODE_LAYERS:
        for d in b.get("DataValuesModeOverride", {}).get(mode, {}).get("DataValues", []):
            mode_vals[d["mName"]] = d.get("mValue", 0.0)
    mapping = BI.BIN_EFFECTS.get(key, {})
    read = set()
    for g in mapping.values():
        read |= getter_names(g)
    read_dv = set(read)
    for n in list(read):
        if n in calcs:
            read_dv |= calc_dv_names(calcs[n])

    # stats
    bstats = BI.bin_stats(b)
    for k, v in item["stats"].items():
        if k in bstats and not close(v, bstats[k]):
            why = "hand stats/stats_add in item_effects.json" if (k in hand.get("stats", {}) or k in hand.get("stats_add", {})) else ""
            documented = why and re.search(LEFT_OUT, (hand.get("note") or ""), re.I)
            out.append(("documented_gap" if documented else "stat_vs_bin",
                        f"{k} = {v}, item bin {bstats[k]}" + (f" ({why}: {hand.get('note')})" if why else "")))
    for k, v in bstats.items():
        if k not in item["stats"]:
            out.append(("stat_vs_bin", f"item bin has {k} {v}; the Simulator has none"))
    if wiki:
        for wk, (sk, unit) in WIKI_STATS.items():
            wv = (wiki.get("stats") or {}).get(wk)
            if isinstance(wv, (int, float)) and not close(wv * unit, bstats.get(sk, 0)):
                out.append(("stat_vs_wiki", f"{sk}: item bin {bstats.get(sk, 0)}, wiki {wv}"))

    # effect values
    dv_pool = set(vals.values()) | set(base_vals.values())
    small = list(dv_pool)[:30]
    derived = {a * x for a in small for x in small} | {a / x for a in small for x in small if x}
    calc_pool = calc_numbers(calcs)
    wiki_text = json.dumps((wiki or {}).get("effects", {}))
    wiki_pool = numbers(wiki_text)
    text_pool = numbers(client_text)
    note = (hand.get("note") or "") + " " + (item.get("note") or "")
    for k, v in item["effects"].items():
        if k in mapping or k in BI.BIN_STAT_EFFECTS or not isinstance(v, (int, float)) or is_code(k, v):
            continue
        if found(v, dv_pool | calc_pool):
            names = [n for n, x in vals.items() if close(v, x) or close(v * 100, x) or close(v, x * 100)]
            out.append(("hand_mappable", f"{k} = {v} equals the bin's {', '.join(names) or 'calculation constant'}"))
        elif found(v, text_pool):
            continue  # the client's own item text (numbers the bin keeps only in its tooltip strings)
        elif found(v, derived):
            continue  # a product or ratio of two bin values (ranged share, per-second x duration)
        elif found(v, wiki_pool):
            out.append(("hand_wiki_only", f"{k} = {v} matches the wiki's text, not a game-file value"))
        elif re.search(ASSUMED, note, re.I):
            continue
        else:
            out.append(("hand_unsourced", f"{k} = {v}: no game-file value, client text or wiki number"))

    # Mayhem (Kiwi) overrides the Simulator doesn't read
    families = {re.sub(r"_(l1|l18|b1|b18)$", "", k.split("~")[0]).split("_")[0] for k in item["effects"]}
    for n, v in mode_vals.items():
        if n in read_dv:
            continue
        before = base_vals.get(n)
        if before is not None and close(before, v):
            continue
        fam = n.lower()
        hit = any(f and f in fam for f in families) or ("cooldown" in fam and any(
            k.endswith("_cd") for k in item["effects"]))
        sev = "mode_value_unread" if hit else "wiki_number_unmatched"
        out.append((sev, f"{n}: {before} -> {round(v, 4)} in Mayhem, not read by the Simulator"
                         + ("" if hit else " (that part isn't modeled)")))

    # passives with numbers but no effect at all
    if wiki and not item["effects"] and wiki.get("effects"):
        parts = []
        for slot, e in (wiki.get("effects") or {}).items():
            if isinstance(e, dict) and numbers(e.get("description", "")):
                parts.append(f"{slot} {e.get('name', '?')}")
        if parts:
            out.append(("passive_unmodeled", "wiki: " + "; ".join(parts) + " (the Simulator has stats only)"))

    # one-per-inventory groups: the Simulator's (items.json groups) against the bin's
    mine = set(item.get("groups", []))
    for other, shared in partner_groups.items():
        theirs = set(other[1] or [])
        if shared and not mine & theirs:
            out.append(("group_mismatch", f"bin: one of {key} and {other[0]} per inventory ({shared}); "
                                          "the Simulator lets them be held together"))
        elif mine & theirs and not shared:
            out.append(("group_mismatch", f"Simulator groups {key} with {other[0]}; the bin doesn't"))
    return out


def unique_groups(bin_doc, bins, items):
    """Pairs of Simulator items the bin allows only one of: {item key: {(other key, other sim group): bin group}}.
    A group limits the inventory when its ItemGroup object (keyed by the group's path) has mMaxGroupOwnable 1."""
    owned = collections.defaultdict(set)
    for key, it in items.items():
        for g in (bins.get(it["id"]) or {}).get("mItemGroups", []):
            if (bin_doc.get(g) or {}).get("mMaxGroupOwnable") == 1:
                owned[g.rsplit("/", 1)[-1]].add(key)
    limited = {n: ks for n, ks in owned.items() if len(ks) > 1}
    groups = {}
    for key, it in items.items():
        groups[key] = {}
        for other, ot in items.items():
            if other == key:
                continue
            shared = [n for n, ks in limited.items() if key in ks and other in ks]
            if shared or set(it.get("groups", [])) & set(ot.get("groups", [])):
                groups[key][(other, tuple(ot.get("groups", [])))] = ",".join(shared)
    return groups, limited


# --- augments ---------------------------------------------------------------------------------------------------

def spec_reads(spec_group):
    """(hand keys, DataValue names, calculation names) of an augment_effects.SPEC stats/effects dict."""
    hand, dvs, calcs = set(), set(), set()
    for k, v in (spec_group or {}).items():
        if isinstance(v, AE.dv):
            dvs.add(v.name)
            if v.times:
                dvs.add(v.times)
        elif isinstance(v, (AE.calc, AE.lvl)):
            calcs.add(v.name)
            if getattr(v, "per", None):
                dvs.add(v.per)
        elif isinstance(v, AE.rmult):
            calcs.add(v.name)
            if v.times:
                dvs.add(v.times)
        else:
            hand.add(k)
    return hand, dvs, calcs


def mapping_reads(mapping):
    dvs, calcs = set(), set()
    for src in mapping.values():
        for n in getter_names(src):
            (calcs if n[:1].isupper() and ("Calc" in n or "PerSecond" in n or "Damage" in n) else dvs).add(n)
            dvs.add(n)
            calcs.add(n)
    return dvs, calcs


PLACEHOLDER = re.compile(r"@([A-Za-z_][\w.]*?)(?:\*[\d.]+)?@")


def augment_findings(key, aug, entry, kiwi, tooltip, wiki_text, item_vals=()):
    out = []
    spell = BA.Spell(kiwi, entry["RootSpell"]) if entry else None
    if spell is None:
        return [("hand_unsourced", "augment is not in kiwi.bin on this patch")]
    vals = spell.values
    calcs = spell.sp.get("mSpellCalculations") or {}
    if key in BA.MAPPING:
        dvs, cns = mapping_reads(BA.MAPPING[key])
        hand_keys = {f"{g}.{k}" for g in ("stats", "effects") for k in (aug.get(g) or {})} - set(BA.MAPPING[key])
        hand_keys = {h.split(".", 1)[1] for h in hand_keys}
    else:
        spec = AE.SPEC.get(aug["id"], {})
        h1, d1, c1 = spec_reads(spec.get("stats"))
        h2, d2, c2 = spec_reads(spec.get("effects"))
        hand_keys, dvs, cns = h1 | h2, d1 | d2, c1 | c2
    read = set(dvs)
    for c in cns:
        cc = spell.calc(c)
        if cc:
            read |= calc_dv_names(cc)
    note = aug.get("note") or ""
    modeled = bool(aug.get("stats") or aug.get("effects"))

    dv_pool = set(vals.values())
    small = list(dv_pool)[:30]
    derived = {a * x for a in small for x in small} | {a / x for a in small for x in small if x}
    calc_pool = calc_numbers(calcs) | numbers(PLACEHOLDER.sub(" ", tooltip or "")) | set(item_vals)
    wiki_pool = numbers(wiki_text)
    sim_vals = []
    for g in ("stats", "effects"):
        for k, v in (aug.get(g) or {}).items():
            if not isinstance(v, (int, float)):
                continue
            sim_vals.append(v)
            base = k[:-1] if k.endswith("_") else k
            if k not in hand_keys and base not in hand_keys:
                continue
            if is_code(k, v):
                continue
            if found(v, dv_pool | calc_pool):
                names = [n for n, x in vals.items() if close(v, x) or close(v * 100, x) or close(v, x * 100)]
                out.append(("hand_mappable", f"{k} = {v} equals the spell's {', '.join(names) or 'calculation constant'}"))
            elif found(v, derived):
                continue
            elif found(v, wiki_pool):
                out.append(("hand_wiki_only", f"{k} = {v} matches the wiki's text, not a game-file value"))
            elif re.search(ASSUMED, note, re.I):
                continue
            else:
                out.append(("hand_unsourced", f"{k} = {v}: no game-file value, client text or wiki number"))

    # tooltip placeholders whose value the Simulator never reads
    if modeled and tooltip:
        shown = set()
        for name in PLACEHOLDER.findall(tooltip):
            name = name.split(".")[0]
            if name in vals:
                shown.add(name)
            else:
                c = spell.calc(name)
                if c:
                    if name in cns:
                        continue
                    shown |= calc_dv_names(c) or {name}
        for n in sorted(shown - read):
            v = vals.get(n)
            if v is None or v == 0 or (v == 1 and re.search(r"stack", n, re.I)):
                continue  # one stack per hit is the Simulator's own default
            if found(v, sim_vals) or found(v, derived & set(sim_vals)):
                continue
            out.append(("wiki_number_unmatched" if BY_DESIGN.search(n) else
                        "documented_gap" if re.search(LEFT_OUT, note, re.I) else "tooltip_value_unread",
                        f"tooltip shows {n} = {BA.tidy(v)}; no Simulator value reads it"))

    # wiki numbers no Simulator or spell value explains
    pool = set(sim_vals) | dv_pool | calc_pool
    for x in sorted(wiki_pool):
        if x in (0, 1) or found(x, pool) or found(x, derived):
            continue
        out.append(("wiki_number_unmatched", f"wiki says {x:g}"))
    return out


# --- report -----------------------------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", help="Markdown report")
    ap.add_argument("--json", help="machine-readable findings")
    ap.add_argument("--min-severity", default="low", choices=list(RANK))
    ap.add_argument("--top", type=int, default=60, help="objects listed in the report")
    args = ap.parse_args()

    meta = BI.fetch(BI.CONTENT_METADATA, CACHE, None)  # fresh each run; files are cached per full build
    build = meta["version"].split("+")[0]
    patch = ".".join(meta["version"].split(".")[:2])
    bin_doc = BI.fetch(BI.ITEM_BIN, CACHE, f"items/{build}/items.cdtb.bin.json")
    bins = {v["itemID"]: v for v in bin_doc.values()
            if isinstance(v, dict) and v.get("__type") == "ItemData" and "itemID" in v}
    kiwi = BA.fetch(BA.KIWI_BIN, os.path.join(CACHE, "builds", build), "kiwi.bin.json", False)
    by_id = {a["AugmentPlatformId"]: a for a in kiwi.values()
             if isinstance(a, dict) and a.get("__type") == "AugmentData" and a.get("AugmentPlatformId")}
    with open(os.path.join(DATA, "items.json"), encoding="utf-8") as f:
        items = json.load(f)["items"]
    with open(os.path.join(DATA, "item_effects.json"), encoding="utf-8") as f:
        hand_doc = json.load(f)
    hand = {v["key"]: v for g in hand_doc.values() if isinstance(g, dict) for v in g.values()
            if isinstance(v, dict) and "key" in v}
    with open(os.path.join(DATA, "augments.json"), encoding="utf-8") as f:
        augs = json.load(f)["augments"]
    with open(os.path.join(DATA, "text_watch.json"), encoding="utf-8") as f:
        text = json.load(f)
    with open(os.path.join(REPO, "data", "wiki", "mayhem_augments.json"), encoding="utf-8") as f:
        wiki_augs = {re.sub(r"[^a-z0-9]", "", k.lower()): v for k, v in json.load(f).items()}
    try:
        wiki = wiki_items()
    except Exception as e:  # the sweep still runs on the game files alone
        log(f"wiki item data unavailable: {e}")
        wiki = {}
    with open(os.path.join(DATA, "data_patch.txt"), encoding="utf-8") as f:
        data_patch = f.read().strip()
    pk = picks(data_patch)

    pairs, limited = unique_groups(bin_doc, bins, items)
    rows = []
    for key, it in items.items():
        b = bins.get(it["id"])
        if b is None:
            continue
        w = wiki.get(it["id"]) or wiki.get(it["id"] % 100000) or wiki.get(it["id"] % 10000)
        f = item_findings(key, it, hand.get(key, {}), b, w, text["items"].get(key, ""), pairs.get(key, {}))
        n = pk[("item", it["id"])] + (pk[("item", it["id"] % 100000)] if it["id"] > 100000 else 0)
        rows.append({"kind": "item", "key": key, "id": it["id"], "name": it["name"], "picks": n,
                     "modeled": bool(it["effects"]) or bool(it["stats"]), "findings": f})
    for key, a in augs.items():
        req = items.get(a.get("requires_item") or "", {})
        item_vals = [v for v in list(req.get("effects", {}).values()) + list(req.get("stats", {}).values())
                     if isinstance(v, (int, float))]
        f = augment_findings(key, a, by_id.get(a["id"]), kiwi, text["augments"].get(key, ""),
                             wiki_augs.get(re.sub(r"[^a-z0-9]", "", a["name"].lower()), ""), item_vals)
        rows.append({"kind": "augment", "key": key, "id": a["id"], "name": a["name"], "picks": pk[("augment", a["id"])],
                     "modeled": bool(a.get("stats") or a.get("effects")), "findings": f})

    floor = RANK[args.min_severity]
    for r in rows:
        r["findings"] = [{"check": c, "severity": SEVERITY[c], "detail": d} for c, d in r["findings"]]
        r["clean"] = not any(RANK[x["severity"]] <= 1 for x in r["findings"])
    summary = {}
    for kind in ("item", "augment"):
        rs = [r for r in rows if r["kind"] == kind and r["modeled"]]
        tot = sum(r["picks"] for r in rs) or 1
        summary[kind] = {"modeled": len(rs), "clean": sum(r["clean"] for r in rs),
                         "picks_clean_pct": round(100 * sum(r["picks"] for r in rs if r["clean"]) / tot, 1),
                         "by_check": dict(collections.Counter(x["check"] for r in rs for x in r["findings"]))}
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump({"patch": patch, "data_patch": data_patch, "summary": summary, "objects": rows,
                       "unique_groups": {k: sorted(v) for k, v in limited.items()}}, f, indent=1)
            f.write("\n")
    lines = [f"# Item and augment sweep (game files {patch}, picks {data_patch})", ""]
    for kind, s in summary.items():
        lines.append(f"- {kind}s modeled: {s['modeled']}, clean {s['clean']} "
                     f"({s['picks_clean_pct']}% of picks); findings by check: {s['by_check']}")
    lines += ["", "| # | Object | Picks | Severity | Check | Detail |", "|---|---|---|---|---|---|"]
    ranked = sorted((r for r in rows if r["modeled"]), key=lambda r: -r["picks"])
    shown = 0
    for r in ranked:
        fs = sorted((x for x in r["findings"] if RANK[x["severity"]] <= floor), key=lambda x: RANK[x["severity"]])
        if not fs:
            continue
        shown += 1
        if shown > args.top:
            break
        for x in fs:
            lines.append(f"| {shown} | {r['kind']} {r['name']} | {r['picks']:,} | {x['severity']} | {x['check']} | "
                         f"{x['detail']} |")
    report = "\n".join(lines) + "\n"
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(report)
    print(report if not args.out else "\n".join(lines[:4]))


if __name__ == "__main__":
    main()
