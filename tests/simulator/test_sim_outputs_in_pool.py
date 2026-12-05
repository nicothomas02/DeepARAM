"""Simulator-made builds keep to the champion's Mayhem augment pool (Nico 2026-12-05: "For simulator just keep builds
that are in pool. Check to make sure past ones reflect this").

Every simulator output the site and apps read is walked for (champion, augment) pairs: a string that is a simulator
augment key, under a champion (a key that is a champion id or alias, or a "champion"/"champ" field). Each augment must be
in that champion's pool (data/augment_pools.json: the augments its players pick on the live patch). Removed augments
stay modeled for old patches (data/removed), they just never appear in a champion's build here.

Also: niche_sim.py once looked up an unmodeled trigger augment by id +- 1000, which is another augment (Sonic Boom 1076
ran as Stay Resolute 2076); a trigger the simulator doesn't model must stay unscored.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUGS = json.loads((ROOT / "simulator/data/augments.json").read_text())["augments"]
POOLS = json.loads((ROOT / "simulator/data/augment_pools.json").read_text())["pools"]
IDS = json.loads((ROOT / "web/src/data/champion-ids.json").read_text())
BY_ID = {str(v): k for k, v in IDS.items()}
KEY_OF = {a["id"]: k for k, a in AUGS.items() if isinstance(a, dict) and a.get("id")}
ALIAS = {re.sub(r"[^a-z]", "", k.lower()): k for k in IDS}
ALIAS.update({"wukong": "MonkeyKing", "nunuwillump": "Nunu", "renataglasc": "Renata"})

# simulator outputs shown on the site or used by the apps
OUTPUTS = [
    "web/src/data/fun-builds.json",
    "data/estimates/niche_sim.json",
    "simulator/viewer/replay-data/leaderboards.json",
    "simulator/viewer/replay-data/best-builds.json",
    "simulator/viewer/replay-data/common-builds.json",
        "tests/simulator/build_verdicts.json",
]
# Locked verdict cases waiting on Nico's OK to re-pin without the out-of-pool augment (snapshot rule).
PENDING_REPIN = {"Sett:tank-vs-lethality best:tickle_monster"}


def champ(s):
    if isinstance(s, int) or (isinstance(s, str) and s.isdigit()):
        return BY_ID.get(str(s))
    if isinstance(s, str):
        return ALIAS.get(re.sub(r"[^a-z]", "", s.lower()))
    return None


def pairs(node, who=None, path=()):
    if isinstance(node, dict):
        if "id" in node and isinstance(node.get("id"), str) and node["id"] in PENDING_REPIN:
            return
        for f in ("champion", "champ", "alias"):
            if f in node and champ(node[f]):
                who = champ(node[f])
        objs = node.get("objects")
        if isinstance(objs, dict) and len(objs.get("champions") or []) == 1:
            who = champ(objs["champions"][0]) or who
        for k, v in node.items():
            c = champ(k) if isinstance(k, str) and (k.isdigit() or k[:1].isupper()) else None
            if isinstance(k, str) and k in AUGS:
                yield (c or who, k, path + (k,))
            # augment ids (fun-builds.json): only in an "augments" list, since item ids share the number range
            if k in ("augments", "augs") and isinstance(v, list):
                for i, x in enumerate(v):
                    if isinstance(x, int) and x in KEY_OF:
                        yield (c or who, KEY_OF[x], path + (k, str(i)))
            yield from pairs(v, c or who, path + (str(k),))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from pairs(v, who, path + (str(i),))
    elif isinstance(node, str) and node in AUGS:
        yield (who, node, path)


def test_simulator_builds_only_use_pool_augments():
    bad, seen = [], 0
    for rel in OUTPUTS:
        doc = json.loads((ROOT / rel).read_text())
        for who, aug, path in pairs(doc):
            if not who or path and path[-1] in ("_note", "about", "method", "note"):
                continue
            seen += 1
            if aug not in POOLS.get(str(IDS[who]), []):
                bad.append(f"{rel}: {who} {aug} at {'/'.join(path[-4:])}")
    assert seen > 500, f"walker found only {seen} champion augments; output formats changed?"
    assert not bad, "out-of-pool augments in simulator builds:\n" + "\n".join(bad[:30])


def test_niche_sim_scores_only_modeled_triggers():
    modeled = {a["id"] for a in AUGS.values() if isinstance(a, dict) and (a.get("effects") or a.get("stats"))}
    doc = json.loads((ROOT / "data/estimates/niche_sim.json").read_text())["champions"]
    wrong = [f"{c} {s} trigger {t}" for c, st in doc.items() for s, r in st.items()
             for t, v in (r.get("by") or {}).items() if t != "0" and v is not None and int(t) not in modeled]
    assert not wrong, wrong
