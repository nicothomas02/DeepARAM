"""Keep web/src/data/elixir-values.json on today's builds (2026-12-24: Shaco's card build went from AD to AP while his
elixir values were still the AD build's, simulated 2026-12-06, so the app named Elixir of Wrath for an AP Shaco).

The elixir and Stat Anvil values (sim_elixir_values.py) and the next item's value (next_item_values.py) are simulated on
each champion's site build (overlay feed: card items then full build, in buying order) with its most-picked modeled
augments. This script remembers that build per champion (research/anvils/elixir-builds.json) and re-simulates only the
champions whose build changed since, or every champion once the live patch changes (new item and augment numbers),
then rebuilds the engine's table with elixir_table.py. Run by .github/workflows/elixir-values.yml.

    python3 research/anvils/refresh_elixirs.py FEEDS_DIR [--all] [--check] [--pool 4] [--archive DIR] [--only A,B]

FEEDS_DIR: web/scripts/dump-feeds.ts output (overlay.json). --check: only list the champions that need a rerun (exit
code 0 either way; prints "stale: N"). --archive: DeepARAM-PC archive dir for elixir_table.py's minutes left and gold
per minute (without it those stay as they are).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from real_builds import load, real_build  # noqa: E402

BUILDS = os.path.join(HERE, "elixir-builds.json")
SIM_VALUES = os.path.join(HERE, "sim-elixir-values.json")
NEXT_VALUES = os.path.join(HERE, "next-item-values.json")


def live_patch():
    return json.load(open(os.path.join(R, "web", "public", "assets", "manifest.json")))["patch"]


def current_builds(overlay):
    """Each champion's simulated build, resolved the same way as sim_elixir_values.py and next_item_values.py."""
    by_id, aug_by_id = load()
    champs = {c["id"]: c for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}
    out = {}
    for c in json.load(open(overlay))["champions"]:
        cid = c["id"]
        if cid not in champs: continue
        items = [by_id.get(i["id"]) or by_id.get(i["id"] % 10000) or by_id.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        items = [i for i in items if i]
        if len(items) < 4: continue
        rb = real_build(champs[cid], by_id, aug_by_id)
        out[cid] = {"items": items, "augs": list(rb[1]) if rb else []}
    return out


def merge(path, part, patch):
    old = json.load(open(path)) if os.path.exists(path) else {"champions": {}}
    new = json.load(open(part))
    champs = dict(old.get("champions", {}))
    champs.update(new.get("champions", {}))
    new["champions"] = dict(sorted(champs.items()))
    if "patch" in new or "patch" in old: new["patch"] = patch
    for k in ("caveats", "check"):
        if k in old and k not in new: new[k] = old[k]
    json.dump(new, open(path, "w"), indent=0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("feeds")
    ap.add_argument("--all", action="store_true", help="re-simulate every champion")
    ap.add_argument("--check", action="store_true", help="only list the champions that need a rerun")
    ap.add_argument("--only", default="", help="comma-separated champions to re-simulate")
    ap.add_argument("--pool", type=int, default=4)
    ap.add_argument("--archive", default="")
    a = ap.parse_args()

    overlay = os.path.join(a.feeds, "overlay.json")
    now = current_builds(overlay)
    saved = json.load(open(BUILDS)) if os.path.exists(BUILDS) else {"patch": None, "champions": {}}
    patch = live_patch()
    if a.only:
        stale = sorted(set(a.only.split(",")) & set(now))
    elif a.all or saved.get("patch") != patch:
        stale = sorted(now)
    else:
        stale = sorted(c for c, b in now.items() if saved["champions"].get(c) != b)
    print("stale:", len(stale), ",".join(stale[:40]) + (" ..." if len(stale) > 40 else ""), flush=True)
    if a.check or not stale:
        return

    tmp = tempfile.mkdtemp()
    only = ",".join(stale)
    for script, part, extra in (("sim_elixir_values.py", "sim.json", ["--cache", os.path.join(tmp, "sim-cache.jsonl")]),
                                ("next_item_values.py", "next.json", [])):
        subprocess.run([sys.executable, os.path.join(HERE, script), overlay, os.path.join(tmp, part), "--pool", str(a.pool),
                        "--only", only] + extra, check=True)
    merge(SIM_VALUES, os.path.join(tmp, "sim.json"), patch)
    merge(NEXT_VALUES, os.path.join(tmp, "next.json"), patch)
    subprocess.run([sys.executable, os.path.join(HERE, "elixir_table.py")] + ([a.archive] if a.archive else []), check=True)

    champs = dict(saved.get("champions", {}))
    for c in stale: champs[c] = now[c]
    json.dump({"note": "The build each champion's elixir values were simulated on (refresh_elixirs.py); a champion whose "
                       "site build differs from this is re-simulated, every champion when the patch changes.",
               "patch": patch, "champions": dict(sorted(champs.items()))}, open(BUILDS, "w"), indent=0)
    print("re-simulated", len(stale), "champions on patch", patch)


if __name__ == "__main__":
    main()
