"""Recheck augment-opens.json in team fights scored by the champion role's fitted score (Nico 2026-11-29: "pure dps
isn't only consideration"; "Drop essence reaver but reconsider with jg/vuln/ethereal").

conv_breakpoints.py --augs opens found the items a held augment opens with damage per second against one fixed target
(100 trials). Each entry it kept (opens_rule.py) is replayed here at its own decision with upgrade_timing.py's scoring
(UT_SCORE=role: five-enemy fights, 4 seeds x 300 trials, the role's fitted weights over damage per fight, time alive, damage
taken, healing, shielding, heals on allies and CC). An entry stays only if the item still clearly loses without the
augment and clearly wins with it (mean of 4 seeds past both 1% and twice its seed noise, upgrade_timing.need), and, with the
augment, no item the path buys later anyway clearly beats it at that decision (Nico 2026-11-30: weigh the opportunity cost;
Tristana's Essence Reaver with Tickle Monster beat Navori by +3.9 but lost to Blade of the Ruined King, her 6th item). Where
one does, that item is bought first and the opened item is tried at the next decision. Alternatives are dropped (not rechecked). Pairs (aug + a second augment) are tested with --pairs.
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
# augments whose entries another script tests its own way (crit_heal_opens.py: the augment's gain must beat the item's
# whole lead without it, since the simulator overrates the item there): not rechecked here, kept as they are; so are
# wide_opens.py's "projected" entries
ELSEWHERE = {json.load(open(os.path.join(HERE, f)))["augment"] for f in ("crit_heal_opens.json",) if os.path.exists(os.path.join(HERE, f))}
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


# The champion's own build items (AramHex: 1,000+ games and 0.5%+ of its games, OWN_ITEM_MIN / OWN_ITEM_SHARE), tear
# items in their finished form (Nico 2026-11-30: "consider finished seraph's embrace as proper comparison").
OWN_MIN, OWN_SHARE = 1000, 0.005
FINISHED = {3003: 3040, 3004: 3042, 3119: 3121}
LIMITS = [set(g["items"]) for g in json.load(open(os.path.join(ut.ROOT, "web/src/data/item-limits.json"))) if g.get("max") == 1]
clash = lambda y, items: any(y in g and any(x in g for x in items) for g in LIMITS)


def own_items(cid):
    b = json.load(open(os.path.join(ut.ROOT, "data/cn/builds", f"{cid}.json")))
    it = b.get("items") or {}
    boots = {i for r in it.get("boots") or [] for i in r["items"]} | LIMITS[0]
    rows = sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))
    out = []
    for r in rows:
        i = FINISHED.get(r["items"][0], r["items"][0])
        if r.get("games", 0) >= OWN_MIN and r.get("pick_rate", 0) >= OWN_SHARE and i in ut.KEY and i not in boots and i not in out: out.append(i)
    return out


def clear(none, ns, with_, ws):
    return none is not None and with_ is not None and none <= -ut.need(ns) and with_ >= ut.need(ws)


def job(e):
    """The flip at the entry's own decision, then (Nico 2026-11-30 flag review: "weigh opportunity cost of taking item over
    other options") the opened item, with the augment, against each item the path still buys later. When one of them
    clearly beats it, that item is bought first and the opened item is tried at the next decision (its planned item then
    the next one on the path), up to the 5th item. The champion's other own build items are compared too, for review."""
    a, c, o = e
    cid, name = CHAMP[c]
    boots, path = path_of(cid)
    s, aug = o["slot"], AKEY[int(a)]
    if s - 1 >= len(path) or path[s - 1] != o["vs"] or o["item"] not in ut.KEY: return {"aug": a, "champ": c, **o, "skip": "path differs"}
    own = own_items(cid)
    row, base, vs, tried = {"aug": a, "champ": c, **o}, boots + path[: s - 1], o["vs"], []
    while s <= 5:
        st = ut.STATE[s]
        (none, ns), (with_, ws) = ut.rel2(name, base, o["item"], vs, st), ut.rel2(name, base, o["item"], vs, st, aug)
        step = {"slot": s, "vs": vs, "none": none, "none_se": ns, "with": with_, "with_se": ws, "own": []}
        tried.append(step)
        if not clear(none, ns, with_, ws): break
        best = None
        # only items the path buys later anyway decide: dropping the opened item for an item the card never shows would
        # leave the planned item there, which the opened item beats. Other own items are recorded for review.
        later = [FINISHED.get(y, y) for y in path if y not in base]
        for y in later + [y for y in own if y not in later]:
            if y in base or y in (o["item"], vs) or clash(y, base) or y not in ut.KEY: continue
            d, se = ut.rel2(name, base, o["item"], y, st, aug, both=True)
            step["own"].append([y, d, se, y in later])
            if y in later and d is not None and d <= -ut.need(se) and (best is None or d < best[1]): best = (y, d)
        if best is None:
            row.update({"keep_slot": s, "keep_vs": vs, "none": none, "none_se": ns, "with": with_, "with_se": ws}); break
        step["beaten_by"] = best[0]
        # the better own item is bought here; the opened item is tried at the next decision against the next planned item
        base = base + [best[0]]
        rest = [x for x in path if x not in base and x != o["item"]]
        if not rest: break
        vs, s = rest[0], s + 1
    row["steps"] = tried
    if "keep_slot" not in row: row.update({k: tried[0][k] for k in ("none", "none_se", "with", "with_se")} if tried else {})
    return row


# Nico 2026-11-29: "Drop essence reaver but reconsider with jg/vuln/ethereal". Essence Reaver stays out of mages'
# opens from one augment until the augment pair is checked against real holders.
MAGES = {key(c["id"]) for c in json.load(open(os.path.join(ut.ROOT, "simulator/data/champions.json")))["champions"] if c.get("role") == "mage"}
ESSENCE_REAVER = 3508
NICO_KEEP = {("gift_of_the_drowned", "garen")}


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    entries = [(a, c, o) for a, v in data["augments"].items() for c, o in v.items() if c in CHAMP and int(a) in AKEY and int(a) not in ELSEWHERE and not o.get("projected")]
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
        if r.get("skip"): continue
        if r["item"] % 10000 == ESSENCE_REAVER and r["champ"] in MAGES: continue
        if r.get("keep_slot"):
            keep.setdefault(r["aug"], {})[r["champ"]] = {"slot": r["keep_slot"], "item": r["item"], "vs": r["keep_vs"], "alts": [], "gain": r["with"]}
    # Nico's own verdicts hold over this run until he changes them: 2026-11-30 flag 37, "Experimental Hexplate on garen
    # makes sense with gift of the drowned" (this rule has it losing to Lord Dominik's, which his path buys 5th)
    for r in rows:
        if (AKEY.get(int(r["aug"])), r["champ"]) in NICO_KEEP and r["champ"] not in keep.get(r["aug"], {}):
            keep.setdefault(r["aug"], {})[r["champ"]] = {k: r[k] for k in ("slot", "item", "vs")} | {"alts": [], "gain": r["steps"][0]["with"], "nico": True}
    # augments another script decides with its own test (crit_heal_opens.py's Critical Healing) stay as they are
    for a, v in data["augments"].items():
        if int(a) in ELSEWHERE: keep[a] = v
    # wide_opens.py's projected entries were tested its own way (the augment's own gain, crit_heal_opens.py's test)
    for a, v in data["augments"].items():
        for c, o in v.items():
            if o.get("projected"): keep.setdefault(a, {}).setdefault(c, o)
    data["augments"] = keep
    data["about"] = ("Items a held augment opens on a champion: off its players' builds, a clear loss without the augment and a clear win "
                     "with it at that legendary decision, found with damage per second against one target (opens_rule.py) and kept only "
                     "where five-enemy fights scored by the role's fitted weights agree and no item the path buys later beats it there "
                     "(else it moves one decision later, up to the 5th; recheck_opens.py; simulator, estimated). Pairs real "
                     "holders contradict are left out.")
    json.dump(data, open(OPENS, "w"), indent=0, sort_keys=True)
    print(f"kept {sum(len(v) for v in keep.values())} of {len(entries)}", file=sys.stderr)
