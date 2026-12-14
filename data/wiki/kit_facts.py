#!/usr/bin/env python3
"""Niche kit facts from the League wiki, one record per champion ability, for the rules and tests that depend on them.

Nico (2026-11-28): "make sure we understand even the most niche details from the wiki, usually specific interactions
and math". The wiki's ability data (Template:Data <Champion>/<Ability>) holds them in its descriptions and notes.
Only the abilities on the champion's own wiki page count (older versions of a kit keep their data pages too:
Akali's Twin Disciplines, Zed's Reaper of Shadows).

Per ability:
  crit       "scales": the damage grows with critical strike chance ({{critical damage|...|critScaling=true}},
             Caitlyn's R, Akshan's R, Ashe's attacks); "can": the text says it can or always critically strikes, or is
             affected by critical strike modifiers (Yasuo's Q, Aphelios' Q). A "can" ability already crits, and the
             wiki's augment notes say Jeweled Gauntlet, Jeweled Bracelet and Vulnerability then do nothing for it
             (Module:MayhemAugmentData/data notes). A "scales" one doesn't crit (more damage or more shots by crit
             chance), so the Jeweled augments still make it crit (Nico 2026-12-12: Jeweled Bracelet is very strong on
             Lucian's R with Jeweled Gauntlet, Vulnerability and Big Shot).
  onhit      the ability applies on-hit effects, with the effectiveness the text gives (Akshan's E at 25%).
  lifesteal  the ability's damage applies life steal (the text says it applies, benefits from or will apply life steal),
             at the effectiveness the sentence gives (Smolder's Q at 50%), else 100%. Sentences that also say some part
             doesn't (Vi's W: "the bonus damage cannot") are left out. The simulator heals from these (build_champion_pool).
  items      wiki notes that name a shop item: how the item behaves with this ability (Runaan's bolts don't carry
             Vayne's Silver Bolts or Sivir's Ricochet; Navori doesn't shorten Zeri's Q).
  bugs       notes marked as bugs.
  ultimate   notes on what counts as ultimate damage or an ultimate cast (Yunara's R doesn't trigger Hexplate).
Per champion:
  conversions  innate stat conversions (Pyke's bonus health -> AD, Jhin's crit and attack speed -> AD).
  rank_ups     skill points buy stats instead of ability ranks (Aphelios: Q = attack damage, W = attack speed,
               E = lethality), read from the innate text.

Writes data/wiki/kit_facts.json, web/src/data/rank-ups.json (the champion page's skill order labels) and
web/src/data/kit-interactions-wiki.json (Jeweled Gauntlet / Bracelet rows for abilities that already crit, Mystic
Punch rows for abilities that apply on-hit, Soul Siphon rows for abilities that crit, Spin To Win rows for the
wiki's eligible list).  python3 data/wiki/kit_facts.py  (standard library, about 200 wiki requests)
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://wiki.leagueoflegends.com/en-us/api.php"
OUT = Path(__file__).with_name("kit_facts.json")
ROOT = Path(__file__).resolve().parents[2]
CD = ROOT / "web/public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1"
WIKI_NAME = {"Nunu & Willump": "Nunu"}
SLOTS = {"I": "P", "P": "P", "INNATE": "P", "Q": "Q", "W": "W", "E": "E", "R": "R"}


def get(params):
    url = API + "?" + urllib.parse.urlencode({**params, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-data/1.0"})
    for attempt in range(5):
        try:
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception:
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"wiki request failed: {str(params)[:120]}")


def plain(s):
    """Wiki markup -> readable text, keeping the numbers ({{pp|a to b}} -> a to b, {{ap|x}} -> x)."""
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref.*?</ref>|<ref[^>]*/>", "", s, flags=re.S)
    s = re.sub(r"\{\{bug(\|[^{}]*)?\}\}", " [bug]", s)
    for _ in range(4):
        for _ in range(12):
            s2 = re.sub(r"\{\{critical damage\|([^{}|]+)[^{}]*\}\}", r"(\1% by critical strike chance)", s)
            s2 = re.sub(r"\{\{pp\|(?:[a-z0-9]+ *= *[^{}|]*\|)*([^{}|=]+)[^{}]*\}\}", r"\1", s2)
            s2 = re.sub(r"\{\{(?:ap|fd|g|rd|tt|ft|dv)\|([^{}|]+)[^{}]*\}\}", r"\1", s2)
            s2 = re.sub(r"\{\{(?:tip|sti|bi|nie)\|[^{}|]+\|([^{}|=]+)(?:\|[^{}]*)?\}\}", r"\1", s2)
            s2 = re.sub(r"\{\{(?:cai|ai|cis|ci|ii|iis|ri|si|as|sbc|tip|sti|bi|nie|ui|csl)\|([^{}|]+)[^{}]*\}\}", r"\1", s2)
            if s2 == s:
                break
            s = s2
        s2 = re.sub(r"\{\{[^{}]*\}\}", "", s)
        if s2 == s:
            break
        s = s2
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s)
    s = s.replace("'''", "").replace("''", "")
    return re.sub(r"\s+", " ", s).strip()


def fields(text):
    out = {}
    for m in re.finditer(r"^\|([a-zA-Z_ ]+\d*)\s*=", text, re.M):
        nxt = re.search(r"^\|[a-zA-Z_ ]+\d*\s*=|^\}\}\s*$", text[m.end():], re.M)
        out[m.group(1).strip()] = text[m.end(): m.end() + (nxt.start() if nxt else len(text))].strip()
    return out


def notes_of(raw):
    """Note bullets (top level and sub-bullets), raw wikitext each."""
    return [n.strip() for n in re.split(r"\n\s*\*+", "\n" + raw) if n.strip()]


CAN_CRIT = re.compile(r"(can|always|will) (also )?critical(ly)? strike|critically strikes? (for|independently|against)"
                      r"|affected by critical strike modifiers|can crit\b|count as being critically struck", re.I)
NO_CRIT = re.compile(r"(cannot|can ?not|does not|do not|unable to) (\w+ )?critical(ly)? strike", re.I)
ONHIT = re.compile(r"appl(y|ies|ying) (all )?on-hit|triggers? on-hit|on-hit effects? (at|to|with)", re.I)
EFFECT = re.compile(r"on-hit(?: and on-attack)?(?: damage| effects)? (?:reduced|at|is reduced) (?:to )?(\d+(?:\.\d+)?)% effectiveness"
                    r"|(\d+(?:\.\d+)?)% effectiveness", re.I)
CONVERT = re.compile(r"cannot increase except|instead (he|she|it|they) gains?|converted (in)?to|convert(s|ing)? .{0,40}(into|to) "
                     r"|per 1% (bonus )?(critical strike chance|attack speed)|per \d+ bonus (health|armor|magic resistance|attack speed)"
                     r"|cannot (gain|improve)|attack speed (does not|cannot) increase", re.I)
LIFESTEAL = re.compile(r"(appl(?:y|ies|ying)|benefits? from|will apply)[^.]{0,40}life ?steal", re.I)
# A "no" before the life steal in the same clause, or a part said to do neither (Vi's W: "the bonus damage cannot do
# either"); a "no" after it is about something else (Ezreal's Q: "... life steal, omnivamp ... but not spell vamp").
NO_LIFESTEAL = re.compile(r"\b(not|without|nor|cannot|n't)\b[^.,;]{0,40}life ?steal|cannot do either", re.I)
LS_EFFECT = re.compile(r"life ?steal at (\d+(?:\.\d+)?)% effectiveness", re.I)
LEVEL_EFFECT = re.compile(r"effectiveness: (\d+(?:\.\d+)?)(?: to (\d+(?:\.\d+)?))?%", re.I)


def st_rows(text):
    """The {{st|label|value}} rows of a leveling table as "label: value" lines (plain() drops them)."""
    out = []
    for _ in range(12):  # innermost templates first, so a row's value is plain text when its {{st}} is read
        s2 = re.sub(r"\{\{st\|([^{}|]+)\|([^{}|]+)(?:\|[^{}]*)?\}\}", lambda m: (out.append(m.group(1) + ": " + m.group(2)), "")[1],
                    text)
        s3 = re.sub(r"\{\{(?!st\|)[^{}]*\}\}", lambda m: plain(m.group(0)) or " ", s2)
        if s3 == text:
            break
        text = s3
    return "\n".join(re.sub(r"\s+", " ", o).strip() for o in out)


ULT = re.compile(r"ultimate (damage|cast)|considered (an )?ultimate", re.I)


def item_names():
    dd = sorted((ROOT / "web/public/assets/dd").glob("*/data/en_US/item.json"))[-1]
    items = json.loads(dd.read_text(encoding="utf-8"))["data"]
    names = {v["name"] for v in items.values() if v.get("gold", {}).get("total", 0) >= 700 or "Sheen" in v["name"]}
    names |= {"Runaan's Hurricane", "Guinsoo's Rageblade", "Kraken Slayer", "Hubris", "Rite of Ruin",
              "Sword of Blossoming Dawn", "Diadem of Songs", "Navori Flickerblade", "Spellblade"}
    return sorted(names, key=len, reverse=True)


def ability(champ, page, text, items):
    f = fields(text)
    desc = " ".join(v for k, v in f.items() if re.match(r"(description|leveling)\d*$", k))
    blurb = " ".join(v for k, v in f.items() if re.match(r"blurb\d*$", k))
    notes = notes_of(f.get("notes", ""))
    pd, pn = plain(desc), [plain(n) for n in notes]
    crit = None
    if "{{critical damage" in desc and "critScaling" in desc:
        crit = "scales"
    elif CAN_CRIT.search(pd + " " + plain(blurb)) and not NO_CRIT.search(pd):
        crit = "can"
    rec = {"slot": SLOTS.get(f.get("skill", "").upper(), f.get("skill", "")), "name": page,
           "damagetype": plain(f.get("damagetype", "")), "spelleffects": plain(f.get("spelleffects", "")),
           "crit": crit, "crit_notes": [n for n in pn if CAN_CRIT.search(n) or NO_CRIT.search(n)][:4]}
    on = bool(ONHIT.search(pd)) or plain(f.get("onhiteffects", "")).lower() in ("true", "yes")
    eff = sorted({float(a or b) for a, b in EFFECT.findall(pd)})
    # The leveling table's own row ("On-Hit/On-Attack Damage Effectiveness | 25 to 35%", Death Lotus): plain() drops
    # {{st|...}} rows, so read them here; the last rank's number is the one that counts at level 18.
    for lo, hi in LEVEL_EFFECT.findall(st_rows(f.get("leveling", ""))):
        eff = sorted(set(eff) | {float(hi or lo)})
    if on:
        rec["onhit"] = {"effectiveness": eff or [100.0]}
    said = [x for x in re.split(r"(?<=[.!?])\s+", " ".join([pd, plain(blurb)] + pn))
            if LIFESTEAL.search(x) and not NO_LIFESTEAL.search(x)]
    if said:
        rec["lifesteal"] = {"effectiveness": min(e for x in said for e in [float(v) for v in LS_EFFECT.findall(x)] or [100.0]),
                            "text": said[:3]}
    seen = set()
    it = []
    for n in pn:
        for name in items:
            if name in n and name not in seen and not any(name in s for s in seen):
                seen.add(name)
                it.append({"item": name, "note": n[:400]})
    if it:
        rec["items"] = it
    bugs = [n[:300] for n in pn if "[bug]" in n]
    if bugs:
        rec["bugs"] = bugs
    ult = [n[:300] for n in pn + [pd] if ULT.search(n)]
    if ult:
        rec["ultimate"] = ult[:3]
    return rec, pd


def fetch(w):
    """The current ability data pages of one champion: the Template:Data pages its wiki page transcludes."""
    tl, cont = [], {}
    while True:
        r = get({"action": "query", "prop": "templates", "titles": w, "tlnamespace": 10, "tllimit": 500,
                 "redirects": 1, **cont})
        for p in r["query"]["pages"].values():
            tl += [t["title"] for t in p.get("templates", [])]
        if "continue" not in r:
            break
        cont = r["continue"]
    titles = sorted({t for t in tl if t.startswith(f"Template:Data {w}/") and t.rsplit("/", 1)[1] not in "IQWER"})
    pages = {}
    for i in range(0, len(titles), 50):
        r = get({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                 "titles": "|".join(titles[i:i + 50])})
        for p in r.get("query", {}).get("pages", {}).values():
            if p.get("revisions"):
                pages[p["title"].split("/", 1)[1]] = p["revisions"][0]["slots"]["main"]["*"]
    return pages


# A crit sentence that covers only part of an ability: Jhin's fourth R shot, Miss Fortune's Q bounce, Talon's Q in
# melee range, Bel'Veth's Q on the first target, Yasuo's Q's AD-ratio part, Zeri's R chains, Kennen's W passive attack,
# Aphelios' R follow-up attacks (not the blast), Pantheon's empowered W.
PARTIAL = re.compile(r"fourth|bounce|against the (first|primary)|first (enemy|target) hit can|primary target is"
                     r"|triggering attack|within melee range|AD ratio|flat bonus|lesser damage|chains?\b|explosion"
                     r"|next basic attack|These attacks|Empowered|Passive:|first strike|Critical Strike Damage|instead"
                     r"|This damage can", re.I)
# The ability deals damage in more than one part, so the crit sentence may cover only one (Viego's R: missing-health
# damage to the champion struck, then crit-scaling damage to all targets hit; Vi's E: the primary target only).
SECOND_PART = re.compile(r"primary target|Passive:.*Active:", re.I)
DAMAGE_CLAUSE = re.compile(r"\bdeal(?:s|ing)? (?:them |it |him |her )?(?:bonus |modified |additional |the same )?"
                           r"(?:physical|magic|true|mixed) damage|\bdealt (?:\S+ ){0,4}(?:physical|magic|true) damage", re.I)
# Wiki augment notes (Module:MayhemAugmentData/data): "Jeweled Gauntlet has no effect on abilities that can already
# critically strike"; "Jeweled Bracelet has no effect if the damage of the ultimate ability can already critically strike".
JEWELED_GAUNTLET, JEWELED_BRACELET = 1048, 3123
CRIT_TEXT = "Already crits, so this augment adds only its crit chance here."
# Mystic Punch: "Basic attacks on-hit reduce the remaining cooldowns of your abilities". An ability that applies
# on-hit effects triggers it too (Nico 2026-11-28; the wiki is silent), so each hit of such an ability cuts cooldowns.
MYSTIC_PUNCH = 1058
ONHIT_TEXT = "Applies on-hit effects, so each hit also cuts your cooldowns."


def crit_evidence(text):
    """The sentence that says an ability crits, as plain text."""
    f = fields(text)
    raw = " ".join(f.get(k, "") for k in f if re.match(r"(description|blurb|leveling)\d*$", k))
    m = re.search(r"[^.]{0,200}\{\{critical damage[^.]{0,80}", raw)
    if m:
        return plain(m.group(0))
    pt = plain(raw)
    m = CAN_CRIT.search(pt)
    return pt[max(0, pt.rfind(".", 0, m.start()) + 1): m.end() + 60].strip() if m else ""


def jeweled_notes(out, pages_by_champ):
    """Kit-interaction rows for Jeweled Gauntlet and Bracelet on abilities that already crit in full (not only a
    part: Jhin's fourth R shot, Miss Fortune's Q bounce, Talon's Q in melee range)."""
    rows = []
    for alias, rec in out.items():
        full = {}
        for a in rec["abilities"]:
            if a["slot"] not in "QWER" or not a["slot"]:
                continue
            text = pages_by_champ[rec["name"]][a["name"]]
            desc = plain(" ".join(v for k, v in fields(text).items() if re.match(r"description\d*$", k)))
            whole = (a["crit"] == "can" and not PARTIAL.search(crit_evidence(text)) and not SECOND_PART.search(desc)
                     and len(DAMAGE_CLAUSE.findall(desc)) <= 1)
            full.setdefault(a["slot"], []).append(whole and a["damagetype"] != "")
        keys = [k for k in "QWER" if full.get(k) and all(full[k])]
        if keys:
            rows.append({"champion": alias, "augment": JEWELED_GAUNTLET, "keys": keys, "text": CRIT_TEXT,
                         "confirmed": True, "source": "wiki"})
        if "R" in keys:
            rows.append({"champion": alias, "augment": JEWELED_BRACELET, "keys": ["R"], "text": CRIT_TEXT,
                         "confirmed": True, "source": "wiki"})
    return rows


def mystic_notes(out):
    """Kit-interaction rows for Mystic Punch on the basic abilities and ultimate that apply on-hit effects (the
    innate is left out: it mostly empowers basic attacks, which trigger Mystic Punch anyway)."""
    rows = []
    for alias, rec in out.items():
        keys = sorted({a["slot"] for a in rec["abilities"] if "onhit" in a and a["slot"] in ("Q", "W", "E", "R")},
                      key="QWER".index)
        if keys:
            rows.append({"champion": alias, "augment": MYSTIC_PUNCH, "keys": keys, "text": ONHIT_TEXT,
                         "confirmed": True, "source": "wiki"})
    return rows


SPIN_TO_WIN, SOUL_SIPHON = 1214, 1077
SPIN_TEXT = "A spinning ability per the wiki, so it deals more damage and comes back sooner."
SIPHON_TEXT = "Can crit, and those crits heal too, so a crit build heals off this ability."


def augment_notes():
    """The ["notes"] of each augment in the wiki's Module:MayhemAugmentData/data (data/wiki/mayhem_augments.json keeps
    only the descriptions)."""
    res = get({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
               "titles": "Module:MayhemAugmentData/data"})
    text = next(iter(res["query"]["pages"].values()))["revisions"][0]["slots"]["main"]["*"]
    notes = {}
    for m in re.finditer(r'\n\t\["([^"]+)"\] = \{(.*?)\n\t\}', text, re.S):
        n = re.search(r'\["notes"\]\s*=\s*\[=\[(.*?)\]=\]', m.group(2), re.S)
        if n:
            notes[m.group(1)] = n.group(1)
    return notes


def listed_abilities(note, out):
    """{alias: [slots]} for the abilities a note lists ({{cai|Ability|Champion}} / {{ai|Ability|Champion}})."""
    by_name = {rec["name"]: alias for alias, rec in out.items()}
    got = {}
    for ab, champ in re.findall(r"\{\{c?ai\|([^|}]+)\|([^|}]+)\}\}", note):
        alias = by_name.get(champ.strip())
        slots = [a["slot"] for a in out.get(alias, {}).get("abilities", []) if a["name"].lower() == ab.strip().lower()]
        if alias and slots:
            got.setdefault(alias, set()).update(slots)
    return {a: sorted(v, key="PQWER".index) for a, v in got.items()}


def spin_lists(notes, out):
    """Spin To Win's wiki list of eligible abilities, and the ones still pending a test."""
    note = notes.get("Spin To Win", "")
    eligible, _, pending = note.partition("Pending for test")
    return {"eligible": listed_abilities(eligible, out), "pending": listed_abilities(pending, out)}


def spin_notes(spin):
    return [{"champion": alias, "augment": SPIN_TO_WIN, "keys": keys, "text": SPIN_TEXT, "confirmed": True,
             "source": "wiki"} for alias, keys in sorted(spin["eligible"].items())]


def siphon_notes(out):
    """Soul Siphon heals off any crit damage, abilities included (wiki note: Talon's Noxian Diplomacy, Ashe's Volley).
    Only abilities that crit: damage that only grows with crit chance (Caitlyn's R, Kindred's E) never crits."""
    rows = []
    for alias, rec in out.items():
        keys = sorted({a["slot"] for a in rec["abilities"] if a["crit"] == "can" and a["slot"] in ("Q", "W", "E", "R")},
                      key="QWER".index)
        if keys:
            rows.append({"champion": alias, "augment": SOUL_SIPHON, "keys": keys, "text": SIPHON_TEXT,
                         "confirmed": True, "source": "wiki"})
    return rows


def main():
    rows = json.loads((CD / "champion-summary.json").read_text(encoding="utf-8"))
    champs = sorted({r["name"] for r in rows if r.get("id", -1) > 0 and (CD / f"champions/{r['id']}.json").exists()})
    alias = {r["name"]: r["alias"] for r in sorted(rows, key=lambda r: -r["id"])}  # base id last wins (Jade_ skins share names)
    items = item_names()
    out, pages_by_champ = {}, {}
    cache_file = os.environ.get("KIT_FACTS_CACHE")  # optional: reuse fetched pages while editing the parser
    cache = json.loads(Path(cache_file).read_text()) if cache_file and Path(cache_file).exists() else {}
    for c in champs:
        w = WIKI_NAME.get(c, c)
        if w in cache:
            pages = cache[w]
        else:
            pages = fetch(w)
            cache[w] = pages
            time.sleep(0.2)
        pages_by_champ[c] = pages
        abilities, innate, notes_all = [], "", []
        for page, text in sorted(pages.items()):
            if not re.search(r"^\|skill\s*=", text, re.M):
                continue
            rec, pd = ability(c, page, text, items)
            if rec["slot"] == "P":
                innate += " " + pd
                notes_all += [plain(n) for n in notes_of(fields(text).get("notes", ""))]
            abilities.append(rec)
        conv = sorted({s.strip() for s in re.split(r"(?<=\.) ", innate) if CONVERT.search(s)})
        rec = {"name": c, "abilities": abilities}
        if conv:
            rec["conversions"] = [s[:400] for s in conv]
        m = re.search(r"cannot improve (?:his|her|their) abilities (?:via|with) skill points", innate)
        k = re.search(r"The ([a-z ,]+?) within .{0,80}?correspond to the Q, W, E", " ".join(notes_all))
        if m and k:
            stats = [x.strip() for x in re.split(r",| and ", k.group(1)) if x.strip()]
            rec["rank_ups"] = dict(zip("QWE", stats))
        out[alias.get(c, c)] = rec
    if cache_file:
        Path(cache_file).write_text(json.dumps(cache))
    spin = spin_lists(augment_notes(), out)
    OUT.write_text(json.dumps({"source": "wiki.leagueoflegends.com Template:Data pages on each champion's page",
                               "fetched": time.strftime("%Y-%m-%d"), "spin_to_win": spin, "champions": out}, indent=1, ensure_ascii=False) + "\n",
                   encoding="utf-8")
    (ROOT / "web/src/data/kit-interactions-wiki.json").write_text(json.dumps({
        "_about": "Generated by data/wiki/kit_facts.py from the wiki's ability data and augment notes; "
                  "lib/kit-interactions.ts adds these to the hand-written rows (a hand-written row for the same "
                  "champion and augment wins).",
        "interactions": jeweled_notes(out, pages_by_champ) + mystic_notes(out) + spin_notes(spin)
                        + siphon_notes(out)}, indent=1) + "\n", encoding="utf-8")
    ranks = {k: {s: v.capitalize() for s, v in r["rank_ups"].items()} for k, r in out.items() if "rank_ups" in r}
    (ROOT / "web/src/data/rank-ups.json").write_text(json.dumps(ranks, indent=1) + "\n", encoding="utf-8")
    n = sum(len(v["abilities"]) for v in out.values())
    crit = sum(1 for v in out.values() for a in v["abilities"] if a["crit"])
    print(f"{len(out)} champions, {n} abilities, {crit} can already crit, "
          f"{sum(1 for v in out.values() for a in v['abilities'] if 'onhit' in a)} apply on-hit, "
          f"{sum(len(a.get('items', [])) for v in out.values() for a in v['abilities'])} item notes, "
          f"{sum(1 for v in out.values() if 'rank_ups' in v)} with stat rank-ups")


if __name__ == "__main__":
    main()
