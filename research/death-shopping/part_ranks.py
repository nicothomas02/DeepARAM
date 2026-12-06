"""Which part of the next item to buy on death when the whole item costs too much (Nico 2026-12-05: "Not sure if app
tells what components to buy if full item can't be purchased on death ... data if possible, simulator, and utility").

For every champion's card build (overlay feed), each finished item in card order is built at the level players usually
finish that many legendaries (archive median: 6, 10, 13, 16, 17, 18), holding the card items before it. Every part in
its recipe (direct parts and their parts) that the simulator models is added on its own, and the parts are scored by the
champion role's fitted weights (upgrade_timing.py UT_SCORE=role: damage per fight, time alive, healing, CC...) as a %
change against the item's priciest part, in five-enemy fights (4 seeds x 300 fights). Parts within FLOOR of each other
(1%, or twice their seed noise) count as even and keep the order real players buy them in: the share of the archive's
component buys (first part bought toward that item while a costlier part was affordable too, all champions; first_parts
from first_parts.py) where n >= 80, else the price order. Anti-heal parts are the engine's call (vs healers).

    python3 research/death-shopping/part_ranks.py FEEDS first_parts.json web/src/data/part-ranks.json
    (FEEDS: web/scripts/dump-feeds.ts output folder)
"""
import json, os, sys
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "breakpoints"))
import upgrade_timing as ut  # noqa: E402

LEVELS = [6, 10, 13, 16, 17, 18]
ROOT = ut.ROOT


def key(i):
    for x in (i, 220000 + i % 10000, 120000 + i % 10000, i % 10000):
        if x in ut.KEY: return x
    return None


def tree(recipes, i, acc=None):
    acc = [] if acc is None else acc
    for c in recipes.get(str(i), ["", 0, []])[2]:
        if c not in acc: acc.append(c); tree(recipes, c, acc)
    return acc


def summ(job):
    champ, items, lvl = job
    out = []
    for s in ut.SEEDS:
        ut.SEED = s
        r = ut.summary(champ, list(items), (lvl, 0, 0, 0))
        if not r: return None
        out.append(r)
    return out


def score(champ, a, b):
    """Per-seed role-weighted % change of build a over build b."""
    w = ut.WEIGHTS.get(ut.CROLE.get(champ.lower()) or "", {"damage": 1.0})
    v = []
    for x, y in zip(a, b):
        on = lambda m: y.get(ut.METRIC[m], 0) > 0
        den = max(sum(abs(wt) for m, wt in w.items() if wt and on(m)), 1e-9)
        v.append(100 * sum(wt * (x[ut.METRIC[m]] / y[ut.METRIC[m]] - 1) for m, wt in w.items() if wt and on(m)) / den)
    m = sum(v) / len(v)
    se = (sum((t - m) ** 2 for t in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else 0.0
    return m, se


def main():
    feeds, firsts, out_path = sys.argv[1:4]
    k = json.load(open(os.path.join(feeds, "damage-types.json")))
    recipes, boots = k["recipes"], set(k["boots"])
    first = json.load(open(firsts))
    plans, jobs = [], set()
    for c in json.load(open(os.path.join(feeds, "overlay.json")))["champions"]:
        card = [i["id"] % 10000 for i in c["items"] + c["full"]]
        held, n = [], 0
        for i in card:
            if i in boots or str(i) not in recipes:
                if key(i): held.append(key(i))
                continue
            parts = [p for p in tree(recipes, i) if key(p) and recipes[str(p)][1] > 0]
            if len(parts) >= 2 and n < len(LEVELS):
                lvl = LEVELS[n]
                plans.append((c["id"], i, parts, tuple(held), lvl))
                for p in parts: jobs.add((c["id"], tuple(held) + (key(p),), lvl))
            if key(i): held.append(key(i))
            n += 1
    jobs = sorted(jobs)
    print(f"{len(plans)} items, {len(jobs)} runs", file=sys.stderr)
    with Pool(int(os.environ.get("POOL", "8"))) as pool:
        res = dict(zip(jobs, pool.map(summ, jobs)))
    ranks, report = {}, []
    for champ, item, parts, held, lvl in plans:
        ref = max(parts, key=lambda p: recipes[str(p)][1])
        b = res.get((champ, held + (key(ref),), lvl))
        if not b: continue
        sc = {}
        for p in parts:
            a = res.get((champ, held + (key(p),), lvl))
            if a: sc[p] = score(champ, a, b)
        share = first.get(str(item), {})
        def players(p): return share.get(str(p), {}).get("share", -1) if share.get(str(p), {}).get("n", 0) >= 80 else -1
        # best first; parts within the noise bar of the one above keep the players' (else price) order
        order = sorted(sc, key=lambda p: -sc[p][0])
        tiers, cur = [], [order[0]] if order else []
        for p in order[1:]:
            top = cur[0]
            if sc[top][0] - sc[p][0] < max(ut.FLOOR, 2 * (sc[top][1] ** 2 + sc[p][1] ** 2) ** 0.5): cur.append(p)
            else: tiers.append(cur); cur = [p]
        if cur: tiers.append(cur)
        final = [p for t in tiers for p in sorted(t, key=lambda p: (-players(p), -recipes[str(p)][1]))]
        ranks.setdefault(champ, {})[str(item)] = final
        report.append({"champ": champ, "item": item, "level": lvl, "parts": {str(p): [round(sc[p][0], 1), round(sc[p][1], 1)] for p in sc}, "order": final})
    json.dump({"note": "part-ranks: research/death-shopping/part_ranks.py", "champions": ranks}, open(out_path, "w"), separators=(",", ":"))
    json.dump(report, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "part_ranks_report.json"), "w"), indent=0)


if __name__ == "__main__":
    main()
