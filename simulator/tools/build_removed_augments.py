"""Augments taken out of Mayhem, for testing them before Riot brings them back (Nico 2026-11-28: "some augments are
removed like critical missile ... still worth testing older patches that they're in since augments have returned").

Reads every patch's Mayhem client file since Mayhem began (CommunityDragon <patch>/game/maps/modespecificdata/
kiwi.bin.json, 16.2 on) and finds each augment the live patch no longer has. Each one is built the way
build_augments.py builds live augments (tools/augment_effects.py SPEC, values from that augment's spell) from the
LAST patch it was in, and written with the live augments to data/removed/augments.json:
    "removed": {"first": "16.3", "last": "16.20"}
Champions and items stay live (the simulator takes the files data/removed lacks from data/). Use:
    ./mayhem_sim --game-data data/removed --champ Jinx --augs critical_missile
    python3 tools/build_removed_augments.py [--refresh]
Pools: removed augments are in no champion's pool, so the optimizer never picks them; name them with --augs.
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_augments as B  # noqa: E402

FIRST = (16, 2)  # Mayhem's first patch with a kiwi.bin on CommunityDragon
OUT = os.path.join(HERE, "..", "data", "removed", "augments.json")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "patches")


def patches(live):
    major, minor = (int(x) for x in live.split(".")[:2])
    out, m = [], FIRST[1]
    while (major, m) < (major, minor):
        out.append(f"{major}.{m}")
        m += 1
    return out


def augs(kiwi):
    return {a["AugmentPlatformId"]: a for a in kiwi.values()
            if isinstance(a, dict) and a.get("__type") == "AugmentData" and a.get("AugmentPlatformId")}


def main():
    refresh = "--refresh" in sys.argv
    meta = B.fetch(B.CONTENT_METADATA, B.DEFAULT_CACHE, "content-metadata.json", True)
    live_kiwi = B.fetch(B.KIWI_BIN, os.path.join(B.DEFAULT_CACHE, "builds", meta["version"].split("+")[0]), "kiwi.bin.json", refresh)
    live = augs(live_kiwi)
    m = re.match(r"(\d+)\.(\d+)", meta.get("version", ""))
    plist = patches(f"{m.group(1)}.{m.group(2)}")
    seen = {}  # id -> (first, last, entry, kiwi of last, names of last)
    for v in plist:
        base = f"https://raw.communitydragon.org/{v}"
        d = os.path.join(CACHE, v)
        # old patches never change: download once
        kiwi = B.fetch(base + "/game/maps/modespecificdata/kiwi.bin.json", d, "kiwi.bin.json", False) \
            if refresh or not os.path.exists(os.path.join(d, "kiwi.bin.json")) else json.load(open(os.path.join(d, "kiwi.bin.json")))
        try:
            names = {a["id"]: a for a in (json.load(open(os.path.join(d, "cherry-augments.json"))) if os.path.exists(os.path.join(d, "cherry-augments.json"))
                     else B.fetch(base + "/plugins/rcp-be-lol-game-data/global/default/v1/cherry-augments.json", d, "cherry-augments.json", False))}
        except Exception:
            names = {}
        for aid, e in augs(kiwi).items():
            if aid in live or e.get("Enabled") is False:
                continue
            first = seen[aid][0] if aid in seen else v
            seen[aid] = (first, v, e, kiwi, names)
        print(f"{v}: {sum(1 for s in seen.values() if s[1] == v)} removed augments still in this patch", flush=True)
    doc = json.load(open(os.path.join(HERE, "..", "data", "augments.json")))
    added = 0
    for aid, (first, last, e, kiwi, names) in sorted(seen.items()):
        a = B.other_augment(aid, e, kiwi, names)
        key = B.slug(a["name"])
        if not key:
            continue
        if key in doc["augments"]:
            key += "_" + last.replace(".", "_")
        a["removed"] = {"first": first, "last": last}
        doc["augments"][key] = a
        added += 1
    modeled = sum(1 for a in doc["augments"].values() if a.get("removed") and (a.get("stats") or a.get("effects")))
    doc["_note"] = ("Live Mayhem augments plus every augment taken out of Mayhem since 16.2, each from the last patch it was "
                    "in (\"removed\": first and last patch). Built by tools/build_removed_augments.py; see data/augments.json "
                    "for the rest of this note.")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        f.write(B.dump(doc))
    print(f"{added} removed augments ({modeled} with an effect in the simulator), wrote {os.path.relpath(OUT)}")


if __name__ == "__main__":
    sys.exit(main())
