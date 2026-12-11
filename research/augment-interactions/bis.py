"""Best-in-slot: 4 augments + 6 items per champion, as rare as the pool allows (Nico 2026-12-06: "potential best-in-slot
build for Yunara using 4 augments and all items for it. Can be as rare as possible as long as augment rounds aren't
completely 0% impossible"; "see if we can use data and simulator to narrow candidates ... strongest builds have synergies
between augments that are already strong, but ... a typically weak augment gets much stronger like Master of Duality and
Ethereal Weapon").

Narrowing instead of brute force (C(90,4) = 2.6M sets x an item search each):
  1. Singles: every modeled augment in the live pool on the champion's usual full build (seeds 7-8).
  2. ALL pairs on that build, one seed (cheap at a fixed build); pair synergy = log score of the pair minus its singles'.
     Kept: the best pairs by score AND the best by synergy, so a weak-alone augment that a partner lifts survives.
  3. Beam: kept pairs grown to triples, then quads, against every pool augment; best by score plus best by synergy.
  4. Items: combo.search (every modeled legendary at each of 6 decisions) for the top quads, then steps 1-3 again on
     the best new build (augments re-picked for the items), then items once more.
  5. Finalists rescored on seeds 7-10; compared with the usual build holding the 4 augments players pick most.
Odds: Monte Carlo of four augment rounds (each round's tier from the engine's TIER_ODDS.later, 3 cards + 1 reroll = 6
distinct draws from the pool at that tier, the set taken one per round). Estimated (ignores offer weights, headliners).
Everything is Projected (simulator); archive pairs listed where they exist.
    python3 research/augment-interactions/bis.py --champ Yunara [--json out.json]
"""
import itertools, json, math, os, random, sys, time
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
import setsearch as ss  # noqa: E402

ut = cb.ut
EXCL = [{"adapt", "escapade"}]
# Held (Nico 2026-12-04 hold rule: sim-only when real games lean against): Hellbent scores +120-170% in pairs but its
# 48 archive holders won 45.8% vs 51.5% expected (2026-12-06, flagged to the calibration thread).
HELD = {"hellbent"}
TIER_LATER = {"gold": 0.453, "prismatic": 0.25, "silver": 0.296}
KEEP_PAIRS, KEEP_SYN, KEEP_SETS, TOP_ITEMS = 25, 15, 25, 4
ANCHORS, PER_ANCHOR = 10, 3
# Nico 2026-12-06: "One Hit Wonder is much stronger with augments like Mystic Punch, Archmage, Bread, Caster": its
# pairs with these are always kept when the pool has them (they're scored like every pair; this only keeps them).
SEEDED = {"one_hit_wonder": ["mystic_punch", "archmage", "bread_and_butter", "bread_and_cheese", "bread_and_jam", "purist_caster"]}


def lg(x):
    return 100 * math.log(max(1e-6, 1 + (x or 0) / 100))


def ok(s):
    return not any(e <= set(s) for e in EXCL)


def offer_odds(champ_aug_keys, target, n=200000, seed=1):
    pool = {}
    for k in champ_aug_keys:
        r = cb.AUGK.get(k, {}).get("rarity")
        if r: pool.setdefault(r, []).append(k)
    rng = random.Random(seed)
    tiers, w = zip(*TIER_LATER.items())
    hit = 0
    tg = list(target)
    for _ in range(n):
        seen = []
        for _r in range(4):
            t = rng.choices(tiers, w)[0]
            p = pool.get(t, [])
            seen.append(set(rng.sample(p, min(6, len(p)))))
        # one target per round (any assignment)
        if any(all(tg[i] in seen[perm[i]] for i in range(4)) for perm in itertools.permutations(range(4))): hit += 1
    return hit / n


def offer_odds2(champ_aug_keys, target, n=40000, seed=1):
    """offer_odds for any number of augments (each taken in its own round)."""
    pool = {}
    for k in champ_aug_keys:
        r = cb.AUGK.get(k, {}).get("rarity")
        if r: pool.setdefault(r, []).append(k)
    rng = random.Random(seed)
    tiers, w = zip(*TIER_LATER.items())
    hit, tg = 0, list(target)
    for _ in range(n):
        seen = []
        for _r in range(4):
            t = rng.choices(tiers, w)[0]
            p = pool.get(t, [])
            seen.append(set(rng.sample(p, min(6, len(p)))))
        if any(all(tg[i] in seen[perm[i]] for i in range(len(tg))) for perm in itertools.permutations(range(4), len(tg))): hit += 1
    return round(hit / n, 4)


def augment_search(sc, items, augs, log):
    t0 = time.time()
    single = {next(iter(s)): v[0] for s, v in sc.many(items, [[a] for a in augs]).items() if v[0] is not None}
    pairs = [p for p in itertools.combinations(augs, 2) if ok(p)]
    pr = sc.many(items, [list(p) for p in pairs])
    syn = lambda s, v: lg(v) - sum(lg(single.get(a, 0)) for a in s)
    scored = [(s, v[0], syn(s, v[0])) for s, v in pr.items() if v[0] is not None]
    keep = {s for s, _, _ in sorted(scored, key=lambda t: -t[1])[:KEEP_PAIRS]} | {s for s, _, _ in sorted(scored, key=lambda t: -t[2])[:KEEP_SYN]}
    # Anchors (Nico 2026-12-06: "start with most impactful augments like Draw Your Sword, escAPADe ... then add less
    # impactful ones that synergize"): the strongest singles each keep their own best partners.
    for anc in sorted(single, key=lambda k: -single[k])[:ANCHORS]:
        keep |= {s for s, _, _ in sorted((t for t in scored if anc in t[0]), key=lambda t: -t[1])[:PER_ANCHOR]}
    for a0, partners in SEEDED.items():
        keep |= {s for s, _, _ in scored if a0 in s and s & set(partners)}
    log(f"  singles {len(single)}, pairs {len(pairs)} ({time.time()-t0:.0f}s); top synergy pairs: " + ", ".join(
        f"{'+'.join(sorted(s))} {v:+.0f}% (syn {y:+.0f})" for s, v, y in sorted(scored, key=lambda t: -t[2])[:5]))
    level, allsc = keep, {s: v for s, v, _ in scored}
    for size in (3, 4):
        cand = {s | {a} for s in level for a in augs if a not in s and ok(s | {a})}
        res = sc.many(items, [sorted(s) for s in cand])
        rows = [(s, v[0]) for s, v in res.items() if v[0] is not None]
        for s, v in rows: allsc[s] = v
        best_sub = lambda s: max(allsc.get(s - {a}, -999) for a in s)
        level = {s for s, _ in sorted(rows, key=lambda t: -t[1])[:KEEP_SETS]} | \
                {s for s, _ in sorted(rows, key=lambda t: -(lg(t[1]) - lg(best_sub(t[0]))))[:KEEP_SYN]}
        log(f"  size {size}: {len(cand)} sets ({time.time()-t0:.0f}s)")
    quads = sorted(((s, allsc[s]) for s in level), key=lambda t: -t[1])
    return single, quads, len(pairs) + sum(1 for s in allsc if len(s) > 2)


def main():
    a = sys.argv
    champ = a[a.index("--champ") + 1]
    c = cb.CHAMPS[champ.lower()]
    cname, cid = c["id"], c["key"]
    augs = [k for k in c["augments"] if cb.AUGK.get(k, {}).get("modeled") and k not in HELD]
    boots, usual, bdata = cb.usual_path(cid)
    log = lambda s: print(s, flush=True)
    t0 = time.time()
    evals = 0
    with Pool(os.cpu_count() or 4) as pool:
        screen = ss.Scorer(cname, pool, [7])
        builds = {tuple(boots + usual): "usual"}
        cur = tuple(boots + usual)
        finalists = {}
        for rnd in range(2):
            log(f"round {rnd + 1} on {' > '.join(cb.nm(i) for i in cur)}")
            single, quads, n = augment_search(screen, list(cur), augs, log)
            evals += n
            for s, v in quads[:TOP_ITEMS]: finalists[(cur, s)] = v
            best_new = None
            for s, v in quads[:TOP_ITEMS]:
                w, _ = cb.search(cname, boots, usual, ",".join(sorted(s)), pool)
                t = tuple(boots + w)
                builds.setdefault(t, "for " + " + ".join(cb.AUGK[k]["name"] for k in sorted(s)))
                finalists[(t, s)] = None
                log(f"  items for {'+'.join(sorted(s))}: {' > '.join(cb.nm(i) for i in w)} ({time.time()-t0:.0f}s)")
                if best_new is None: best_new = t
            cur = best_new
        full = ss.Scorer(cname, pool, cb.SEEDS)
        rows = []
        cand = list(finalists)
        res_by = {}
        for items in {i for i, _ in cand}:
            res_by.update({(items, s): v for s, v in full.many(list(items), [sorted(s) for i, s in cand if i == items]).items()})
        # usual build with the 4 most-picked modeled augments (real players), as the "default" reference
        top4 = []
        for r in (bdata.get("augments") or {}).get("all", []):
            k = next((k for k, v in cb.AUGK.items() if v.get("id") == r.get("id")), None)
            if k in augs and ok(set(top4) | {k}): top4.append(k)
            if len(top4) == 4: break
        ub = tuple(boots + usual)
        ref = full.many(list(ub), [top4])[frozenset(top4)]
        for (items, s), v in res_by.items():
            singles = full.many(list(items), [[k] for k in s])
            syn = lg(v[0]) - sum(lg(singles[frozenset([k])][0]) for k in s)
            rows.append({"augs": [cb.AUGK[k]["name"] for k in sorted(s)], "keys": sorted(s), "build": [cb.nm(i) for i in items],
                         "ids": list(items), "from": builds.get(items, "usual"), "score": v[0], "se": v[1],
                         "vs_default_pts": round(lg(v[0]) - lg(ref[0]), 1), "synergy_sim": round(syn, 1),
                         "synergy_real_est": round(ss.KAPPA * syn, 1),
                         "singles": {cb.AUGK[k]["name"]: singles[frozenset([k])][0] for k in s}})
        rows.sort(key=lambda r: -(r["score"] or -999))
        for r in rows:
            r["offer_odds"] = offer_odds(c["augments"], r["keys"], n=40000)
            r["expected_pts"] = round(r["vs_default_pts"] * r["offer_odds"], 3)
        for r in rows[:5]:
            r["offer_odds"] = offer_odds(c["augments"], r["keys"])
            r["archive_pairs"] = ss.pairs_real(r["keys"])
    rep = {"champ": cname, "pool": len(c["augments"]), "pool_modeled": len(augs),
           "held_out": sorted(HELD & set(c["augments"])),
           "unmodeled_left_out": [cb.AUGK.get(k, {}).get("name", k) for k in c["augments"] if k not in augs],
           "usual": [cb.nm(i) for i in boots + usual], "default_augs": [cb.AUGK[k]["name"] for k in top4],
           "default_score": ref, "sets": rows,
           "best_case": rows[0]["keys"] if rows else None,
           "best_expected": max(rows, key=lambda r: r["expected_pts"])["keys"] if rows else None, "evaluated_sets": evals,
           "full_search_sets": math.comb(len(augs), 4), "seconds": round(time.time() - t0), "projected": True}
    out = a[a.index("--json") + 1] if "--json" in a else f"/mnt/project-files/research/augment-interactions/bis-{cname}.json"
    json.dump(rep, open(out, "w"), indent=1)
    for r in rows[:6]:
        print(f"{r['score']:+.1f}% (se {r['se']}) vs default {r['vs_default_pts']:+.1f} pts | {' + '.join(r['augs'])} | {' > '.join(r['build'])} | syn {r['synergy_sim']:+.1f} | odds {r.get('offer_odds')}")
    print("default:", top4, ref, "evaluated", evals, "of", rep["full_search_sets"], "sets;", rep["seconds"], "s")


if __name__ == "__main__":
    main()
