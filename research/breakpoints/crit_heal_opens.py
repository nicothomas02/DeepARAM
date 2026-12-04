"""Which item Critical Healing opens, and from which decision (Nico 2026-12-04, Karma: "Rite of ruin on karma was for
critical healing"; his verdict: make it a general rule). Critical Healing lets heals and shields crit, so crit chance
becomes heal and shield power for whoever holds it. opens_rule.py finds opened items by damage per second only, which
misses this.

For every champion whose Mayhem pool has Critical Healing, at each legendary decision (2nd-5th item) of the app's own
planned path (plan_paths.ts: no augment, nothing bought), every crit legendary the augment's real holders build more
(augment-item-shift.json: build lift z >= 2, 50+ holders, 10+ of them building it) is compared with the planned item, without and with the
augment, in five-enemy fights scored by the role's fitted weights (upgrade_timing.py, UT_SCORE=role, 4 seeds x 300
trials). An item bought for its support job (simulator role "support": Ardent Censer, Moonstone Renewer...) is judged
on the support weights, whoever holds it (Karma is a mage in the simulator but her path is enchanter items).

The simulator already has Rite of Ruin ahead of enchanter items WITHOUT the augment (its shield passive counts in full,
the enchanter items' ally buffs don't: research memory "enchanter items +5-8 pts real"), while real players don't build
it there. So the usual "flip" (clear loss without, clear win with) never shows. Instead the augment's own effect must
carry it: the item opens at the first decision where
    with >= need,  shift = with - none >= need,  and shift >= none
need = upgrade_timing.need (1 pt or twice the seed noise). The last condition holds even if ALL of the simulator's lead
without the augment is bias. Entries go to web/src/data/augment-opens.json under the augment's id (opens_rule.py and
recheck_opens.py keep them), where augmentOpens puts the item in the planned item's place, or swaps the two when the
path already lists it later.
    cd web && npx vite-node --config vitest.config.ts ../research/breakpoints/plan_paths.ts /tmp/paths.json
    SIM=/path/to/mayhem_sim python3 research/breakpoints/crit_heal_opens.py /tmp/paths.json [--procs 8] [--reuse]
        -> research/breakpoints/crit_heal_opens.jsonl (every comparison) and crit_heal_opens.json (the entries)
Estimated (simulator).
"""
import json, os, re, sys
from multiprocessing import Pool
os.environ["UT_SCORE"] = "role"
import upgrade_timing as ut

HERE = os.path.dirname(os.path.abspath(__file__))
AUG, AUG_ID = "critical_healing", 1118
PATHS = json.load(open(sys.argv[1]))
ITEMS = json.load(open(os.path.join(ut.ROOT, "simulator/data/items.json")))["items"]
SHIFT = json.load(open(os.path.join(ut.ROOT, "web/src/data/augment-item-shift.json")))["pairs"].get(str(AUG_ID), {})
crit = lambda v: v.get("slot") == "legendary" and (v.get("stats") or {}).get("crit") and v["id"] in ut.KEY
# crit legendaries the augment's holders build more (lift z >= 2, 50+ holders), by Mayhem or base id
CANDS = sorted({v["id"] for v in ITEMS.values() if crit(v) and (lambda s: s and s[2] >= 50 and s[3] >= 10 and s[4] >= 2)(SHIFT.get(str(v["id"] % 100000 % 10000 if v["id"] >= 100000 else v["id"])))})
BOOTS = {v["id"] for v in ITEMS.values() if v.get("slot") == "boots"}
key = lambda n: re.sub("[^a-z]", "", n.lower())
POOL = {key(ut.names[int(c)]) for c, v in ut.POOL.items() if "critical_healing" in v and int(c) in ut.names}
# kitFit's ranged-only items (shop summary "Ranged attacks...": Runaan's Hurricane) never go to a melee champion (Data
# Dragon base attack range 325 or less), as the engine's kitFit rule
DDI = json.load(open(ut.DD.replace("champion.json", "item.json")))["data"]
RANGED_ONLY = {int(k) for k, v in DDI.items() if v.get("plaintext", "").startswith("Ranged attacks")}
RANGE = {k: v["stats"]["attackrange"] for k, v in json.load(open(ut.DD))["data"].items()}
melee = lambda champ: RANGE.get(champ.replace(" ", "").replace("'", ""), 550) <= 325
fits = lambda champ, x: not (melee(champ) and x % 100000 % 10000 in RANGED_ONLY)
sim_id = lambda i: i if i in ut.KEY else 120000 + i if 120000 + i in ut.KEY else None


def job(champ):
    path = [sim_id(i) for i in PATHS[champ]]
    if any(i is None for i in path): return [{"champ": champ, "skip": "unmodeled item", "path": PATHS[champ]}]
    boots = [i for i in path if i in BOOTS][:1]
    legs = [i for i in path if i not in BOOTS]
    own_role = ut.CROLE.get(champ.lower())
    rows = []
    for s in range(2, min(5, len(legs)) + 1):
        y, base = legs[s - 1], boots + legs[: s - 1]
        ut.CROLE[champ.lower()] = "support" if "support" in ut.ROLE.get(y, set()) else own_role
        for x in CANDS:
            if x in path or not fits(champ, x): continue
            n, ns = ut.rel2(champ, base, x, y, ut.STATE[s], None, both=True)
            w, ws = ut.rel2(champ, base, x, y, ut.STATE[s], AUG, both=True)
            if n is None or w is None: continue
            need = ut.need(max(ns, ws))
            rows.append({"champ": champ, "slot": s, "item": x, "vs": y, "scored_as": ut.CROLE[champ.lower()], "none": n, "with": w,
                         "shift": round(w - n, 2), "need": need, "opens": w >= need and w - n >= need and w - n >= n})
    ut.CROLE[champ.lower()] = own_role
    return rows


if __name__ == "__main__":
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    champs = sorted(c for c in PATHS if key(c) in POOL)
    rows = []
    if "--reuse" in sys.argv:  # re-apply the choice to the last run's rows
        rows = [r for r in map(json.loads, open(os.path.join(HERE, "crit_heal_opens.jsonl"))) if "item" not in r or fits(r["champ"], r["item"])]
    else:
        with open(os.path.join(HERE, "crit_heal_opens.jsonl"), "w") as fh, Pool(procs) as p:
            for rs in p.imap_unordered(job, champs):
                for r in rs: rows.append(r); fh.write(json.dumps(r) + "\n")
    out = {}
    for c in champs:
        ok = sorted((r for r in rows if r["champ"] == c and r.get("opens")), key=lambda r: (r["slot"], -r["with"]))
        if ok:
            r = ok[0]
            out[key(c)] = {"slot": r["slot"], "item": r["item"], "vs": r["vs"], "gain": r["with"], "alts": [], "none": r["none"], "shift": r["shift"]}
    json.dump({"about": "Critical Healing's opened item per champion (crit_heal_opens.py; simulator, estimated): the first "
               "decision where the augment's own gain clears the noise bar and the whole lead the item has without it.",
               "augment": AUG_ID, "candidates": CANDS, "entries": out}, open(os.path.join(HERE, "crit_heal_opens.json"), "w"), indent=0, sort_keys=True)
    print(f"{len(out)} of {len(champs)} champions: " + ", ".join(f"{c} {v['item']}@{v['slot']}" for c, v in out.items()), file=sys.stderr)
