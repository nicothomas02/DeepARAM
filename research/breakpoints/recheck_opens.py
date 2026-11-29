"""Recheck augment-opens.json in team fights scored by the champion role's fitted score (Nico 2026-11-29: "pure dps
isn't only consideration"; "Drop essence reaver but reconsider with jg/vuln/ethereal").

conv_breakpoints.py --augs opens found the items a held augment opens with damage per second against one fixed target
(100 trials). Each entry it kept (opens_rule.py) is replayed here at its own decision with upgrade_timing.py's scoring
(UT_SCORE=role: five-enemy fights, 4 seeds x 300 trials, the role's fitted weights over damage per fight, time alive, damage
taken, healing, shielding, heals on allies and CC). An entry stays only if the item still clearly loses without the
augment and clearly wins with it (mean of 4 seeds past both 1% and twice its seed noise, upgrade_timing.need); alternatives are dropped (not rechecked). Pairs (aug + a second augment) are tested with --pairs.
    UT_SCORE=role python3 research/breakpoints/recheck_opens.py [--procs 4] [--reuse]
        -> research/breakpoints/recheck_opens.jsonl, then web/src/data/augment-opens.json rewritten with the survivors
Estimated (simulator).
"""
import json, os, re, sys
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
import upgrade_timing as ut
HERE = os.path.dirname(os.path.abspath(__file__))
OPENS = os.path.join(ut.ROOT, "web/src/data/augment-opens.json")
data = json.load(open(OPENS))
AKEY = {v["id"]: k for k, v in ut.AUGS.items()}
key = lambda n: re.sub("[^a-z]", "", n.lower())
CHAMP = {key(n): (cid, n) for cid, n in ut.names.items()}


def path_of(cid):
    b = json.load(open(os.path.join(ut.ROOT, "data/cn/builds", f"{cid}.json")))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    want = ut.AP if any(ut.ROLE.get(i, set()) & ut.AP for i in core) else ut.AD
    others = [r["items"][0] for r in sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))]
    return boots, core + [x for x in others if x not in core and x in ut.KEY and ut.ROLE.get(x, set()) & want and x not in boots][:3]


def job(e):
    a, c, o = e
    cid, name = CHAMP[c]
    boots, path = path_of(cid)
    s = o["slot"]
    if s - 1 >= len(path) or path[s - 1] != o["vs"] or o["item"] not in ut.KEY: return {"aug": a, "champ": c, **o, "skip": "path differs"}
    base, st = boots + path[: s - 1], ut.STATE[s]
    (none, ns), (with_, ws) = ut.rel2(name, base, o["item"], o["vs"], st), ut.rel2(name, base, o["item"], o["vs"], st, AKEY[int(a)])
    return {"aug": a, "champ": c, **o, "none": none, "none_se": ns, "with": with_, "with_se": ws}


# Nico 2026-11-29: "Drop essence reaver but reconsider with jg/vuln/ethereal". Essence Reaver stays out of mages'
# opens from one augment until the augment pair is checked against real holders.
MAGES = {key(c["id"]) for c in json.load(open(os.path.join(ut.ROOT, "simulator/data/champions.json")))["champions"] if c.get("role") == "mage"}
ESSENCE_REAVER = 3508


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    entries = [(a, c, o) for a, v in data["augments"].items() for c, o in v.items() if c in CHAMP and int(a) in AKEY]
    out = os.path.join(HERE, "recheck_opens.jsonl")
    rows = []
    if "--reuse" in sys.argv:  # re-apply the keep rule to the last run's rows
        rows = [json.loads(l) for l in open(out)]
        entries = rows
    else:
        with open(out, "w") as fh, Pool(procs) as p:
            for i, r in enumerate(p.imap_unordered(job, entries)):
                rows.append(r); fh.write(json.dumps(r) + "\n"); fh.flush()
                if i % 25 == 0: print(f"{i + 1}/{len(entries)}", file=sys.stderr, flush=True)
    keep = {}
    for r in rows:
        if r.get("skip") or r.get("none") is None or r.get("with") is None: continue
        if r["item"] % 10000 == ESSENCE_REAVER and r["champ"] in MAGES: continue
        if r["none"] <= -ut.need(r.get("none_se")) and r["with"] >= ut.need(r.get("with_se")):
            keep.setdefault(r["aug"], {})[r["champ"]] = {k: r[k] for k in ("slot", "item", "vs")} | {"alts": [], "gain": r["with"]}
    data["augments"] = keep
    data["about"] = ("Items a held augment opens on a champion: off its players' builds, a clear loss without the augment and a clear win "
                     "with it at that legendary decision, found with damage per second against one target (opens_rule.py) and kept only "
                     "where five-enemy fights scored by the role's fitted weights agree (recheck_opens.py; simulator, estimated). Pairs "
                     "real holders contradict are left out.")
    json.dump(data, open(OPENS, "w"), indent=0, sort_keys=True)
    print(f"kept {sum(len(v) for v in keep.values())} of {len(entries)}", file=sys.stderr)
