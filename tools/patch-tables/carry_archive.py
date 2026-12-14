#!/usr/bin/env python3
"""Carry the owner-archive checks over from a table's previous version (tools/patch-tables, patch day).

GitHub's runners don't have the archive (it stays in DeepARAM-PC), and the archive numbers in these tables don't
depend on the patch, so a patch-day rebuild keeps the previous file's:
    items  augment_items.json: each augment's item -> "archive" {holders, built, base}, matched by augment and item id
    right  augment_right_items.json: each augment's "archive" {holders, gap, ci}, only when its item list is unchanged
Anything new stays without one, as a run without --archive leaves it.

    carry_archive.py items|right OLD NEW     (NEW is rewritten in place)
"""
import json
import sys


def main(kind, old_path, new_path):
    old, new = json.load(open(old_path)), json.load(open(new_path))
    kept = 0
    for key, aug in new["augments"].items():
        prev = old["augments"].get(key)
        if not prev:
            continue
        if kind == "items":
            arch = {it["id"]: it["archive"] for it in prev.get("items", []) if it.get("archive")}
            for it in aug.get("items", []):
                if not it.get("archive") and it["id"] in arch:
                    it["archive"] = arch[it["id"]]
                    kept += 1
        elif not aug.get("archive") and prev.get("archive") and prev.get("items") == aug.get("items"):
            aug["archive"] = prev["archive"]
            kept += 1
    with open(new_path, "w") as f:
        json.dump(new, f, indent=1)
        f.write("\n")
    print(f"{new_path}: carried {kept} archive checks from {old_path}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
