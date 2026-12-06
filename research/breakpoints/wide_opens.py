"""Items any held augment opens, from the wide sweep (Nico 2026-12-04: "not sure if there's enough item variety when
augments might adjust what to go").

conv_breakpoints.py --augs wide tries, for every augment the simulator models and every champion with it in its Mayhem
pool, every legendary of the champion's damage type at the 2nd-4th item decision, by damage per second against one target
(the sweep run's shard rows). That screen favours single-target damage and is one seed, so its hits are only leads. A lead is kept
for a recheck when the augment's own shift (with - none) is 3+ pts and at least the item's whole lead without it, and the
item leads by 4+ pts with the augment (8+ for an item neither the champion's players nor the augment's holders build).
Pairs real holders contradict (augment-item-shift.json: build lift z <= -2 while the simulator moves it up, as
opens_rule.py) are left out, and so are augment/champion pairs augment-opens.json already has. Per augment and champion,
the two best leads at the earliest decision are replayed in five-enemy fights scored by the role's fitted weights
(upgrade_timing.py, UT_SCORE=role, 4 seeds x 300 trials), crit_heal_opens.py's test: the item opens where
    with >= need,  shift = with - none >= need,  and shift >= none
(need = upgrade_timing.need: 1 pt or twice the seed noise). With no real holders to confirm it, a projected opening
also needs the stronger gap at which the simulator agrees with real games more often (simNoise: 59% at 1-2 pts, 70% at
6-10): with >= 5 (8 for a rare item) and shift >= 4. And, with the augment, no item
the path buys later anyway clearly beats it there (recheck_opens.py's opportunity cost; then it is tried one decision
later, up to the 5th). Where 50+ real holders of the augment don't build the item more (build lift z < 2), it is left
out: real games already answer it; where there are no such holders, the item must not already lead by more than 1 pt
without the augment (the simulator's overrating of rare items). Survivors are "projected" entries (simulator only, no real holders to confirm them yet) in
wide_opens.json; --write adds them to web/src/data/augment-opens.json, and opens_rule.py and recheck_opens.py keep
them as they are.
    SIM=/path/to/mayhem_sim python3 research/breakpoints/wide_opens.py wide_sweep.jsonl [--procs 4]
        [--shard K/N] [--out rows.jsonl] [--reuse] [--fresh] [--write]
        -> research/breakpoints/wide_opens.jsonl (every recheck) and wide_opens.json (the entries)
--shard K/N: leads K, K+N, ... only (GitHub matrix, wide-opens-recheck.yml); --reuse re-applies the keep rule to the rows.
Estimated (simulator).
"""
import gzip
import json, os, re, sys
from collections import defaultdict
from multiprocessing import Pool
os.environ["UT_SCORE"] = "role"
import upgrade_timing as ut
import recheck_opens as ro

HERE = os.path.dirname(os.path.abspath(__file__))
SHIFT_MIN, WITH_MIN, RARE_MIN, PER_PAIR = 3.0, 4.0, 8.0, 2  # sweep leads (damage per second)
PROJ_WITH, PROJ_SHIFT, RARE_WITH = 5.0, 4.0, 8.0  # role-score bar for a projected opening
NO_HOLDER_LEAD = 1.0  # without 50+ holders: the item's most lead without the augment


def passes(st, rare):
    return st["with"] >= max(st["need"], RARE_WITH if rare else PROJ_WITH) and st["shift"] >= max(st["need"], PROJ_SHIFT) and st["shift"] >= st["none"]
EXISTING = json.load(open(ro.OPENS))
SHIFT = json.load(open(os.path.join(ut.ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
key = lambda n: re.sub("[^a-z]", "", n.lower())
# kitFit's ranged-only items (Runaan's Hurricane) never go to a melee champion, as in crit_heal_opens.py
DDI = json.load(open(ut.DD.replace("champion.json", "item.json")))["data"]
RANGED_ONLY = {int(k) for k, v in DDI.items() if v.get("plaintext", "").startswith("Ranged attacks")}
RANGE = {k: v["stats"]["attackrange"] for k, v in json.load(open(ut.DD))["data"].items()}
melee = lambda champ: RANGE.get(champ.replace(" ", "").replace("'", ""), 550) <= 325
fits = lambda champ, x: not (melee(champ) and x % 100000 % 10000 in RANGED_ONLY)


def leads(rows):
    """The sweep rows worth a recheck, per (augment, champion key): the best PER_PAIR at the earliest decision."""
    by = defaultdict(list)
    for r in rows: by[(r["aug"], r["item"])].append(r)
    contra = set()
    for (a, i), rs in by.items():
        d = sum(r["with"] - r["none"] for r in rs) / len(rs)
        v = SHIFT.get(str(a), {}).get(str(i))
        z = v[4] if v and v[2] >= 50 else None
        if z is not None and abs(z) >= 2 and abs(d) >= 1 and (z > 0) != (d > 0): contra.add((a, i))
    have = {(int(a), c) for a, v in EXISTING["augments"].items() for c in v}
    pick = defaultdict(list)
    for r in rows:
        c, sh = key(r["champ"]), r["with"] - r["none"]
        if (r["aug"], c) in have or r["aug"] in ro.ELSEWHERE or (r["aug"], r["item"]) in contra or r["aug"] not in ro.AKEY: continue
        if sh >= SHIFT_MIN and sh >= r["none"] and r["with"] >= (RARE_MIN if r.get("opened") else WITH_MIN) and fits(r["champ"], r["item"]):
            pick[(r["aug"], c)].append(r)
    out = []
    for (a, c), rs in pick.items():
        s = min(r["slot"] for r in rs)
        out += sorted((r for r in rs if r["slot"] == s), key=lambda r: -r["with"])[:PER_PAIR]
    return out


def job(r):
    a, c = r["aug"], key(r["champ"])
    cid, name = ro.CHAMP[c]
    boots, path = ro.path_of(cid)
    s, aug, x = r["slot"], ro.AKEY[a], r["item"]
    row = {"aug": a, "champ": c, "item": x, "slot": s, "vs": r["vs"], "rare": bool(r.get("opened")), "dps_none": r["none"], "dps_with": r["with"]}
    if s - 1 >= len(path) or path[s - 1] != r["vs"] or x not in ut.KEY: return {**row, "skip": "path differs"}
    base, vs, steps = boots + path[: s - 1], r["vs"], []
    while s <= 5:
        st = ut.STATE[s]
        n, ns = ut.rel2(name, base, x, vs, st, None, both=True)
        w, ws = ut.rel2(name, base, x, vs, st, aug, both=True)
        if n is None or w is None: return {**row, "skip": "run failed", "steps": steps}
        need = ut.need(max(ns, ws))
        step = {"slot": s, "vs": vs, "none": n, "with": w, "shift": round(w - n, 2), "need": need, "later": []}
        steps.append(step)
        if not passes(step, row["rare"]): break
        best = None
        later = [ro.FINISHED.get(y, y) for y in path if y not in base]
        for y in later:
            if y in base or y in (x, vs) or ro.clash(y, base) or y not in ut.KEY: continue
            d, se = ut.rel2(name, base, x, y, st, aug, both=True)
            step["later"].append([y, d, se])
            if d is not None and d <= -ut.need(se) and (best is None or d < best[1]): best = (y, d)
        if best is None: break
        step["beaten_by"] = best[0]
        base = base + [best[0]]
        rest = [y for y in path if y not in base and y != x]
        if not rest: break
        vs, s = rest[0], s + 1
    row["steps"] = steps
    return row


# tear items are listed by their unfinished form in the holders' data
TEAR = {3042: 3004, 3040: 3003, 3121: 3119}


def holders(a, i):
    """What the augment's real holders say (augment-item-shift.json, 50+ holders): "agree" when they build the item more
    (build lift z >= 2), "against" when less (z <= -2), "flat" in between, None without enough holders. Where 50+ holders
    don't build it more, the simulator's opening is left out: real games already answer it."""
    b = i % 100000 % 10000 if i >= 100000 else i
    v = SHIFT.get(str(a), {}).get(str(TEAR.get(b, b)))
    if not v or v[2] < 50: return None
    return "agree" if v[4] >= 2 else "against" if v[4] <= -2 else "flat"


def kept(r):
    """The first decision where the opening passes and no later path item beats it (the job stops at a failing one)."""
    for st in r.get("steps") or []:
        if not passes(st, r["rare"]): return None
        if "beaten_by" not in st: return {"slot": st["slot"], "vs": st["vs"], "none": st["none"], "with": st["with"], "shift": st["shift"]}
    return None


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(HERE, "wide_opens.jsonl")
    if "--reuse" in sys.argv:
        rows = [json.loads(l) for l in open(out) if l.strip()]
    else:
        todo = sorted(leads([json.loads(l) for l in (gzip.open(sys.argv[1], "rt") if sys.argv[1].endswith(".gz") else open(sys.argv[1])) if l.strip()]), key=lambda r: (r["champ"], r["aug"], r["slot"], r["item"]))
        if "--shard" in sys.argv:
            k, n = map(int, sys.argv[sys.argv.index("--shard") + 1].split("/"))
            todo = todo[k::n]
        # resume: leads already rechecked (an earlier run, or shards that finished first) are kept, not rerun
        rows = [json.loads(l) for l in open(out) if l.strip()] if os.path.exists(out) and "--fresh" not in sys.argv else []
        done = {(r["aug"], r["champ"], r["item"], r["slot"]) for r in rows}
        todo = [r for r in todo if (r["aug"], key(r["champ"]), r["item"], r["slot"]) not in done]
        print(f"{len(todo)} leads to recheck ({len(rows)} done before)", file=sys.stderr, flush=True)
        with open(out, "a" if rows else "w") as fh, Pool(procs) as p:
            for i, r in enumerate(p.imap_unordered(job, todo)):
                rows.append(r); fh.write(json.dumps(r) + "\n"); fh.flush()
                if i % 50 == 0: print(f"{i + 1}/{len(todo)}", file=sys.stderr, flush=True)
        if "--shard" in sys.argv: sys.exit(0)
    ent = defaultdict(dict)
    keep = [(r, kept(r)) for r in rows if not r.get("skip")]
    for r, k in sorted(((r, k) for r, k in keep if k), key=lambda x: (x[1]["slot"], -x[1]["with"])):
        if r["item"] % 10000 == ro.ESSENCE_REAVER and r["champ"] in ro.MAGES: continue
        h = holders(r["aug"], r["item"])
        if h in ("flat", "against"): continue
        # without holders the simulator is the only evidence, and an item it already prefers without the augment (that
        # the champion's players don't build) is its known overrating of rare items: the augment must turn a tie or loss
        # into the win (Corki's Trinity Force led by 4 without any augment and "opened" with Tank It Or Leave It)
        if h is None and k["none"] > NO_HOLDER_LEAD: continue
        if r["champ"] not in ent[str(r["aug"])]:
            ent[str(r["aug"])][r["champ"]] = {"slot": k["slot"], "item": r["item"], "vs": k["vs"], "gain": k["with"],
                                              "none": k["none"], "shift": k["shift"], "alts": [], "projected": True}
    json.dump({"about": "Items any held augment opens, from the wide sweep (wide_opens.py; simulator, estimated, projected): the "
               "augment's own gain clears the noise bar and the item's whole lead without it, in five-enemy fights scored by the "
               "role's fitted weights, and no item the path buys later beats it there.", "entries": ent},
              open(os.path.join(HERE, "wide_opens.json"), "w"), indent=0, sort_keys=True)
    if "--write" in sys.argv:  # add them to augment-opens.json, never over an entry it already has
        for a, v in ent.items():
            for c, o in v.items(): EXISTING["augments"].setdefault(a, {}).setdefault(c, o)
        json.dump(EXISTING, open(ro.OPENS, "w"), indent=0, sort_keys=True)
    print(f"{sum(len(v) for v in ent.values())} entries over {len(ent)} augments from {len(rows)} rechecks", file=sys.stderr)
