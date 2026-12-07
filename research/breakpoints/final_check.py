"""Every augment-opens.json entry, re-checked at its own decision with the 2026-12-06 evening scorer (upgrade_timing.py:
no credit for doing less; your own healing and shield soak counted as health against damage taken), plus the opportunity
cost Nico asked for ("for overflow ryze, why malignance over any other mana [item] like blackfire/luden?"): the opened
item, with the augment, must not lose clearly to any of the champion's own build items of the same damage type (or a
damage-free one, for a damage-free opened item) that it doesn't already hold or clash with.

Each family keeps its own bar: plain entries a clear loss without the augment and a clear win with it (recheck_opens.py),
Critical Healing and the pull search's entries the augment's own gain >= the noise bar and >= the item's lead without it
(crit_heal_opens.py, wide_opens.py --pull), the wide sweep's projected entries wide_opens.passes. An entry whose
champion's path no longer plans the compared item at that decision ("path differs") is left as it is (data drift).
Nico's own verdicts win: NICO_DROP below, recheck_opens.NICO_KEEP.

    UT_SCORE=role python3 research/breakpoints/final_check.py [--procs N] [--shard k/n] [--out rows.jsonl]
    python3 research/breakpoints/final_check.py --write rows.jsonl [more.jsonl ...]   (apply to augment-opens.json)
"""
import json, os, re, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import upgrade_timing as ut
import recheck_opens as ro
import wide_opens as wo

CRIT_HEAL = 1118
# Nico 2026-12-06: "Spirit visage might be ok as late item on mages when against all ap and mr is needed, but need to
# evaluate if healing is worth on them over damage": Ravenous Bind's Spirit Visage leaves mages' paths (the counter rules
# still name it against magic damage)
NICO_DROP = [(2077, 3065, "mage")]
ROLE = {ro.key(c["id"]): c.get("role") for c in json.load(open(os.path.join(ut.ROOT, "simulator/data/champions.json")))["champions"]}
dtype = lambda i: "ap" if ut.ROLE.get(i, set()) & ut.AP else "ad" if ut.ROLE.get(i, set()) & ut.AD else ""


def bar(fam, st):
    n, w, need = st["none"], st["with"], st["need"]
    if fam == "plain": return n <= -need and w >= need
    if fam in ("pull", "crit"): return w >= need and w - n >= need and w - n >= n
    return wo.passes(st, False)


def job(e):
    a, c, o = e
    fam = "crit" if int(a) == CRIT_HEAL else "pull" if o.get("pull") else "wide" if o.get("projected") else "plain"
    row = {"aug": a, "champ": c, "item": o["item"], "slot": o["slot"], "vs": o["vs"], "fam": fam}
    if c not in ro.CHAMP or int(a) not in ro.AKEY: return {**row, "skip": "unknown"}
    cid, name = ro.CHAMP[c]
    boots, path = ro.path_of(cid)
    s, x, vs, aug = o["slot"], o["item"], o["vs"], ro.AKEY[int(a)]
    if s - 1 >= len(path) or ro.FINISHED.get(path[s - 1], path[s - 1]) != ro.FINISHED.get(vs, vs) or x not in ut.KEY or vs not in ut.KEY:
        return {**row, "skip": "path differs"}
    base, st = boots + path[: s - 1], ut.STATE[s]
    (n, ns), (w, ws) = ut.rel2(name, base, x, vs, st), ut.rel2(name, base, x, vs, st, aug)
    if n is None or w is None: return {**row, "skip": "run failed"}
    step = {"none": n, "with": w, "need": ut.need(max(ns, ws)), "shift": round(w - n, 2)}
    row.update(step, ok=bar(fam, step), beaten=[])
    if not row["ok"]: return row
    # opportunity cost: the champion's own items of the opened item's type, two seeds to screen, all four to confirm
    t = dtype(x)
    for y in ro.own_items(cid) + [ro.FINISHED.get(p, p) for p in path]:
        if y in base or y in (x, vs) or y not in ut.KEY or dtype(y) != t or y in [b[0] for b in row["beaten"]]: continue
        if ro.clash(y, base): continue
        keep = ut.SEEDS[:]
        ut.SEEDS[:] = keep[:2]
        d, se = ut.rel2(name, base, x, y, st, aug, both=True)
        ut.SEEDS[:] = keep
        if d is None or d > -ut.need(se): continue
        d, se = ut.rel2(name, base, x, y, st, aug, both=True)
        if d is not None and d <= -ut.need(se): row["beaten"].append([y, d, se])
    row["ok"] = not row["beaten"]
    return row


def write(files):
    rows = [json.loads(l) for f in files for l in open(f) if l.strip()]
    data = json.load(open(ro.OPENS)); A = data["augments"]
    stat = {}
    def bump(k): stat[k] = stat.get(k, 0) + 1
    for r in rows:
        o = A.get(str(r["aug"]), {}).get(r["champ"])
        if o is None or o["item"] != r["item"]: continue
        if (ro.AKEY.get(int(r["aug"])), r["champ"]) in ro.NICO_KEEP or o.get("nico"): bump("nico kept"); continue
        if r.get("skip"): bump(f"unchanged ({r['skip']})"); continue
        if r["ok"]: o["gain"] = r["with"]; bump(f"{r['fam']} kept"); continue
        del A[str(r["aug"])][r["champ"]]; bump(f"{r['fam']} dropped" + (" (beaten by an own item)" if r["beaten"] else ""))
    for a, i, role in NICO_DROP:
        for c in [c for c, o in A.get(str(a), {}).items() if o["item"] == i and ROLE.get(c) == role]: del A[str(a)][c]; bump("Nico's verdict dropped")
    for a in [a for a, v in A.items() if not v]: del A[a]
    json.dump(data, open(ro.OPENS, "w"), indent=0, sort_keys=True)
    print(stat, "->", sum(len(v) for v in A.values()), "entries over", len(A), "augments")


if __name__ == "__main__":
    if "--write" in sys.argv: write(sys.argv[sys.argv.index("--write") + 1:]); sys.exit()
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(ro.HERE, "final_check.jsonl")
    entries = sorted((a, c, o) for a, v in json.load(open(ro.OPENS))["augments"].items() for c, o in v.items())
    if "--shard" in sys.argv:
        k, n = map(int, sys.argv[sys.argv.index("--shard") + 1].split("/")); entries = entries[k::n]
    with open(out, "w") as fh, Pool(procs) as p:
        for i, r in enumerate(p.imap_unordered(job, entries)):
            fh.write(json.dumps(r) + "\n"); fh.flush()
            if i % 25 == 0: print(f"{i + 1}/{len(entries)}", file=sys.stderr, flush=True)
