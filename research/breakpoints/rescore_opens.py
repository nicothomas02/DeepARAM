"""Fold the 2026-12-06 role-scorer fix and the pull search into web/src/data/augment-opens.json.

upgrade_timing.py's role score changed for mages, tanks and supports only (side metrics floored; damage-only roles score
the same), so only their entries take the rechecks' verdicts:
- plain entries (recheck_opens.py -> recheck_opens.jsonl): kept/moved or dropped; Nico's own verdicts stay.
- Critical Healing (crit_heal_opens.py on today's planned paths -> crit_heal_opens.json): replaced whole, its own test.
- the wide sweep's projected entries (wide_opens.py --existing -> wide_existing.jsonl/.json): replaced by the survivor
  or dropped.
An entry whose recheck stopped because the champion's path changed since it was found ("path differs") is left as it
is: that's data drift, not the scorer, and its owner reruns the sweep. Then the pull search's entries (pull_opens.json)
are added, never over an existing entry.
    python3 research/breakpoints/rescore_opens.py   (after the four runs; prints what changed)
"""
import collections, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
OPENS = os.path.join(ROOT, "web/src/data/augment-opens.json")
key = lambda n: re.sub("[^a-z]", "", n.lower())
ROLES = {key(c["id"]): c.get("role") for c in json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))["champions"]}
rescored = lambda c: ROLES.get(c) in ("mage", "tank", "support")
load = lambda f: [json.loads(l) for l in open(os.path.join(HERE, f)) if l.strip()]

data = json.load(open(OPENS))
A, stat = data["augments"], collections.Counter()
for r in load("recheck_opens.jsonl"):
    a, c = str(r["aug"]), r["champ"]
    o = A.get(a, {}).get(c)
    if o is None or o.get("projected"): continue
    if r.get("skip") or not rescored(c) or o.get("nico"): stat["plain unchanged"] += 1; continue
    if r.get("keep_slot"): o.update(slot=r["keep_slot"], vs=r["keep_vs"], gain=r["with"]); stat["plain kept"] += 1
    else: del A[a][c]; stat["plain dropped"] += 1
ch = json.load(open(os.path.join(HERE, "crit_heal_opens.json")))
stat["critical healing before"], stat["critical healing after"] = len(A.get(str(ch["augment"]), {})), len(ch["entries"])
A[str(ch["augment"])] = ch["entries"]
rows = {(r["aug"], key(r["champ"]), r["item"]): r for r in load("wide_existing.jsonl")}
surv = json.load(open(os.path.join(HERE, "wide_existing.json")))["entries"]
for a, v in list(A.items()):
    for c, o in list(v.items()):
        if not o.get("projected") or o.get("pull"): continue
        r = rows.get((int(a), c, o["item"]))
        if r is None or r.get("skip") or not rescored(c): stat["wide unchanged"] += 1; continue
        if c in surv.get(a, {}): v[c] = surv[a][c]; stat["wide kept"] += 1
        else: del v[c]; stat["wide dropped"] += 1
for a in [a for a, v in A.items() if not v]: del A[a]
pull = json.load(open(os.path.join(HERE, "pull_opens.json")))["entries"]
for a, v in pull.items():
    for c, o in v.items():
        if c in A.get(a, {}): stat["pull already there"] += 1
        else: A.setdefault(a, {})[c] = o; stat["pull added"] += 1
json.dump(data, open(OPENS, "w"), indent=0, sort_keys=True)
print(dict(stat), "->", sum(len(v) for v in A.values()), "entries over", len(A), "augments")
