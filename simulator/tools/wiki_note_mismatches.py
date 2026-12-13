#!/usr/bin/env python3
"""Wiki notes whose numbers the Simulator's data doesn't hold: the short list to read, instead of all ~2,700 notes.

Input: the per-effect worklist from known_bugs.py --notes (analysis/wiki-notes.json). For every note still "todo"
(no status in data/wiki_notes_covered.json), each number the note states (a percent, seconds, units, or any value
other than a small count) is looked up in the Simulator's data for that note's owner:
  champion notes: the abilities in the note's slot (P = all, with the passive data), plus the champion's own fields,
                  data/passives.json and data/kit_passives.json for that champion;
  item notes:     the item's entry in data/items.json and data/item_effects.json.
A number matches when the data holds it within 0.5% (a percent also matches its fraction: 35% = 0.35). Hand notes
and "why" texts in the data don't count. A note with every number found is consistent; a note with a number the
data doesn't hold is listed (most are mechanics the Simulator doesn't model, some are wrong values). Notes with no
checkable number are only counted.

Usage:
  python3 tools/wiki_note_mismatches.py [--out analysis/wiki-note-mismatches.json] [--summary FILE] [--top N]
Run weekly by .github/workflows/simulator-accuracy.yml after the notes worklist (token budget, Nico 2026-12-13).
"""
import argparse
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
SKIP_KEYS = {"notes", "why", "name", "id", "key", "icon", "_note", "confidence", "roles", "groups", "tags"}
SMALL = {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 100.0}  # counts and "100%" read as words, not values to check
NUM = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)\s*(%|seconds?\b|s\b|units?\b)?")


def load(rel, default=None):
    try:
        with open(os.path.join(SIM, rel), encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return default


def numbers(x, out):
    """Every number in a data value, leaving out hand-written text fields."""
    if isinstance(x, bool):
        return out
    if isinstance(x, (int, float)):
        out.add(float(x))
    elif isinstance(x, dict):
        for k, v in x.items():
            if k not in SKIP_KEYS:
                numbers(v, out)
    elif isinstance(x, list):
        for v in x:
            numbers(v, out)
    return out


def claims(text):
    """(value, unit) for each number a note states, small bare counts left out."""
    out = []
    for m in NUM.finditer(text):
        v, unit = float(m.group(1)), (m.group(2) or "").strip()
        if not unit and v in SMALL:
            continue
        out.append((v, unit))
    return out


def held(value, unit, pool):
    cands = [value]
    if unit == "%" or value >= 10:
        cands.append(value / 100)
    return any(abs(p - c) <= max(1e-6, abs(c) * 0.005) for c in cands for p in pool)


def squash(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def pools():
    champs = (load("data/champions.json") or {}).get("champions", [])
    champs = champs if isinstance(champs, list) else list(champs.values())
    passives, kit = load("data/passives.json", {}), load("data/kit_passives.json", {})
    by_champ = {}
    for c in champs:
        extra = numbers({k: v for k, v in c.items() if k != "abilities"}, set())
        for src in (passives, kit):
            numbers(src.get(c.get("id"), {}), extra)
        slots = {}
        for a in c.get("abilities", []):
            numbers(a, slots.setdefault(a.get("slot"), set()))
        entry = (extra, slots)
        for n in (c.get("id"), c.get("name")):
            if n:
                by_champ[squash(n)] = entry
    items = (load("data/items.json") or {}).get("items", {})
    effects = (load("data/item_effects.json") or {}).get("items", {})
    by_item = {}
    for it in (items.values() if isinstance(items, dict) else items):
        pool = numbers(it, set())
        numbers(effects.get(str(it.get("id")), {}), pool)
        by_item[squash(it.get("name", ""))] = pool
    return by_champ, by_item


def pool_for(note, by_champ, by_item):
    if note["kind"] == "item":
        return by_item.get(squash(note["owner"]))
    c = by_champ.get(squash(note["owner"]))
    if not c:
        return None
    extra, slots = c
    slot = (note.get("where") or "").split(" ")[0]
    pool = set(extra)
    for s, nums in slots.items():
        if slot == "P" or s == slot:
            pool |= nums
    return pool


def check(notes, covered, by_champ, by_item):
    counts = {"covered": 0, "no_owner_data": 0, "no_number": 0, "consistent": 0, "mismatch": 0}
    rows = []
    for n in notes:
        if n.get("key") in covered or n.get("status", "todo") != "todo":
            counts["covered"] += 1
            continue
        pool = pool_for(n, by_champ, by_item)
        if pool is None:
            counts["no_owner_data"] += 1
            continue
        cl = claims(n.get("note", ""))
        if not cl:
            counts["no_number"] += 1
            continue
        missing = [f"{v:g}{u and (u if u == '%' else ' ' + u)}" for v, u in cl if not held(v, u, pool)]
        if not missing:
            counts["consistent"] += 1
            continue
        counts["mismatch"] += 1
        rows.append({"key": n.get("key"), "kind": n["kind"], "owner": n["owner"], "where": n.get("where", ""),
                     "weight": n.get("weight", 0), "not_in_data": missing, "note": n.get("note", "")})
    rows.sort(key=lambda r: (-r["weight"], r["owner"], r["where"]))
    return counts, rows


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--notes", default=os.path.join(SIM, "analysis", "wiki-notes.json"))
    ap.add_argument("--out", default=os.path.join(SIM, "analysis", "wiki-note-mismatches.json"))
    ap.add_argument("--summary", help="append a Markdown report (e.g. $GITHUB_STEP_SUMMARY)")
    ap.add_argument("--top", type=int, default=30, help="rows shown in the report")
    a = ap.parse_args()
    with open(a.notes, encoding="utf-8") as fh:
        notes = json.load(fh)["notes"]
    covered = (load("data/wiki_notes_covered.json") or {}).get("notes", {})
    counts, rows = check(notes, covered, *pools())
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump({"note": __doc__.split("\n\n")[0], "counts": counts, "mismatches": rows}, fh, indent=1,
                  ensure_ascii=False)
        fh.write("\n")
    print(counts)
    if a.summary:
        with open(a.summary, "a", encoding="utf-8") as fh:
            fh.write(f"\n### Wiki notes with numbers the Simulator's data doesn't hold\n\n{counts}\n\n"
                     "| weight | owner | where | not in data | note |\n|---|---|---|---|---|\n")
            for r in rows[:a.top]:
                fh.write(f"| {r['weight']} | {r['owner']} | {r['where']} | {', '.join(r['not_in_data'])} "
                         f"| {r['note'][:140].replace('|', '/')} |\n")


if __name__ == "__main__":
    main()
