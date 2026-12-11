"""Every legendary at every decision, holding a set of augments, on many champions at once: the test for Nico's item
lists (2026-12-06, ADAPt: "Items with lifesteal and/or ad scaling in passive probably won't work well because of
conversion... Muramana universally one of best... Cyclosword might be strong universal pick", escAPADe next).

For each champion (default: every champion whose live pool has the first augment of --augs), at each legendary decision
1..6 on its usual path (data/cn/builds, as research/breakpoints/upgrade_timing.py: the decision's level and enemy
stats, five-enemy fights, the role's fitted weights), every modeled legendary that doesn't clash with what's already
bought replaces the planned item; its lead over the planned item is measured holding the augments and without them.
One seed while screening (one 600-trial seed swings ~0.7 pts at the median); --confirm ITEMS reruns those items on
seeds 7-10. Per item and champion: best decision, lead with and without the augments, and its rank among all items there.
    python3 research/augment-interactions/item_pass.py --augs adapt [--champs Karthus,TahmKench] [--out item_pass_adapt.json]
Estimated (simulator).
"""
import json, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

ut = cb.ut


def champ_pass(cname, cid, augs, pool, seeds):
    boots, usual, _ = cb.usual_path(cid)
    out = {}
    for s, st in ut.STATE.items():
        if s - 1 >= len(usual): break
        base, ref = boots + usual[: s - 1], usual[s - 1]
        cands = [i["id"] for i in cb.LEG if i["id"] not in usual[: s - 1] and not any(cb.clash(i["id"], c) for c in base)]
        jobs = [(cname, base + [x], st, a, sd) for a in (augs, None) for x in [ref] + cands for sd in seeds]
        res = pool.map(cb.summ, jobs)
        by = {}
        for (c, items, _, a, sd), r in zip(jobs, res): by.setdefault((a, items[-1]), []).append(r)
        for a in (augs, None):
            leads = {x: cb.lead(by[(a, ref)], by[(a, x)], cname) for x in cands}
            ranked = sorted(leads, key=lambda x: -(leads[x][0] if leads[x][0] is not None else -999))
            for r, x in enumerate(ranked, 1):
                row = out.setdefault(str(x), {})
                row.setdefault("with" if a else "without", {})[s] = {"lead": leads[x][0], "se": leads[x][1], "rank": r, "of": len(ranked), "vs": ref}
    res = {}
    for x, row in out.items():
        w, n = row.get("with", {}), row.get("without", {})
        if not w: continue
        bs = max(w, key=lambda s: w[s]["lead"] if w[s]["lead"] is not None else -999)
        res[x] = {"name": cb.nm(int(x)), "best_slot": bs, "lead": w[bs]["lead"], "rank": w[bs]["rank"], "of": w[bs]["of"],
                  "vs": cb.nm(w[bs]["vs"]), "lead_without": (n.get(bs) or {}).get("lead"), "slots": {s: [v["lead"], v["rank"]] for s, v in w.items()}}
    return {"champ": cname, "usual": [cb.nm(i) for i in boots + usual], "items": res}


def main():
    a = sys.argv
    keys = [cb.resolve_aug(x) for x in a[a.index("--augs") + 1].split(",")]
    augs = ",".join(keys)
    if "--champs" in a:
        champs = [cb.CHAMPS[x.lower()] for x in a[a.index("--champs") + 1].split(",")]
    else:
        champs = [c for c in cb.LIST["champions"] if keys[0] in (c.get("augments") or [])]
    seeds = [7] if "--confirm" not in a else cb.SEEDS
    out = a[a.index("--out") + 1] if "--out" in a else os.path.join(cb.HERE, f"item_pass_{'_'.join(keys)}.json")
    done = json.load(open(out)) if os.path.exists(out) and "--force" not in a else {}
    with Pool(os.cpu_count() or 4) as pool:
        for c in champs:
            if c["id"] in done: continue
            try:
                done[c["id"]] = champ_pass(c["id"], c["key"], augs, pool, seeds)
            except Exception as e:
                print(c["id"], "failed", e, flush=True); continue
            json.dump(done, open(out, "w"))
            print(c["id"], flush=True)


if __name__ == "__main__":
    main()
