#!/usr/bin/env python3
"""Per-patch text watch: flags every item, augment and champion ability whose in-game text changed.

The Simulator's numbers move by themselves each patch (the builders read the client's bins), but its rules about
how an item, augment or ability works are written by hand. When Riot rewords a tooltip, the rule behind it may be
stale. This tool keeps the client's own text for everything the Simulator models, in data/text_watch.json:

  items      CommunityDragon items.json descriptions (they carry their numbers, so a changed number flags the
             item too: the builder already moved values the bin holds, the flag asks about hand-written ones)
  augments   kiwi.bin AugmentData -> AugmentTooltipTra in the string table (values stay @Placeholders@)
  abilities  each champion's CommunityDragon file: passive description and each spell's dynamicDescription
             (values stay @Placeholders@, so a pure number change is not a flag)

On a new patch, entries whose text changed (or that left the client) go to data/text_watch_flags.json with status
"recheck": whoever checks the model sets them "checked" (--ack). tests/simulator/test_text_watch.py and the
verified-interactions coverage report (tools/verified_coverage.py) show open flags; a verified interaction that
names a flagged object counts as unverified until the flag is acknowledged.

Usage:
  python3 tools/text_watch.py              compare the client's text with the snapshot, print, write nothing
  python3 tools/text_watch.py --update     write the new snapshot and append the flags (patch day)
  python3 tools/text_watch.py --pbe        compare the PBE's text with the live snapshot (preview, writes nothing)
  python3 tools/text_watch.py --ack item:rageblade "checked: still applies on-hit twice"

Python 3 standard library, plus xxhash for string table entries stored by hash. Downloads are cached in ~/.cache/deeparam-sim for 6 hours.
"""
import argparse
import concurrent.futures
import difflib
import json
import os
import re
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
SNAPSHOT = os.path.join(DATA, "text_watch.json")
FLAGS = os.path.join(DATA, "text_watch_flags.json")
KINDS = ("items", "augments", "abilities")
KIND_NAME = {"items": "item", "augments": "augment", "abilities": "ability"}


def cdragon(pbe):
    return "https://raw.communitydragon.org/" + ("pbe" if pbe else "latest")


def fetch(url, cache_dir, name, refresh=False):
    path = os.path.join(cache_dir, name)
    if not refresh and os.path.exists(path) and time.time() - os.path.getmtime(path) < 6 * 3600:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-sim"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = r.read()
            break
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    os.makedirs(cache_dir, exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return json.loads(data)


TAG = re.compile(r"<[^>]*>")
SPACE = re.compile(r"\s+")


def normalize(text):
    """Tooltip markup out, whitespace collapsed: only wording (and the numbers written in it) is compared."""
    text = TAG.sub(" ", text or "").replace("&nbsp;", " ")
    return SPACE.sub(" ", text).strip()


def word_diff(old, new, width=6):
    """A short '-removed +added' summary of what changed, with a few words of context."""
    a, b = old.split(), new.split()
    out = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if tag == "equal":
            continue
        ctx = " ".join(a[max(0, i1 - width):i1])
        part = (f"... {ctx} " if ctx else "")
        if i2 > i1:
            part += "[-" + " ".join(a[i1:i2]) + "]"
        if j2 > j1:
            part += "[+" + " ".join(b[j1:j2]) + "]"
        out.append(part)
    return " ".join(out)[:600]


def string_of(strings, key):
    """A string table entry by name; newer entries are stored under a hash of it (xxh3, low 40 bits)."""
    if not key:
        return None
    if key.lower() in strings:
        return strings[key.lower()]
    try:
        import xxhash
    except ImportError:
        return None
    return strings.get("{%010x}" % (xxhash.xxh3_64_intdigest(key.lower().encode()) & ((1 << 40) - 1)))


def sim_objects():
    """What the Simulator models: item keys -> ids, augment keys -> platform ids, champions -> CDragon ids."""
    with open(os.path.join(DATA, "items.json"), encoding="utf-8") as f:
        items = {k: v["id"] for k, v in json.load(f)["items"].items() if v.get("id")}
    with open(os.path.join(DATA, "augments.json"), encoding="utf-8") as f:
        augs = {k: v["id"] for k, v in json.load(f)["augments"].items() if v.get("id")}
    with open(os.path.join(DATA, "champions.json"), encoding="utf-8") as f:
        champs = {c["id"]: c["champion_id"] for c in json.load(f)["champions"] if c.get("champion_id")}
    return items, augs, champs


def client_text(pbe, cache, refresh=False):
    """The client's text for every object the Simulator models: {patch, items, augments, abilities}."""
    base = cdragon(pbe)
    cache = os.path.join(cache, "text_watch")
    items, augs, champs = sim_objects()
    meta = fetch(base + "/content-metadata.json", cache, "meta.json", refresh)
    patch = ".".join(meta["version"].split(".")[:2])
    game = base + "/plugins/rcp-be-lol-game-data/global/default/v1"

    by_id = {i["id"]: i for i in fetch(game + "/items.json", cache, "items.json", refresh)}
    item_text = {k: normalize(by_id[i]["description"]) for k, i in items.items() if i in by_id}

    kiwi = fetch(base + "/game/maps/modespecificdata/kiwi.bin.json", cache, "kiwi.json", refresh)
    strings = fetch(base + "/game/en_us/data/menu/en_us/lol.stringtable.json", cache, "strings.json", refresh)["entries"]
    tips = {}
    for v in kiwi.values():
        if isinstance(v, dict) and v.get("__type") == "AugmentData" and v.get("AugmentPlatformId"):
            for key in (v.get("AugmentTooltipTra"), v.get("DescriptionTra")):  # some have only the summary
                text = string_of(strings, key)
                if text:
                    tips[v["AugmentPlatformId"]] = text
                    break
    aug_text = {k: normalize(tips[i]) for k, i in augs.items() if i in tips}

    def one(item):
        name, cid = item
        c = fetch(f"{game}/champions/{cid}.json", cache, f"champ-{cid}.json", refresh)
        kit = {"P": normalize((c.get("passive") or {}).get("description"))}
        for s in c.get("spells") or []:
            kit[s["spellKey"].upper()] = normalize(s.get("dynamicDescription") or s.get("description"))
        return name, kit

    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        abilities = dict(pool.map(one, sorted(champs.items())))
    return {"patch": patch, "items": dict(sorted(item_text.items())), "augments": dict(sorted(aug_text.items())),
            "abilities": abilities}


def flatten(snap):
    """{(kind, key): text}; abilities are keyed Champion:Slot."""
    out = {}
    for kind in ("items", "augments"):
        for k, t in (snap.get(kind) or {}).items():
            out[(kind, k)] = t
    for champ, kit in (snap.get("abilities") or {}).items():
        for slot, t in kit.items():
            out[("abilities", f"{champ}:{slot}")] = t
    return out


def compare(old, new):
    """Flags for entries whose text changed or that left the client. Entries new to the Simulator aren't flags."""
    a, b = flatten(old), flatten(new)
    flags = []
    for (kind, key), text in sorted(a.items()):
        if (kind, key) not in b:
            if kind == "abilities" and key.split(":")[0] not in (new.get("abilities") or {}):
                continue  # the champion left the Simulator, not the client
            if kind != "abilities" and key not in _sim_keys(kind):
                continue
            flags.append({"kind": KIND_NAME[kind], "key": key, "change": "missing from the client"})
        elif b[(kind, key)] != text:
            flags.append({"kind": KIND_NAME[kind], "key": key, "change": word_diff(text, b[(kind, key)])})
    for f in flags:
        f.update({"from_patch": old.get("patch"), "patch": new.get("patch"), "status": "recheck"})
    return flags


def _sim_keys(kind):
    items, augs, _ = sim_objects()
    return items if kind == "items" else augs


def load(path, default):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump_snapshot(snap):
    """One object per line, so a patch's diff reads like the flags."""
    lines = ["{", f' "_note": {json.dumps(snap["_note"])},', f' "patch": {json.dumps(snap["patch"])},']
    for n, kind in enumerate(KINDS):
        rows = list(snap[kind].items())
        lines.append(f' "{kind}": {{')
        for i, (k, v) in enumerate(rows):
            lines.append(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}{',' if i < len(rows) - 1 else ''}")
        lines.append(" }" + ("," if n < len(KINDS) - 1 else ""))
    lines.append("}")
    return "\n".join(lines) + "\n"


SNAP_NOTE = ("The client's own text for every item, augment and ability the Simulator models (tools/text_watch.py). "
             "Patch day compares the new client text with this and flags changed entries in text_watch_flags.json.")
FLAGS_NOTE = ("Items, augments and abilities whose in-game text changed since the Simulator's model was written "
              "(tools/text_watch.py). status recheck: check the model (item_effects.json, augment_effects.py, "
              "champion_overrides.json, onhit_effects.json) against the new text, then --ack it as checked.")


def save_flags(doc):
    with open(FLAGS, "w", encoding="utf-8") as f:
        f.write("{\n" + f' "_note": {json.dumps(doc["_note"])},\n "flags": [\n')
        f.write(",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in doc["flags"]))
        f.write("\n ]\n}\n" if doc["flags"] else " ]\n}\n")


def report(flags, patch, title):
    print(f"{title}: {len(flags)} changed on {patch}")
    for f in flags:
        print(f"  {f['kind']:8} {f['key']:28} {f['change'][:160]}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as out:
            out.write(f"### {title}: {len(flags)} changed on {patch}\n\n")
            if flags:
                out.write("| Kind | Name | What changed |\n|---|---|---|\n")
                for f in flags:
                    change = f["change"].replace("|", "\\|")[:300]
                    out.write(f"| {f['kind']} | {f['key']} | {change} |\n")
            out.write("\n")
    if os.environ.get("GITHUB_ACTIONS"):
        for f in flags[:40]:
            print(f"::warning title=Recheck the Simulator's {f['kind']}::{f['key']}: {f['change'][:200]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--update", action="store_true", help="write the snapshot and append the flags")
    ap.add_argument("--pbe", action="store_true", help="compare the PBE's text with the live snapshot (no writes)")
    ap.add_argument("--ack", nargs=2, metavar=("KIND:KEY", "NOTE"), help="mark an open flag checked")
    ap.add_argument("--cache", default=os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim"))
    ap.add_argument("--refresh", action="store_true", help="ignore cached downloads")
    args = ap.parse_args()

    flags_doc = load(FLAGS, {"_note": FLAGS_NOTE, "flags": []})
    if args.ack:
        kind, _, key = args.ack[0].partition(":")
        hit = [f for f in flags_doc["flags"] if f["kind"] == kind and f["key"] == key and f["status"] == "recheck"]
        if not hit:
            sys.exit(f"no open flag for {args.ack[0]}")
        for f in hit:
            f["status"], f["note"] = "checked", args.ack[1]
        save_flags(flags_doc)
        print(f"{len(hit)} flag(s) checked")
        return

    old = load(SNAPSHOT, None)
    new = client_text(args.pbe, args.cache, args.refresh)
    if old is None:
        if args.update:
            with open(SNAPSHOT, "w", encoding="utf-8") as f:
                f.write(dump_snapshot({"_note": SNAP_NOTE, **new}))
            save_flags(flags_doc)
        print(f"first snapshot on {new['patch']}: {sum(map(len, (new['items'], new['augments'])))} items and "
              f"augments, {len(new['abilities'])} champions")
        return
    flags = compare(old, new)
    report(flags, new["patch"], "PBE text changes" if args.pbe else "Changed in-game text")
    if args.update and not args.pbe:
        open_keys = {(f["kind"], f["key"]) for f in flags_doc["flags"] if f["status"] == "recheck"}
        for f in flags:  # one open flag per object: a newer change replaces the older one's wording
            if (f["kind"], f["key"]) in open_keys:
                for g in flags_doc["flags"]:
                    if g["kind"] == f["kind"] and g["key"] == f["key"] and g["status"] == "recheck":
                        g.update(change=g["change"] + " | " + f["patch"] + ": " + f["change"], patch=f["patch"])
            else:
                flags_doc["flags"].append(f)
        with open(SNAPSHOT, "w", encoding="utf-8") as fh:
            fh.write(dump_snapshot({"_note": SNAP_NOTE, **new}))
        save_flags(flags_doc)


if __name__ == "__main__":
    main()
