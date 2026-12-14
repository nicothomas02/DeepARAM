"""What a patch changed, as ids, for the "{live}+" pooling: data/official/patch_notes.json entry["touches"].

Nico 2026-12-11: "Try to minimize data reliant on things that have changed this patch, like ability specific haste that
used to not get converted by one hit wonder now converting (less synergy) or Akshan now applying r on-hits". Rows that
touch a changed thing pool earlier patches with the faster fade the Mayhem-notes augments already get
(data/aramhex/common.py POOL_DRIFT_CHANGED, research/decay 2026-11-27), not the normal one. From:

  augments   the patch's ARAM: Mayhem notes: augment entries and "Name: change" system lines (16.24 listed its augment
             changes as system lines: One-Hit Wonder, Ultra Hydra, Big Shot...), plus the PBE tracker's augment entries
             for the cycle that became this patch
  items      the PBE tracker's item entries for that cycle (Iceborn Gauntlet's haste on 16.24)
  champions  "modifier": the Mayhem notes' champion modifiers (they move Mayhem win rates 3.4 pts vs 1.0);
             "kit": the tracker's champion kit changes (kit changes alone don't move Mayhem numbers more than usual
             drift, research/decay, so these fade only their interaction pairs below, not every row)
  pairs      {"augments": [[champion id, augment id]], "items": [[champion id, item id]]}: a Mayhem bug fix naming a champion and an augment (Yuumi R and Fey
             Magic, Pyke R and Totentanz), and a kit line naming an item stat (on-hit, ability haste, crit, attack
             speed, lethality, mana) with every item of that kind (Akshan's E on-hit ratio -> his on-hit items)

Usage: python3 data/official/touches.py 16.24      (rewrites that entry's touches; safe to re-run)
The PBE tracker snapshot is data/pbe/tracker.json when its PBE build is this patch, else the last committed one that was.
"""
import argparse
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
NOTES = os.path.join(HERE, "patch_notes.json")
TRACKER = os.path.join(ROOT, "data", "pbe", "tracker.json")
WEB = os.path.join(ROOT, "web", "src", "data")
ITEM_LIST = os.path.join(ROOT, "web", "public", "assets", "cd", "latest", "plugins", "rcp-be-lol-game-data", "global",
                         "default", "v1", "items.json")
# A kit line naming one of these makes the champion's rows with items of that kind an interaction pair.
STAT_WORDS = {
    "OnHit": r"on-?hit",
    "AbilityHaste": r"ability haste",
    "CriticalStrike": r"critical|\bcrit",
    "AttackSpeed": r"attack speed",
    "ArmorPenetration": r"lethality|armor pen",
    "Mana": r"\bmana\b",
}


def norm(s):
    s = s.replace("’", "'").lower()
    s = re.sub(r"^(the|upgrade:|quest:)\s+", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def names():
    """(augments, items, champions): {normalized name: id (str)}, plus the item list for categories."""
    augs = {}
    for i, n in load(os.path.join(WEB, "augment-names.json")).items():
        augs.setdefault(norm(n), i)
    items_raw = load(ITEM_LIST) if os.path.exists(ITEM_LIST) else []
    items = {norm(r["name"]): str(r["id"]) for r in items_raw if r.get("name") and r.get("priceTotal")}
    ids = load(os.path.join(WEB, "champion-ids.json"))
    champs = {norm(n): str(ids[a]) for a, n in load(os.path.join(WEB, "champion-names.json")).items() if a in ids}
    champs.update({norm(a): str(i) for a, i in ids.items()})
    return augs, items, champs, items_raw


def lookup(table, name):
    k = norm(name)
    return table.get(k) or table.get(norm("the " + name))


def mentions(table, text):
    """Ids whose name appears in the text: any run of 1-4 words ("Bouncing Bees", "Pyke's" as Pyke), longest first."""
    words = [re.sub(r"'s$", "", w) for w in re.findall(r"[a-z0-9']+", text.replace("\u2019", "'").lower())]
    found, used = [], set()
    for n in (4, 3, 2, 1):
        for k in range(len(words) - n + 1):
            if used & set(range(k, k + n)):
                continue
            key = norm(" ".join(words[k:k + n]))
            if len(key) >= 3 and key in table:
                found.append(table[key])
                used |= set(range(k, k + n))
    return found


def tracker_for(version):
    """The PBE tracker's entries for the cycle that became `version` (16.24), or []."""
    def ok(d):
        return str((d.get("builds") or {}).get("pbe", "")).startswith(version + ".")
    if os.path.exists(TRACKER):
        d = load(TRACKER)
        if ok(d):
            return d.get("entries") or []
    shas = subprocess.run(["git", "log", "--format=%H", "--", "data/pbe/tracker.json"], cwd=ROOT,
                          capture_output=True, text=True).stdout.split()
    for sha in shas[:200]:
        try:
            d = json.loads(subprocess.run(["git", "show", f"{sha}:data/pbe/tracker.json"], cwd=ROOT,
                                          capture_output=True, text=True).stdout)
        except ValueError:
            continue
        if ok(d):
            return d.get("entries") or []
    return []


def touches(entry, tracker):
    augs, items, champs, items_raw = names()
    by_cat = {}
    for r in items_raw:
        if r.get("priceTotal", 0) >= 2000:  # finished items
            for c in r.get("categories") or []:
                by_cat.setdefault(c, set()).add(str(r["id"]))
    out = {"augments": set(), "items": set(), "champions": {"modifier": set(), "kit": set()},
           "pairs": {"augments": set(), "items": set()}}
    for a in entry.get("augments") or []:
        i = lookup(augs, a.get("name", ""))
        if i:
            out["augments"].add(i)
    for line in entry.get("systems") or []:
        i = lookup(augs, line.split(":")[0])
        if i:
            out["augments"].add(i)
    for c in entry.get("champions") or []:
        i = lookup(champs, c.get("name", ""))
        if i:
            out["champions"]["modifier"].add(i)
    for line in entry.get("bugfixes") or []:
        cs = mentions(champs, line)
        for c in cs:
            out["pairs"]["augments"].update((c, r) for r in mentions(augs, line))
            out["pairs"]["items"].update((c, r) for r in mentions(items, line))
    for e in tracker:
        kind, name = e.get("kind"), e.get("name", "")
        if kind == "augment":
            i = lookup(augs, name)
            if i:
                out["augments"].add(i)
        elif kind == "item":
            i = lookup(items, name)
            if i:
                out["items"].add(i)
        elif kind == "champion":
            c = lookup(champs, name)
            if not c:
                continue
            out["champions"]["kit"].add(c)
            for ln in e.get("lines") or []:
                text = ln.get("text", "").lower()
                for cat, pat in STAT_WORDS.items():
                    if re.search(pat, text):
                        out["pairs"]["items"].update((c, i) for i in by_cat.get(cat, ()))
    num = lambda s: sorted(s, key=int)
    return {
        "augments": num(out["augments"]),
        "items": num(out["items"]),
        "champions": {k: num(v) for k, v in out["champions"].items()},
        "pairs": {k: sorted(([a, b] for a, b in v), key=lambda p: (int(p[0]), int(p[1]))) for k, v in out["pairs"].items()},
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("version", help="game version, e.g. 16.24")
    a = ap.parse_args()
    v = ".".join(a.version.split(".")[:2])
    d = load(NOTES)
    entry = next((p for p in d["patches"] if p.get("gameVersion") == v), None)
    if not entry:
        print(f"{v}: no notes entry")
        return 1
    entry["touches"] = touches(entry, tracker_for(v))
    with open(NOTES, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=1, ensure_ascii=False)
        f.write("\n")
    t = entry["touches"]
    print(f"{v}: {len(t['augments'])} augments, {len(t['items'])} items, {len(t['champions']['modifier'])} modifier and "
          f"{len(t['champions']['kit'])} kit champions, {len(t['pairs']['augments'])} champion-augment and {len(t['pairs']['items'])} champion-item pairs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
