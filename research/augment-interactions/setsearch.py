"""Best augment SETS with the items that use them, per champion (Nico 2026-12-06: "identify more complex synergies like
if one has purist caster, adapt, jg, no mana no problem what best build would be. Probably countless combinations ...
little actual games so simulator would help").

Pairs alone (research/augment-pairs/pairs.py) and data/estimates/champion_upgrades.py's 4-augment sets keep the items
fixed at the champion's usual build, so a set that only pays with other items (ADAPt + Jeweled Gauntlet on a crit
marksman going AP) is never seen. This alternates the two searches:

  1. Augment beam search on the current build: every modeled augment in the champion's live Mayhem pool alone, then
     the BEAM best sets grown one augment at a time to 4 (each step tries every pool augment on each kept set).
     Score = role-weighted change at the 6th legendary decision against the same build with no augment
     (combo.score: research/breakpoints/upgrade_timing.py UT_SCORE=role, five-enemy fights), one seed while screening.
  2. Items for the TOP sets: combo.search (greedy over every modeled legendary at each decision 1..6, the champion's
     own boots, simNoise bar to leave the usual item).
  3. Back to 1 on each new build, once (ROUNDS), then every finalist is rescored on seeds 7-10.

Synergy of a set = its score minus the sum of its augments' single scores on the same build (both on the log scale, so
plain stacking scores ~0). Real-game estimate of synergy = x KAPPA (0.37: archive pair/single damage-share slope,
research/augment-pairs/archive_check.py). Everything here is Projected (simulator); archive holders of each pair inside a
finalist set are listed where they exist (aramhex/archive-players.json, counts and win only).
    python3 research/augment-interactions/setsearch.py --champ Ezreal [--beam 6] [--top 3] [--json out.json]
    python3 research/augment-interactions/setsearch.py --champ Ezreal --fix purist_caster,adapt   # sets that contain these
"""
import itertools, json, math, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

KAPPA = 0.37
ut = cb.ut
ST = ut.STATE[6]


def lg(x):
    """Role score % -> log scale, so stacked gains add."""
    return math.log(max(1e-6, 1 + x / 100))


class Scorer:
    def __init__(self, champ, pool, seeds):
        self.champ, self.pool, self.seeds, self.cache = champ, pool, seeds, {}

    def many(self, items, sets):
        """{frozenset(augs): role score % vs no augment} for sets on build items."""
        jobs, keys = [], []
        need = [frozenset()] + [frozenset(s) for s in sets]
        for s in need:
            for sd in self.seeds:
                k = (tuple(items), s, sd)
                if k not in self.cache:
                    jobs.append((self.champ, list(items), ST, ",".join(sorted(s)) or None, sd)); keys.append(k)
        for k, r in zip(keys, self.pool.map(cb.summ, jobs)): self.cache[k] = r
        base = [self.cache[(tuple(items), frozenset(), sd)] for sd in self.seeds]
        out = {}
        for s in need[1:]:
            v = cb.lead(base, [self.cache[(tuple(items), s, sd)] for sd in self.seeds], self.champ)
            out[s] = v
        return out


def beam(sc, items, augs, width, fix=()):
    singles = {a: v[0] for a, v in ((next(iter(s)), v) for s, v in sc.many(items, [[a] for a in augs]).items()) if v[0] is not None}
    start = [frozenset(fix)] if fix else [frozenset([a]) for a in sorted(singles, key=lambda a: -singles[a])[:width]]
    level = start
    for size in range(len(level[0]) + 1, 5):
        cand = {s | {a} for s in level for a in augs if a not in s}
        res = sc.many(items, [sorted(s) for s in cand])
        level = [s for s, _ in sorted(res.items(), key=lambda kv: -(kv[1][0] if kv[1][0] is not None else -999))[:width]]
    res = sc.many(items, [sorted(s) for s in level])
    return singles, [(s, res[s][0]) for s in level]


def pairs_real(keys):
    players = json.load(open("/mnt/project-files/aramhex/archive-players.json"))
    out = []
    for a, b in itertools.combinations(sorted(keys), 2):
        ia, ib = cb.ids_of(a), cb.ids_of(b)
        h = [p for p in players if set(p["augments"]) & ia and set(p["augments"]) & ib]
        if h: out.append({"pair": [cb.AUGK[a]["name"], cb.AUGK[b]["name"]], "n": len(h), "win": cb.wilson(sum(p["win"] for p in h), len(h))})
    return out


def main():
    a = sys.argv
    champ = a[a.index("--champ") + 1]
    width = int(a[a.index("--beam") + 1]) if "--beam" in a else 6
    top = int(a[a.index("--top") + 1]) if "--top" in a else 3
    fix = [cb.resolve_aug(x) for x in a[a.index("--fix") + 1].split(",")] if "--fix" in a else []
    c = cb.CHAMPS[champ.lower()]
    cname, cid = c["id"], c["key"]
    augs = [k for k in c["augments"] if cb.AUGK.get(k, {}).get("modeled")]
    boots, usual, _ = cb.usual_path(cid)
    builds = {tuple(boots + usual): "usual"}
    finalists = {}
    with Pool(os.cpu_count() or 4) as pool:
        screen = Scorer(cname, pool, cb.SCREEN[:1])
        todo = [tuple(boots + usual)]
        for rnd in range(2):
            nxt = []
            for items in todo:
                singles, sets = beam(screen, list(items), augs, width, fix)
                for s, v in sets[:top]:
                    finalists[(items, s)] = v
                    if rnd == 0:
                        w, _ = cb.search(cname, boots, usual, ",".join(sorted(s)), pool)
                        t = tuple(boots + w)
                        if t not in builds: builds[t] = "for " + " + ".join(cb.AUGK[k]["name"] for k in sorted(s)); nxt.append(t)
            todo = nxt
        full = Scorer(cname, pool, cb.SEEDS)
        rows = []
        for (items, s), _ in sorted(finalists.items(), key=lambda kv: -(kv[1] or -999))[: 3 * top]:
            res = full.many(list(items), [sorted(s)] + [[k] for k in s])
            tot = res[s]
            syn = lg(tot[0]) - sum(lg(res[frozenset([k])][0]) for k in s)
            rows.append({"augs": [cb.AUGK[k]["name"] for k in sorted(s)], "keys": sorted(s), "build": [cb.nm(i) for i in items],
                         "build_from": builds.get(items), "score": tot[0], "se": tot[1],
                         "singles": {cb.AUGK[k]["name"]: res[frozenset([k])][0] for k in s},
                         "synergy_sim": round(100 * syn, 1), "synergy_real_est": round(100 * KAPPA * syn, 1)})
        # same augments on the usual build, to show what the item change itself is worth
        ub = tuple(boots + usual)
        for r in rows:
            if list(ub) != [cb.ut.ID.get(x) for x in []]:
                u = full.many(list(ub), [r["keys"]])[frozenset(r["keys"])]
                r["on_usual_build"] = u[0]
        # the whole thing against the usual build with ITS best set, both at the 6th decision
        rows.sort(key=lambda r: -(r["score"] or -999))
    rep = {"champ": cname, "pool_modeled": len(augs), "usual": [cb.nm(i) for i in boots + usual], "fixed": [cb.AUGK[k]["name"] for k in fix],
           "sets": rows, "projected": True}
    for r in rep["sets"][:5]: r["archive_pairs"] = pairs_real(r["keys"])
    if "--json" in a: json.dump(rep, open(a[a.index("--json") + 1], "w"), indent=1)
    print(render(rep))


def render(r):
    L = [f"## {r['champ']}: best augment sets with their items (Projected, simulator)" + (f", containing {', '.join(r['fixed'])}" if r["fixed"] else "")]
    L.append(f"Usual path: {' > '.join(r['usual'])}")
    L.append("| set | build | score vs no augments | same set on usual build | synergy sim / real est. |")
    L.append("|---|---|---|---|---|")
    seen = set()
    for s in r["sets"]:
        k = (tuple(s["keys"]), tuple(s["build"]))
        if k in seen: continue
        seen.add(k)
        L.append(f"| {' + '.join(s['augs'])} | {s['build_from']}: {' > '.join(s['build'][1:])} | {s['score']:+.1f}% (se {s['se']}) | {s.get('on_usual_build', 0):+.1f}% | {s['synergy_sim']:+.1f} / {s['synergy_real_est']:+.1f} |")
    for s in r["sets"][:3]:
        if s.get("archive_pairs"): L.append(f"Archive pairs in '{' + '.join(s['augs'])}': " + "; ".join(f"{' + '.join(p['pair'])} n={p['n']} win {p['win'][0]}%" for p in s["archive_pairs"]))
    return "\n".join(L)


if __name__ == "__main__":
    main()
