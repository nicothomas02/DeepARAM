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

--pull (Nico 2026-12-06, Heavy Hitter Irelia -> Heartsteel: "automatically find builds that change from augments ...
find as many as we can rather than me having to report back after games"): a second lead source. The sweep above only
tries items of the champion's damage type, scored by damage per second, so a Health item an augment scales with
(Heavy Hitter, Sap Magic, Lich Brain...) is never tried. Here the leads are what real holders build: every augment/item
pair whose 50+ holders build the item far more than other players (augment-item-shift.json build lift z >= 3), for
every champion with the augment in its pool and the item off its usual path (any item without a damage type, or one of
the champion's own type; melee never gets a ranged-only item). Each lead is screened at one seed at decisions 2-5
(role-scored five-enemy fights), and from the first decision where it looks like a win the full job above replays it
(4 seeds, opportunity cost of later path items). Since real holders already back the pair, the keep bar is the plain
noise bar (with >= need, shift >= need) plus the same "the augment's own gain is at least the item's whole lead without
it" (shift >= none), so an item the simulator already prefers without the augment isn't credited to it. Rows carry
"pull": true; entries go to pull_opens.json (and with --write into augment-opens.json, never over an existing entry).
    SIM=... python3 research/breakpoints/wide_opens.py --pull [--shard K/N] [--procs 4] [--out rows.jsonl] [--reuse] [--write]
--existing (2026-12-06) replays the wide sweep's projected entries already in augment-opens.json (from wide_opens.jsonl's
rows) with the current scorer: upgrade_timing.py's role score now takes each change against the calibration's floor and
caps it, where a plain relative change had blown up near-zero healing (Ahri + Upgrade Sheen 776). With --write those
entries are replaced by the survivors (moved decisions included); the others are left out.
    SIM=... python3 research/breakpoints/wide_opens.py --existing [--shard K/N] [--procs 4] [--out rows.jsonl] [--reuse] [--write]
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


def passes(st, rare, pull=False):
    if pull:  # real holders back the pair: the plain noise bar, and the augment's own gain covers the item's lead without it
        return st["with"] >= st["need"] and st["shift"] >= st["need"] and st["shift"] >= st["none"]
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
    if r.get("pull"): row.update(pull=True, screen=r.get("screen"))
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
        if not passes(step, row["rare"], row.get("pull", False)): break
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


PULL_Z, PULL_HOLDERS = 3.0, 50  # a pair real holders clearly follow
SCREEN_WITH, SCREEN_SHIFT = 2.0, 1.0  # one-seed screen: a lead worth the full 4-seed replay


def pull_leads():
    """Every (augment, champion, item) real holders' build pull suggests, off the champion's usual path (see --pull)."""
    have = {(int(a), c) for a, v in EXISTING["augments"].items() for c in v}
    pairs = [(int(a), int(i)) for a, d in SHIFT.items() for i, v in d.items() if v[2] >= PULL_HOLDERS and v[4] >= PULL_Z and v[0] > 0]
    out = []
    for cid_s, pool in sorted(ut.POOL.items(), key=lambda kv: int(kv[0])):
        cid = int(cid_s); name = ut.names.get(cid)
        if not name or not os.path.exists(os.path.join(ut.ROOT, "data/cn/builds", f"{cid}.json")): continue
        c = key(name)
        boots, path = ro.path_of(cid)
        if len(path) < 5: continue
        want = ut.AP if any(ut.ROLE.get(i, set()) & ut.AP for i in path[:3]) else ut.AD
        for a, i in pairs:
            k = ro.AKEY.get(a)
            if not k or k not in pool or a in ro.ELSEWHERE or (a, c) in have: continue
            if not (ut.AUGS[k].get("effects") or ut.AUGS[k].get("stats")): continue  # no effect in the simulator
            x = ro.FINISHED.get(i, i)
            if x not in ut.KEY or x in path[:5] or x in boots or not fits(name, x): continue
            r = ut.ROLE.get(x, set())
            if r & ut.DMG and not r & want: continue  # a damage item of the other type
            out.append({"aug": a, "champ": name, "item": x, "pull": True})
    return out


def screen(r):
    """One seed at decisions 2-5 against the planned item there; the first decision that looks like a win (or None)."""
    cid, name = ro.CHAMP[key(r["champ"])]
    boots, path = ro.path_of(cid)
    aug, x, seen = ro.AKEY[r["aug"]], r["item"], []
    keep = ut.SEEDS[:]
    ut.SEEDS[:] = keep[:1]
    try:
        for s in range(2, 6):
            vs = path[s - 1]
            if vs == x or ro.clash(x, boots + path[: s - 1]) or vs not in ut.KEY: continue
            st = ut.STATE[s]
            n = ut.rel2(name, boots + path[: s - 1], x, vs, st, None, both=True)[0]
            w = ut.rel2(name, boots + path[: s - 1], x, vs, st, aug, both=True)[0]
            if n is None or w is None: continue
            seen.append([s, n, w])
            if w >= SCREEN_WITH and w - n >= SCREEN_SHIFT and w - n >= n - 1:
                return {**r, "slot": s, "vs": vs, "none": n, "with": w, "screen": seen}
    finally:
        ut.SEEDS[:] = keep
    return {**r, "screen": seen, "skip": "screen"}


def pull_job(r):
    sc = screen(r)
    return sc if sc.get("skip") else job(sc)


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
        if not passes(st, r["rare"], r.get("pull", False)): return None
        if "beaten_by" not in st: return {"slot": st["slot"], "vs": st["vs"], "none": st["none"], "with": st["with"], "shift": st["shift"]}
    return None


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(HERE, "wide_opens.jsonl")
    pull = "--pull" in sys.argv
    existing = "--existing" in sys.argv
    if pull and "--out" not in sys.argv: out = os.path.join(HERE, "pull_opens.jsonl")
    if existing and "--out" not in sys.argv: out = os.path.join(HERE, "wide_existing.jsonl")
    # the wide sweep's projected entries now live (not the pull search's, which carry "pull")
    live = {(int(a), c, o["item"]) for a, v in EXISTING["augments"].items() for c, o in v.items() if o.get("projected") and not o.get("pull")}
    if "--reuse" in sys.argv:
        rows = [json.loads(l) for l in open(out) if l.strip()]
    elif existing:
        src = [json.loads(l) for l in open(os.path.join(HERE, "wide_opens.jsonl")) if l.strip()]
        todo = sorted(({"aug": r["aug"], "champ": r["champ"], "item": r["item"], "slot": r["slot"], "vs": r["vs"], "none": r["dps_none"],
                        "with": r["dps_with"], "opened": r["rare"]} for r in src if (r["aug"], key(r["champ"]), r["item"]) in live),
                      key=lambda r: (key(r["champ"]), r["aug"], r["item"]))
        if "--shard" in sys.argv:
            k, n = map(int, sys.argv[sys.argv.index("--shard") + 1].split("/"))
            todo = todo[k::n]
        rows = [json.loads(l) for l in open(out) if l.strip()] if os.path.exists(out) and "--fresh" not in sys.argv else []
        done = {(r["aug"], key(r["champ"]), r["item"]) for r in rows}
        todo = [r for r in todo if (r["aug"], key(r["champ"]), r["item"]) not in done]
        print(f"{len(todo)} live entries to replay ({len(rows)} done before)", file=sys.stderr, flush=True)
        with open(out, "a" if rows else "w") as fh, Pool(procs) as p:
            for i, r in enumerate(p.imap_unordered(job, todo)):
                rows.append(r); fh.write(json.dumps(r) + "\n"); fh.flush()
                if i % 25 == 0: print(f"{i + 1}/{len(todo)}", file=sys.stderr, flush=True)
        if "--shard" in sys.argv: sys.exit(0)
    elif pull:
        todo = sorted(pull_leads(), key=lambda r: (key(r["champ"]), r["aug"], r["item"]))
        if "--shard" in sys.argv:
            k, n = map(int, sys.argv[sys.argv.index("--shard") + 1].split("/"))
            todo = todo[k::n]
        rows = [json.loads(l) for l in open(out) if l.strip()] if os.path.exists(out) and "--fresh" not in sys.argv else []
        done = {(r["aug"], key(r["champ"]), r["item"]) for r in rows}
        todo = [r for r in todo if (r["aug"], key(r["champ"]), r["item"]) not in done]
        print(f"{len(todo)} pull leads ({len(rows)} done before)", file=sys.stderr, flush=True)
        with open(out, "a" if rows else "w") as fh, Pool(procs) as p:
            for i, r in enumerate(p.imap_unordered(pull_job, todo)):
                rows.append(r); fh.write(json.dumps(r) + "\n"); fh.flush()
                if i % 100 == 0: print(f"{i + 1}/{len(todo)}", file=sys.stderr, flush=True)
        if "--shard" in sys.argv: sys.exit(0)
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
    rows = [r for r in rows if bool(r.get("pull")) == pull]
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
                                              "none": k["none"], "shift": k["shift"], "alts": [], "projected": True,
                                              **({"pull": True} if pull else {})}
    json.dump({"about": "Items any held augment opens, from the wide sweep (wide_opens.py; simulator, estimated, projected): the "
               "augment's own gain clears the noise bar and the item's whole lead without it, in five-enemy fights scored by the "
               "role's fitted weights, and no item the path buys later beats it there.", "entries": ent},
              open(os.path.join(HERE, "pull_opens.json" if pull else "wide_existing.json" if existing else "wide_opens.json"), "w"),
              indent=0, sort_keys=True)
    if "--write" in sys.argv and existing:  # the live wide entries give way to their replay's survivors
        for a, v in list(EXISTING["augments"].items()):
            for c in [c for c, o in v.items() if (int(a), c, o["item"]) in live]: del v[c]
            if not v: del EXISTING["augments"][a]
    if "--write" in sys.argv:  # add them to augment-opens.json, never over an entry it already has
        for a, v in ent.items():
            for c, o in v.items(): EXISTING["augments"].setdefault(a, {}).setdefault(c, o)
        json.dump(EXISTING, open(ro.OPENS, "w"), indent=0, sort_keys=True)
    print(f"{sum(len(v) for v in ent.values())} entries over {len(ent)} augments from {len(rows)} rechecks", file=sys.stderr)
