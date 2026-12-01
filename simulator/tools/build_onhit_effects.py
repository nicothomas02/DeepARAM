#!/usr/bin/env python3
"""Build data/onhit_effects.json: which champion abilities apply on-hit effects, and which champion effects are
on-hit effects (they apply again whenever on-hit effects are applied again), from the League wiki.

Nico 2026-11-30: account for every champion x augment x item interaction. The simulator already passed item and
augment on-hit damage to every extra on-hit application (Guinsoo's Phantom Hit, Double Tap, Dual Wield, Typhoon,
Runaan's bolts, Dusk and Dawn, abilities that apply on-hit, Ethereal Weapon), but not the champion's own on-hit
effects (Vayne's Silver Bolts, Kog'Maw's Bio-Arcane Barrage...), and only four abilities applied on-hit effects.
Both lists come from the wiki, so nothing here is hand-picked per champion:

  - applies: abilities (Q/W/E/R) whose wiki text says they apply on-hit effects (Template:Data <Champion>/<form>
    description fields), with the effectiveness the text gives ("with on-hit damage reduced to 25% effectiveness").
    A text whose effectiveness is a variable the page doesn't define is left out and listed in `unknown`.
  - again: the champion effects the League wiki's Guinsoo's Rageblade page records as applying an additional time
    from Phantom Hit (stack generation, bonus damage, healing, cooldown reduction, fury): the wiki's record of which
    champion effects are on-hit effects. `not_again`: the ones it records as not interacting.

Slots: Q, W, E, R, or I for the innate passive. Champions are the simulator's ids (data/champions.json).

    python3 simulator/tools/build_onhit_effects.py
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
OUT = os.path.join(HERE, "..", "data", "onhit_effects.json")
TAGS = os.path.join(ROOT, "data", "wiki", "ability_tags.json")
CHAMPS = os.path.join(HERE, "..", "data", "champions.json")
API = "https://wiki.leagueoflegends.com/en-us/api.php"
WIKI_NAME = {"Nunu & Willump": "Nunu"}


def get(params):
    url = API + "?" + urllib.parse.urlencode({**params, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-data/1.0"})
    for attempt in range(4):
        try:
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception:
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("wiki request failed")


def pages(titles):
    out = {}
    for i in range(0, len(titles), 50):
        res = get({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                   "titles": "|".join(titles[i:i + 50])})
        for p in res.get("query", {}).get("pages", {}).values():
            if p.get("revisions"):
                out[p["title"]] = p["revisions"][0]["slots"]["main"]["*"]
        time.sleep(0.5)
    return out


def descriptions(text):
    """The description fields only (notes hold edge cases such as 'does not apply on-hit effects to minions')."""
    parts = []
    for m in re.finditer(r"^\|(description\d*)\s*=", text, re.M):
        nxt = re.search(r"^\|[a-z ]+\d*\s*=", text[m.end():], re.M)
        parts.append(text[m.end(): m.end() + (nxt.start() if nxt else len(text))])
    return " ".join(parts)


ARITH = r"[\d.+\-*/() ]+"


def resolve(text):
    """The page's own variables ({{#vardefine:ohmod|75}} ... {{#var:ohmod}}) and the arithmetic built on them
    ({{ap|75*0.25}}, {{#expr:0.25*100}}, {{fd|25}}) as plain numbers (Master Yi Q's on-hit effectiveness)."""
    for k, v in re.findall(r"\{\{#vardefine:(\w+)\|([^{}|]*)\}\}", text):
        text = text.replace("{{#var:%s}}" % k, v.strip())
    num = lambda x: ("%.4f" % x).rstrip("0").rstrip(".")  # noqa: E731
    pat = re.compile(r"\{\{(?:#expr:|ap\||fd\|)(" + ARITH + r")\}\}")
    while True:
        new = pat.sub(lambda m: num(eval(m.group(1), {"__builtins__": {}})) if re.fullmatch(ARITH, m.group(1)) else m.group(0),
                      text)
        if new == text:
            return text
        text = new


def clean(s):
    s = re.sub(r"\{\{ft\|([^|}]*)\|[^}]*\}\}", r"\1 ", s)  # {{ft|short|long}}: the short text
    s = re.sub(r"\{\{(?:tip|sti|as|nie|sbc|tt)\|([^|}]*)(?:\|[^}]*)?\}\}", r"\1", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"'''?", "", s)
    return re.sub(r"\s+", " ", s)


# "applies on-hit", or "applying on-attack effects to the primary target and on-hit effects to both" (Miss Fortune Q)
APPLY = re.compile(r"\bappl(?:y|ies|ying)\s+(?:both\s+)?on-hit|\bappl(?:y|ies|ying)\b[^.]*\band on-hit effects\b", re.I)
NEGATE = re.compile(r"\b(?:cannot|can't|not|nor|without|only once)\b", re.I)
EFF = re.compile(r"on-hit(?: and on-attack)? damage (?:is )?reduced to ([^%]*)% effectiveness", re.I)


EMPOWER = re.compile(r"empower(?:s|ing)? (?:\w+ ){0,2}next (?:basic )?attack", re.I)
ATTACKS_EMPOWERED = re.compile(r"\bbasic attacks (?:are )?(?:also )?(?:empowered|augmented)\b|\baugmenting (?:his|her|their|its) basic attacks\b", re.I)
SECOND = re.compile(r"\bsecond strike\b|\bstrike again\b|\beach (?:strike|hit)\b", re.I)


def applies(text):
    """(effectiveness or None when the page leaves it to a variable, sentence) when an active's text says it applies
    on-hit effects; None when it doesn't. An ability that empowers the next basic attack (Kayle E, Locke E) applies
    them through that attack, which the simulator already counts, unless it strikes more than once (Shyvana Q's second strike, Renekton W and
    Pantheon W: each strike applies them)."""
    desc = clean(descriptions(resolve(text)))
    empowered = bool(EMPOWER.search(desc))
    for sent in re.split(r"(?<=[.!])\s", desc):
        if empowered and not SECOND.search(sent):
            continue
        # "cannot ... nor apply on-hit", "apply on-hit effects only once" (Ashe Q: the attacks' own once)
        if not APPLY.search(sent) or NEGATE.search(sent):
            continue
        # "her basic attacks are also empowered to spread ... each spread attack applies on-hit effects" (Yunara Q): the
        # ability changes her basic attacks for a while;
        # the extra applications come per attack, not per cast, so they are not this list's (see `per_attack`)
        if ATTACKS_EMPOWERED.search(desc):
            return "attack", sent.strip()
        m = EFF.search(sent)
        if not m and REDUCED.search(sent):
            # "with on-hit and on-attack damage reduced in effectiveness" + a leveling row "On-Hit/On-Attack Damage
            # Effectiveness | 25 to 35%" (Katarina R): the highest rank's value, as the simulator's ranks are maxed
            row = LEVEL_EFF.search(resolve(text))
            if row:
                return max(float(v) for v in re.findall(r"\d+(?:\.\d+)?", row.group(1))) / 100, sent.strip()
            return None, sent.strip()
        if not m:
            return 1.0, sent.strip()
        num = re.sub(r"\{\{[^}]*\}\}", "", m.group(1)).strip()
        return (float(num) / 100 if re.fullmatch(r"\d+(\.\d+)?", num) else None), sent.strip()
    return None


REDUCED = re.compile(r"on-hit(?: and on-attack)? damage reduced in effectiveness", re.I)
LEVEL_EFF = re.compile(r"On-Hit(?:/On-Attack)? Damage Effectiveness\|([^%]*)%", re.I)
# A channel that strikes on a rhythm ("channels for up to 2.5 seconds, rapidly throwing a dagger every 0.166 seconds"):
# each strike applies them again (Katarina R: 15 daggers on each target)
CHANNEL = re.compile(r"for up to (\d+(?:\.\d+)?) seconds,[^.]*?\bevery (\d+(?:\.\d+)?) seconds", re.I)
# "to up to 3 of the closest nearby enemy champions" with each strike applying them: every target hit gets them
EACH_TARGET = re.compile(r"\bto up to \d+ of the (?:closest|nearest)\b", re.I)
REPEAT = re.compile(r"after the first on the same target", re.I)
TIMES = re.compile(r"\bup to (\d+) times\b", re.I)


def repeats(text):
    """(count, effectiveness) when later strikes of the cast on the same target apply on-hit effects again: a channel's
    rhythm (Katarina R: 15 daggers, so 14 more at the first's effectiveness), or at a lower
    effectiveness ("Marks after the first on the same target ... apply on-hit effects, with on-hit damage reduced to
    18.75% effectiveness", "up to 3 times": Master Yi Q against a lone target); None otherwise."""
    desc = clean(descriptions(resolve(text)))
    ch = CHANNEL.search(desc)
    first = applies(text)
    if ch and first and isinstance(first[0], float):
        strikes = round(float(ch.group(1)) / float(ch.group(2)))
        if strikes > 1:
            return strikes - 1, first[0]
    times = TIMES.search(desc)
    for sent in re.split(r"(?<=[.!])\s", desc):
        m = EFF.search(sent)
        if REPEAT.search(sent) and APPLY.search(sent) and m and times and re.fullmatch(r"\d+(\.\d+)?", m.group(1).strip()):
            return int(times.group(1)), float(m.group(1)) / 100
    return None


def skips(text):
    """What the cast's own on-hit applications don't set off ("does not trigger its cooldown reduction nor grant a
    stack of Double Strike when applying on-hit effects"): ability names ({{ai|...}}), and "its" = the ability itself."""
    names, own = [], False
    for sent in re.split(r"(?<=[.!])\s", descriptions(resolve(text))):
        if re.search(r"\bdoes not\b", sent) and re.search(r"applying \{\{tip\|on-hit\}\}|applying on-hit", sent):
            names += re.findall(r"\{\{ai\|([^|}]+)", sent)
            own |= bool(re.search(r"\bits cooldown reduction\b", sent))
    return names, own


def phantom_lists():
    """The Guinsoo's Rageblade page's Phantom Hit interaction lists: {(champion, ability name)} that apply again,
    and those that don't."""
    text = get({"action": "parse", "page": "Guinsoo's Rageblade", "prop": "wikitext"})["parse"]["wikitext"]["*"]
    start = text.find("|-|On-Hit Effects=")
    stop = text.find("|-|On-Action Effects=", start)
    block = text[start:stop]
    split = block.find("The following do not interact")
    again_part, not_part = block[:split], block[split:]
    # "On being hit" lists effects of the target, not of the attacker
    again_part = again_part[:again_part.find(";On being hit")] if ";On being hit" in again_part else again_part
    cai = re.compile(r"\{\{cai\|([^|}]+)\|([^|}]+)")
    return set((c, a) for a, c in cai.findall(again_part)), set((c, a) for a, c in cai.findall(not_part))


def main():
    tags = json.load(open(TAGS, encoding="utf-8"))
    sim = {c["name"]: c["id"] for c in json.load(open(CHAMPS, encoding="utf-8"))["champions"]}
    sim.update({k: v for k, v in [("Nunu & Willump", sim.get("Nunu & Willump", "Nunu"))]})

    # ability name / form -> slot, per champion
    slot_of = {}
    for champ, kit in tags.items():
        for slot, ab in kit.items():
            for name in [ab.get("name", "")] + ab.get("forms", []):
                slot_of[(champ, name)] = slot

    titles = []
    for champ, kit in tags.items():
        for slot, ab in kit.items():
            if slot == "I" or ("on-hit" not in ab.get("tips", []) and "on-hit" not in ab.get("note_tips", [])):
                continue
            titles += [(champ, slot, f"Template:Data {WIKI_NAME.get(champ, champ)}/{f}") for f in ab.get("forms", [])]
    text = pages([t for _, _, t in titles])

    out_applies, unknown, per_attack, out_repeats, out_skips, out_each = {}, {}, {}, {}, {}, {}
    for champ, slot, title in titles:
        res = applies(text.get(title, ""))
        if res is None or champ not in sim:
            continue
        eff, sent = res
        if eff == "attack":
            per_attack.setdefault(sim[champ], {})[slot] = sent[:200]
            continue
        if eff is None:
            unknown.setdefault(sim[champ], {})[slot] = sent[:200]
            continue
        cur = out_applies.setdefault(sim[champ], {})
        cur[slot] = max(cur.get(slot, 0.0), eff)  # forms of one slot (Elise human / spider): the one that applies
        rep = repeats(text.get(title, ""))
        if rep:
            out_repeats.setdefault(sim[champ], {})[slot] = list(rep)
        if EACH_TARGET.search(clean(descriptions(resolve(text.get(title, ""))))):
            out_each.setdefault(sim[champ], []).append(slot)
        names, own = skips(text.get(title, ""))
        sk = sorted({slot_of[(champ, n)] for n in names if (champ, n) in slot_of} | ({slot} if own else set()))
        if sk:
            out_skips.setdefault(sim[champ], {})[slot] = sk

    again, not_again = phantom_lists()

    def by_slot(pairs):
        res, missed = {}, []
        for champ, name in sorted(pairs):
            slot = slot_of.get((champ, name))
            if slot is None or champ not in sim:
                missed.append(f"{champ}: {name}")
                continue
            res.setdefault(sim[champ], [])
            if slot not in res[sim[champ]]:
                res[sim[champ]].append(slot)
        return res, missed

    again_slots, missed = by_slot(again)
    not_slots, missed2 = by_slot(not_again)
    # a part of an effect that doesn't interact (Mordekaiser's aura stacks, Akshan during Heroic Swing) keeps the slot
    # out: only effects that apply again in full count
    out = {
        "_note": "Built by tools/build_onhit_effects.py from the League wiki. applies: abilities whose text says they "
                 "apply on-hit effects, with the on-hit effectiveness the text gives (page variables resolved). "
                 "repeats: [count, effectiveness] of later strikes of the cast on the same target that apply them again "
                 "(Master Yi Q; a channel's strikes: Katarina R). each_target: abilities whose strikes go to several "
                 "targets, each one getting them (not only the first). skips: what the cast's own applications don't set off. again: champion effects the "
                 "wiki's Guinsoo's Rageblade page records as applying an additional time from Phantom Hit (its record "
                 "of which champion effects are on-hit effects); not_again: the ones it records as not interacting. "
                 "unknown: texts whose effectiveness is a variable the page doesn't define (left out). per_attack: abilities "
                 "that make each attack apply on-hit again for a while (left out, not modeled). Slots Q/W/E/R, "
                 "I = innate passive.",
        "fetched": time.strftime("%Y-%m-%d"),
        "applies": dict(sorted(out_applies.items())),
        "repeats": dict(sorted(out_repeats.items())),
        "skips": dict(sorted(out_skips.items())),
        "each_target": dict(sorted(out_each.items())),
        "again": {c: [s for s in v if s not in not_slots.get(c, [])] for c, v in sorted(again_slots.items())
                  if [s for s in v if s not in not_slots.get(c, [])]},
        "not_again": dict(sorted(not_slots.items())),
        "unknown": dict(sorted(unknown.items())),
        "per_attack": dict(sorted(per_attack.items())),
        "unmatched": sorted(missed + missed2),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"applies {sum(len(v) for v in out_applies.values())} abilities, again {sum(len(v) for v in again_slots.values())}, "
          f"not_again {sum(len(v) for v in not_slots.values())}, unknown {len(unknown)}, unmatched {len(missed + missed2)}")


if __name__ == "__main__":
    main()
