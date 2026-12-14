#!/usr/bin/env python3
"""Known League bugs the Simulator copies (data/known_bugs.json): is each one still in the game, and has the wiki
listed new ones?

A bug shows how the game really computes something (Nico 2026-11-30), so the Simulator reproduces documented bugs
that change a fight's numbers, but only while they are live: Riot fixing one means its reproduction must go. This
tool reads each entry's wiki page and looks for its bug note (entry "match"). A note that is gone is flagged: check
the patch notes, then drop the reproduction and its registry row (tests/simulator/verified_interactions.json), or
update "match" if the wiki only reworded it.

It also lists bug notes nobody has reviewed yet: champion ability notes from data/wiki/kit_facts.json (refreshed by
data/wiki/kit_facts.py) and the {{bug}} notes on the item and rule pages in PAGES, against the reviewed set in
data/known_bugs_reviewed.json (short hashes of each note's text). Only notes that read as numbers (damage,
healing, stats, stacks, crit, ...) are listed; visual and client bugs are left out.

Usage:
  python3 tools/known_bugs.py                 # read the wiki, print a report
  python3 tools/known_bugs.py --offline       # no wiki: champion notes from kit_facts.json only
  python3 tools/known_bugs.py --summary FILE  # also append the report as Markdown (e.g. $GITHUB_STEP_SUMMARY)
  python3 tools/known_bugs.py --strict        # exit 1 when a reproduced bug's note is gone
  python3 tools/known_bugs.py --mark-reviewed # after a review: every current note counts as reviewed
  python3 tools/known_bugs.py --notes OUT     # every numbers note, not only bugs: the per-effect worklist

--notes (Nico 2026-12-11: check the wiki's notes before asking him or drilling in Practice Tool): every note that
reads as numbers on each champion's ability data pages (Template:Data <Champion>/<Ability>), on the page of every
item the Simulator models (Item info "notes") and on the rule pages above, each with its status from
data/wiki_notes_covered.json: "test" (a test asserts it, named), "modeled" (the Simulator does it, no test yet),
"gap" (known and not modeled) or "n/a" (no effect on a fight). Notes with no status are the worklist, champions by
how often they are played. Writes OUT (JSON) and adds a count to the report.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
REPO = os.path.dirname(SIM)
CATALOG = os.path.join(SIM, "data", "known_bugs.json")
REVIEWED = os.path.join(SIM, "data", "known_bugs_reviewed.json")
COVERED = os.path.join(SIM, "data", "wiki_notes_covered.json")
KIT_FACTS = os.path.join(REPO, "data", "wiki", "kit_facts.json")
API = "https://wiki.leagueoflegends.com/en-us/api.php"
UA = {"User-Agent": "DeepARAM-simulator-known-bugs/1.0"}

# Item and rule pages whose {{bug}} notes are scanned for new ones (champion notes come from kit_facts.json).
PAGES = [
    "ARAM: Mayhem", "Damage", "Critical strike", "Attack effects", "Life steal", "Omnivamp", "Grievous Wounds",
    "True damage", "Armor penetration", "Magic penetration", "Basic attack", "Shield", "Heal", "Attack speed",
    "Black Cleaver", "Death's Dance", "Luden's Echo", "Maw of Malmortius", "Infinity Edge", "Randuin's Omen",
    "Guardian Angel", "Muramana", "Banshee's Veil", "Zhonya's Hourglass", "Trinity Force", "Blade of the Ruined King",
    "Runaan's Hurricane", "Lich Bane", "Hextech Rocketbelt", "Guinsoo's Rageblade", "Iceborn Gauntlet",
    "Spirit Visage", "Liandry's Torment", "Ravenous Hydra", "Statikk Shiv", "Frozen Heart", "Rod of Ages",
    "Eclipse", "Dead Man's Plate", "Titanic Hydra", "Archangel's Staff", "Essence Reaver", "Warmog's Armor",
    "Sterak's Gage", "Thornmail", "Bloodthirster", "Hextech Gunblade", "Rapid Firecannon", "Wit's End",
    "Phantom Dancer", "Abyssal Mask", "Manamune", "Nashor's Tooth", "Spear of Shojin", "Stridebreaker",
    "Dusk and Dawn", "Stormrazor", "Blackfire Torch", "The Collector", "Immortal Shieldbow", "Profane Hydra",
    "Serpent's Fang", "Axiom Arc", "Overlord's Bloodmail", "Navori Flickerblade", "Kraken Slayer", "Riftmaker",
    "Shadowflame", "Heartsteel", "Sundered Sky", "Hullbreaker", "Experimental Hexplate", "Voltaic Cyclosword",
]
NUMERIC = re.compile(
    r"damage|heal|scal|stack|bonus|ratio|armor|resist|crit|on-hit|shield|cooldown|attack speed|life ?steal|"
    r"omnivamp|reduc|amplif|penetration|%|twice|double|instead of|incorrectly", re.I)
NOT_NUMBERS = re.compile(r"animation|visual|particle|icon|sound|voice|skin|camera|indicator|texture|minimap|"
                         r"health ?bar|death recap|chat|displayed|display", re.I)


def note_key(text):
    """A short stable hash of a note's text (whitespace and markup differences ignored)."""
    norm = re.sub(r"\W+", " ", text).strip().lower()
    return hashlib.sha1(norm.encode("utf-8")).hexdigest()[:12]


def wikitext(page, cache):
    if page in cache:
        return cache[page]
    url = API + "?" + urllib.parse.urlencode({"action": "parse", "page": page, "prop": "wikitext", "format": "json"})
    text = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                d = json.load(r)
            text = d["parse"]["wikitext"]["*"] if "parse" in d else ""
            break
        except Exception:  # network hiccup: retry, then report the page unread
            time.sleep(2 * (attempt + 1))
    cache[page] = text
    return text


def kit_notes():
    """(page label, note) for every champion ability bug note in kit_facts.json."""
    if not os.path.exists(KIT_FACTS):
        return []
    with open(KIT_FACTS, encoding="utf-8") as f:
        kit = json.load(f)
    out = []
    for champ, v in kit.get("champions", {}).items():
        for a in v.get("abilities", []):
            for b in a.get("bugs", []):
                out.append((f"{champ} {a.get('slot')} {a.get('name')}", b))
    return out


def page_notes(page, text):
    return [(page, line.strip()) for line in (text or "").split("\n") if "{{bug" in line.lower()]


def check(offline=False):
    with open(CATALOG, encoding="utf-8") as f:
        catalog = json.load(f)
    reviewed = set()
    if os.path.exists(REVIEWED):
        with open(REVIEWED, encoding="utf-8") as f:
            reviewed = set(json.load(f)["notes"])
    cache = {}
    rows = []
    for b in catalog["bugs"]:
        if offline:
            state = "not read"
        else:
            text = wikitext(b["page"], cache)
            state = "unread" if text is None else ("present" if b["match"] in text else "gone")
        rows.append({"id": b["id"], "status": b["status"], "page": b["page"], "wiki": state})
    notes = kit_notes()
    if not offline:
        for page in PAGES:
            notes += page_notes(page, wikitext(page, cache))
    current = {note_key(n): (p, n) for p, n in notes}
    new = [{"page": p, "note": n} for k, (p, n) in sorted(current.items())
           if k not in reviewed and NUMERIC.search(n) and not NOT_NUMBERS.search(n)]
    return {"bugs": rows, "new_notes": new, "notes_seen": len(current), "keys": sorted(current)}


def _kit_facts():
    """data/wiki/kit_facts.py, for its wiki fetch and markup helpers (one parser for ability pages)."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("kit_facts", os.path.join(REPO, "data", "wiki", "kit_facts.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def numbers_note(text):
    return bool(NUMERIC.search(text)) and not NOT_NUMBERS.search(text)


def all_notes(cache):
    """Every numbers note: (kind, owner, where, text, weight). Weight orders the worklist (champion play share)."""
    kf = _kit_facts()
    with open(os.path.join(SIM, "data", "champions.json"), encoding="utf-8") as f:
        champs = json.load(f)["champions"]
    champs = champs.values() if isinstance(champs, dict) else champs
    out = []
    for c in sorted(champs, key=lambda c: c["name"]):
        w = kf.WIKI_NAME.get(c["name"], c["name"])
        try:
            pages = kf.fetch(w)
        except RuntimeError:
            out.append(("unread", c["name"], "", "", 0.0))
            continue
        weight = float((c.get("cn") or {}).get("weight") or 0)
        for page, text in sorted(pages.items()):
            f = kf.fields(text)
            slot = kf.SLOTS.get(f.get("skill", "").upper(), f.get("skill", ""))
            for n in kf.notes_of(f.get("notes", "")):
                t = kf.plain(n)
                if t and numbers_note(t):
                    out.append(("champion", c["name"], f"{slot} {page}".strip(), t, weight))
        time.sleep(0.1)
    with open(os.path.join(SIM, "data", "items.json"), encoding="utf-8") as f:
        items = json.load(f)["items"]
    names = sorted({v["name"] for v in items.values() if v.get("name")} | set(PAGES))
    for name in names:
        text = wikitext(name, cache)
        if text is None:
            out.append(("unread", name, "", "", 0.0))
            continue
        raw = kf.fields(text).get("notes", "") if "{{Item info" in text else ""
        if not raw:  # a rule page: the bullets of its Notes section
            m = re.search(r"^==+\s*Notes\s*==+\s*$(.*?)(?=^==)", text + "\n==", re.M | re.S)
            raw = m.group(1) if m else ""
        notes = kf.notes_of(raw) if raw else []
        for n in notes:
            t = kf.plain(n)
            if t and numbers_note(t):
                out.append(("item" if raw else "rule", name, "", t, 0.0))
    return out


def notes_worklist(cache):
    covered = {}
    if os.path.exists(COVERED):
        with open(COVERED, encoding="utf-8") as f:
            covered = json.load(f)["notes"]
    rows, unread = [], []
    for kind, owner, where, text, weight in all_notes(cache):
        if kind == "unread":
            unread.append(owner)
            continue
        key = note_key(text)
        st = covered.get(key, {})
        rows.append({"key": key, "kind": kind, "owner": owner, "where": where, "note": text[:500],
                     "status": st.get("status", "todo"), "by": st.get("by", ""), "weight": round(weight, 4)})
    rows.sort(key=lambda r: (r["status"] != "todo", {"champion": 0, "item": 1, "rule": 2}[r["kind"]], -r["weight"],
                             r["owner"], r["where"]))
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return {"counts": counts, "unread": unread, "notes": rows}


def notes_report(res):
    c = res["counts"]
    lines = ["## Wiki notes as per-effect checks (data/wiki_notes_covered.json)", "",
             f"{sum(c.values())} numbers notes: " + ", ".join(f"{k} {v}" for k, v in sorted(c.items())) + "."]
    if res["unread"]:
        lines.append("Not read (network): " + ", ".join(res["unread"][:20]))
    todo = [r for r in res["notes"] if r["status"] == "todo"]
    if todo:
        lines += ["", "Next to check (most played first):", ""]
        lines += [f"- {r['owner']} {r['where']}: {r['note'][:200]}" for r in todo[:25]]
    return "\n".join(lines) + "\n"


def report(res):
    gone = [r for r in res["bugs"] if r["wiki"] == "gone"]
    unread = [r for r in res["bugs"] if r["wiki"] == "unread"]
    lines = ["## Known League bugs (simulator/data/known_bugs.json)", ""]
    n_rep = sum(r["status"] == "reproduced" for r in res["bugs"])
    lines.append(f"{len(res['bugs'])} catalogued ({n_rep} reproduced), {res['notes_seen']} wiki bug notes seen.")
    if gone:
        lines += ["", "**Bug note gone from the wiki** (Riot may have fixed it: check the patch notes, then drop the "
                      "reproduction and its registry row, or update `match`):", ""]
        lines += [f"- `{r['id']}` ({r['status']}) on {r['page']}" for r in gone]
    if unread:
        lines += ["", "Pages not read (network): " + ", ".join(sorted({r["page"] for r in unread}))]
    if res["new_notes"]:
        lines += ["", f"**{len(res['new_notes'])} bug notes nobody has reviewed** (numbers only; after a review run "
                      "`--mark-reviewed`):", ""]
        lines += [f"- {n['page']}: {n['note'][:240]}" for n in res["new_notes"][:60]]
    if not gone and not res["new_notes"]:
        lines += ["", "Every reproduced bug is still listed and no new bug notes."]
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--offline", action="store_true", help="don't read the wiki (champion notes from kit_facts.json)")
    ap.add_argument("--summary", help="append the report (Markdown) to this file")
    ap.add_argument("--json", action="store_true", help="print the result as JSON")
    ap.add_argument("--strict", action="store_true", help="exit 1 when a reproduced bug's note is gone")
    ap.add_argument("--mark-reviewed", action="store_true", help="count every current note as reviewed")
    ap.add_argument("--notes", help="write every numbers note with its coverage status to this JSON file")
    args = ap.parse_args()
    if args.notes:
        res = notes_worklist({})
        with open(args.notes, "w", encoding="utf-8") as f:
            json.dump(res, f, indent=1, ensure_ascii=False)
            f.write("\n")
        sys.stdout.write(notes_report(res))
        if args.summary:
            with open(args.summary, "a", encoding="utf-8") as f:
                f.write(notes_report(res))
        return
    res = check(args.offline)
    if args.mark_reviewed:
        if args.offline:
            sys.exit("--mark-reviewed needs the wiki (item and rule pages); run without --offline")
        with open(REVIEWED, "w", encoding="utf-8") as f:
            json.dump({"_note": "Short hashes (tools/known_bugs.py note_key) of every League wiki bug note reviewed "
                                "for the Simulator; new notes are the ones not listed here.",
                       "notes": res["keys"]}, f, indent=1)
            f.write("\n")
        res = check(args.offline)
    if args.json:
        print(json.dumps({k: v for k, v in res.items() if k != "keys"}, indent=1))
    else:
        sys.stdout.write(report(res))
    if args.summary:
        with open(args.summary, "a", encoding="utf-8") as f:
            f.write(report(res))
    if args.strict and any(r["wiki"] == "gone" and r["status"] == "reproduced" for r in res["bugs"]):
        sys.exit(1)


if __name__ == "__main__":
    main()
