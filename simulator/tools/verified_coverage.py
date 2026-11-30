#!/usr/bin/env python3
"""How much of the Simulator is verified, and against what: every item and augment's best check.

Levels, best first:
  game      an interaction measured in real games or the Practice Tool (tests/simulator/verified_interactions.json)
  wiki      a rule from the League wiki's text locked by a test: a registry entry, or a passing parametrized wiki
            test whose case id is the object's key (test_sim_wiki_augments.py)
  client    every value read from the game files, no assumption (augments.json / item_effects.json confidence)
  modeled   modeled, but resting on an assumption or unchecked tooltip values
  none      no effect in the Simulator (an augment with no stats or effects)
A registry entry with source "sim" locks a Simulator conclusion against regressions; it is counted apart, never as
verified. An object with an open text-watch flag (data/text_watch_flags.json: its in-game text changed since) is
reported as "recheck", whatever its level.

Usage:
  python3 tools/verified_coverage.py [--picks archive-players.json] [--out report.md] [--no-run]
--picks weights augments by how often players take them (aggregates only). --no-run skips running the wiki tests
(the registry alone).
"""
import argparse
import collections
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
DATA = os.path.join(REPO, "simulator", "data")
REGISTRY = os.path.join(REPO, "tests", "simulator", "verified_interactions.json")
LEVELS = ["game", "wiki", "client", "modeled", "none"]
# Parametrized wiki tests whose case id is an augment or item key: a pass means that object's rule matches the wiki.
WIKI_FAMILIES = ["test_trigger_matches_wiki_wording", "test_melee_ranged_split_is_modeled",
                 "test_ranged_share_matches_wiki", "test_onhit_augments_apply_again"]


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def registry_entries():
    """Registry rows, with cases_file entries expanded into one row per case."""
    out = []
    for r in load(REGISTRY)["interactions"]:
        if r.get("cases_file"):
            for c in load(os.path.join(REPO, r["cases_file"])):
                out.append({**r, "id": f"{r['id']}[{c['id']}]", "objects": c["objects"],
                            "test": f"{r['test']}[{c['id']}]"})
        else:
            out.append(r)
    return out


def passing_wiki_cases():
    """{object key: [test names]} from a run of the parametrized wiki tests."""
    k = " or ".join(WIKI_FAMILIES)
    p = subprocess.run([sys.executable, "-m", "pytest", "tests/simulator/test_sim_wiki_augments.py", "-q", "-rA",
                        "-p", "no:cacheprovider", "-k", k], cwd=REPO, capture_output=True, text=True)
    out = collections.defaultdict(list)
    for m in re.finditer(r"^PASSED \S+::(\w+)\[([^\]]+)\]", p.stdout, re.M):
        key = m.group(2).split("-")[0]
        out[key].append(m.group(1))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--picks", help="archive-players.json (augment pick weights; aggregates only)")
    ap.add_argument("--out")
    ap.add_argument("--no-run", action="store_true")
    ap.add_argument("--json", action="store_true", help="print the numbers as JSON")
    ap.add_argument("--stat-check", help="a stat_check.py --all report: objects whose whole stat line matched real "
                    "games (every compared stat's median within 3%%, 30+ readings) are counted")
    ap.add_argument("--sweep", help="a tools/object_sweep.py --json report: how many modeled items and augments matched "
                    "the game files and the wiki, and which didn't, by picks")
    args = ap.parse_args()

    augs = load(os.path.join(DATA, "augments.json"))["augments"]
    eff = load(os.path.join(DATA, "item_effects.json"))
    items = {**{v["key"]: v for v in eff["boots"].values()}, **{v["key"]: v for v in eff["items"].values()}}
    flags = load(os.path.join(DATA, "text_watch_flags.json"))["flags"]
    recheck = {(f["kind"], f["key"]) for f in flags if f["status"] == "recheck"}

    best = {}  # (kind, key) -> (level, evidence)
    locked = collections.Counter()
    rules = collections.Counter()
    for r in registry_entries():
        for kind, plural in (("augment", "augments"), ("item", "items")):
            for k in r["objects"].get(plural, []):
                if r.get("scope"):  # a rule around the object (an inventory limit), not its effects
                    rules[(kind, k)] += 1
                    continue
                if r["source"] == "sim":
                    locked[(kind, k)] += 1
                    continue
                cur = best.get((kind, k))
                if cur is None or LEVELS.index(r["source"]) < LEVELS.index(cur[0]):
                    best[(kind, k)] = (r["source"], r["id"])
    if not args.no_run:
        for k, tests in passing_wiki_cases().items():
            kind = "augment" if k in augs else "item" if k in items else None
            if kind and (kind, k) not in best:
                best[(kind, k)] = ("wiki", tests[0])

    def level(kind, k, v):
        if (kind, k) in best:
            return best[(kind, k)][0]
        if kind == "augment" and not (v.get("effects") or v.get("stats") or v.get("lifts_limit")):
            return "none"
        return "client" if v.get("confidence") == "verified" else "modeled"

    picks = collections.Counter()
    if args.picks:
        by_id = {v["id"]: k for k, v in augs.items()}
        for p in load(args.picks):
            for a in p.get("augments") or []:
                if a in by_id:
                    picks[by_id[a]] += 1

    stat_ok, stat_seen = set(), set()
    if args.stat_check:
        # The --all table: | item rabadons | 8679 | +0.3 | +0.0 | ... | (percent for relative stats); abilityPower is
        # left out (AD builds' small real AP from runes reads -100%), as are absolute stats.
        head = None
        for line in open(args.stat_check, encoding="utf-8"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if cells and cells[0] == "Item or augment" and len(cells) > 3 and cells[1] == "Readings":
                head = cells
                continue
            if head and len(cells) == len(head) and re.match(r"(item|augment) \S+$", cells[0]):
                kind, key = cells[0].split()
                if not cells[1].isdigit() or int(cells[1]) < 30:
                    continue
                stat_seen.add((kind, key))
                rel = [float(c) for h, c in zip(head[2:], cells[2:])
                       if c and h in ("attackDamage", "maxHealth", "armor", "magicResist", "moveSpeed")]
                if rel and all(abs(v) <= 3.0 for v in rel):
                    stat_ok.add((kind, key))

    rows = {}
    for kind, objs in (("augment", augs), ("item", items)):
        c = collections.Counter(level(kind, k, v) for k, v in objs.items())
        w = collections.Counter()
        if kind == "augment" and picks:
            for k, v in objs.items():
                w[level(kind, k, v)] += picks[k]
        rows[kind] = {"total": len(objs), "levels": {l: c[l] for l in LEVELS}, "pick_weighted": {l: w[l] for l in LEVELS},
                      "recheck": sorted(k for kk, k in recheck if kk == kind),
                      "locked_by_sim": sum(1 for kk, _ in locked if kk == kind),
                      "stat_line_checked": sum(1 for kk, k in stat_seen if kk == kind and k in objs),
                      "stat_line_matches": sum(1 for kk, k in stat_ok if kk == kind and k in objs)}

    if args.json:
        print(json.dumps(rows, indent=1))
        return
    lines = ["# Simulator verification coverage", "",
             "| | Total | Game | Wiki | Client values | Modeled, unchecked | No effect | Text changed (recheck) |",
             "|---|---|---|---|---|---|---|---|"]
    for kind, r in rows.items():
        n = r["total"]
        cells = " | ".join(f"{r['levels'][l]} ({100 * r['levels'][l] / n:.0f}%)" for l in LEVELS)
        lines.append(f"| {kind.capitalize()}s | {n} | {cells} | {len(r['recheck'])} |")
    if args.stat_check:
        lines += ["", "Stat lines against real games (Live Client / timeline stats, 30+ readings): " + ", ".join(
            f"{kind}s {r['stat_line_matches']} of {r['stat_line_checked']} checked match within 3%"
            for kind, r in rows.items())]
    if picks:
        r, t = rows["augment"]["pick_weighted"], sum(picks.values())
        lines += ["", "Augments by share of picks: " + ", ".join(f"{l} {100 * r[l] / t:.1f}%" for l in LEVELS)]
    if args.sweep:
        sw = load(args.sweep)
        lines += ["", f"Swept against the game files ({sw['patch']}) and the wiki (tools/object_sweep.py): " + ", ".join(
            f"{kind}s {r['clean']} of {r['modeled']} modeled clean ({r['picks_clean_pct']}% of picks)"
            for kind, r in sw["summary"].items())]
        open_rows = sorted((r for r in sw["objects"] if r["modeled"] and not r["clean"]), key=lambda r: -r["picks"])
        if open_rows:
            lines.append("Open sweep findings, most picked first: " + ", ".join(
                f"{r['kind']} {r['key']} ({', '.join(sorted({f['check'] for f in r['findings'] if f['severity'] in ('high', 'medium')}))})"
                for r in open_rows[:15]))
    lines += ["", "Verified in game: " + ", ".join(sorted(k for (kind, k), (l, _) in best.items() if l == "game"))]
    for kind in rows:
        if rows[kind]["recheck"]:
            lines.append(f"Recheck ({kind}s whose in-game text changed): " + ", ".join(rows[kind]["recheck"]))
    report = "\n".join(lines) + "\n"
    print(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(report)


if __name__ == "__main__":
    main()
