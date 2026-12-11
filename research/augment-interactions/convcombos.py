"""Every combination of stat-converter augments in a champion's live pool, with the best build for each (Nico
2026-12-06: "A lot of the build changing augments will stem from stat conversions so try to look at all combinations of
them for each champ so build is ready in real games").

Converters: augments whose effect turns one stat into another or prices a stat by another (simulator/data/augments.json
keys *_to_*, *_per_*: ADAPt, escAPADe, Eureka, Jeweled Gauntlet, Purist - Caster, No Mana No Problem, Big Shot, Gift of
the Drowned, Lich Brain, Mind to Matter, Tickle Monster, Tap Dancer, Warlock Juicebox, Zealot, Circle of Death) plus the
ones the engine already treats as converters (augment-converters.json: Ethereal Weapon, Double Tap, Juiced) and
Marksmage and Overflow. Only those in the champion's live Mayhem pool with a simulator model; ADAPt and escAPADe never
together (they cancel; augmentConflicts).

Per champion, sets of 1..MAX converters (default 2: three converters in one game are rare), smallest first:
  - singles: a greedy item search (combo.search: every modeled legendary at each decision 1..6, five-enemy fights at that
    decision's level, the role's fitted weights, the usual item kept unless another clears the simNoise bar);
  - a larger set S first tries the builds its subsets found, holding S. It gets its own search only when those builds
    disagree, or S's synergy on the best of them (its log score minus its augments' single scores) is 2 points or more
    either way: otherwise the subsets' build stands. A set's search only tries the items that came within the top 4 at
    some decision for one of its singles (plus the usual path). Searches screen on one seed and confirm the top 5 on two.
Each row: the build (6 legendaries in order, champion's usual boots first), its lead over the champion's usual path
holding the same set (seeds 7-10), the set's synergy, and whether it was searched. Projected (simulator); real holders of
converter pairs are too few to check per champion (archive), so these are labeled Projected wherever they are shown.
    python3 research/augment-interactions/convcombos.py --champ Varus [--max 3] [--out research/augment-interactions/convcombos/]
    python3 research/augment-interactions/convcombos.py --shard 3 --shards 20
"""
import itertools, json, math, os, sys, time
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

ut = cb.ut
CONVERTERS = ["adapt", "escapade", "eureka", "jeweled_gauntlet", "purist_caster", "no_mana_no_problem", "big_shot",
              "gift_of_the_drowned", "lich_brain", "mind_to_matter", "tickle_monster", "tap_dancer", "warlock_juicebox",
              "zealot", "circle_of_death", "ethereal_weapon", "double_tap", "juiced", "marksmage", "overflow"]
EXCLUSIVE = [{"adapt", "escapade"}]
SYN_BAR = 2.0


def lg(x):
    return 100 * math.log(max(1e-6, 1 + x / 100))


def fast_search(champ, boots, usual, augs, pool, restrict=None, seeds=(7,), confirm=(7, 8)):
    """combo.search with fewer seeds (screen 1, confirm the top 5 on 2); returns (build, items seen near the top)."""
    old = cb.SCREEN, cb.SEEDS
    cb.SCREEN, cb.SEEDS = list(seeds), list(confirm)
    try:
        build, steps = cb.search(champ, boots, usual, augs, pool, restrict)
        return build, {t["item"] for st in steps for t in st["top"]} | set(build)
    finally:
        cb.SCREEN, cb.SEEDS = old


def run(champ, mx, pool):
    c = cb.CHAMPS[champ.lower()]
    cname, cid = c["id"], c["key"]
    convs = [k for k in CONVERTERS if k in (c.get("augments") or []) and cb.AUGK.get(k, {}).get("modeled")]
    boots, usual, _ = cb.usual_path(cid)
    st = ut.STATE[6]
    seeds = cb.SEEDS

    cache = {}
    def summaries(items, augs):
        jobs = [(cname, boots + list(items), st, augs, sd) for sd in seeds if (tuple(items), augs, sd) not in cache]
        for j, r in zip(jobs, pool.map(cb.summ, jobs)): cache[(tuple(j[1][len(boots):]), augs, j[4])] = r
        return [cache[(tuple(items), augs, sd)] for sd in seeds]

    def lead(a_items, b_items, augs):
        return cb.lead(summaries(a_items, augs), summaries(b_items, augs), cname)

    # Sets search only among the items that came near the top for any single converter (its top 4 at each decision):
    # a full search per set (~100 items x 6 decisions) took >17 min for Varus's pairs.
    best, rows, single, shortlist = {}, [], {}, set(usual)
    t0 = time.time()
    for size in range(1, mx + 1):
        for S in itertools.combinations(convs, size):
            s = frozenset(S)
            if any(e <= s for e in EXCLUSIVE): continue
            augs = ",".join(sorted(s))
            searched, syn = False, None
            if size == 1:
                build, near = fast_search(cname, boots, usual, augs, pool)
                shortlist |= near
                searched = True
            else:
                subs = [best[s - {x}] for x in s if (s - {x}) in best]
                if not subs: continue
                cands = []
                for b in subs:
                    if b not in cands: cands.append(b)
                scored = sorted(((lead(usual, b, augs)[0] or -999, b) for b in cands), key=lambda t: -t[0])
                top_lead, top = scored[0]
                syn = lg(top_lead) - sum(lg(single[x][1]) for x in s if x in single)  # vs singles on their own builds
                if len(cands) > 1 or abs(syn) >= SYN_BAR:
                    found, _ = fast_search(cname, boots, usual, augs, pool, restrict=shortlist)
                    searched = True
                    l2 = lead(top, found, augs)
                    build = found if l2[0] is not None and l2[0] >= ut.need(l2[1]) else top
                else:
                    build = top
            best[s] = tuple(build)
            l = lead(usual, build, augs)
            if size == 1: single[S[0]] = (tuple(build), l[0] or 0.0)
            rows.append({"augs": sorted(s), "ids": sorted(cb.AUGK[k]["id"] for k in s), "build": [int(i) for i in build],
                         "names": [cb.nm(i) for i in build], "lead_vs_usual": l[0], "se": l[1],
                         "synergy": None if syn is None else round(syn, 1), "searched": searched})
    return {"champ": cname, "id": cid, "converters": convs, "boots": boots, "usual": usual, "rows": rows,
            "shortlist": sorted(int(i) for i in shortlist), "seconds": round(time.time() - t0), "projected": True}


def main():
    a = sys.argv
    mx = int(a[a.index("--max") + 1]) if "--max" in a else 2
    out = a[a.index("--out") + 1] if "--out" in a else os.path.join(cb.HERE, "convcombos")
    os.makedirs(out, exist_ok=True)
    if "--champ" in a:
        champs = a[a.index("--champ") + 1].split(",")
    else:
        sh, n = int(a[a.index("--shard") + 1]), int(a[a.index("--shards") + 1])
        champs = sorted(c["id"] for c in cb.LIST["champions"])[sh::n]
    with Pool(os.cpu_count() or 4) as pool:
        for ch in champs:
            p = os.path.join(out, f"{ch}.json")
            if os.path.exists(p) and "--force" not in a: continue
            try:
                r = run(ch, mx, pool)
            except Exception as e:  # one champion's failure doesn't stop the shard
                print(ch, "failed:", e, flush=True)
                continue
            json.dump(r, open(p, "w"), indent=1)
            print(ch, len(r["converters"]), "converters,", len(r["rows"]), "sets,", sum(x["searched"] for x in r["rows"]), "searched,", r["seconds"], "s", flush=True)


if __name__ == "__main__":
    main()
