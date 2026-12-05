#!/usr/bin/env python3
"""Simulator search for each champion page build tab's best items within its own style (Nico 2026-12-05: "test
simulator to see if any niche builds like ap zeri can be optimized? Start with my most played champs").

For every non-main tab (the real playstyles of PR 1064 and the other style tabs), in Nico's most-played order:
  1. the tab's shown path (core + 4th-6th picks + boots), its best augments from the champion's pool (greedy, verified
     models only, as research/fun-builds/ceiling.py) -> reference;
  2. a greedy style-locked item search (every legendary but one carries the tab's style, ceiling.py item_search) with
     the SAME augments, so the item change is judged alone;
  3. both builds on the same fights: N enemy teams drawn like the simulator's pool, skirmish + 5v5, mean damage per
     second over time fought (ceiling.py score), tanks/supports/fighters keep their job (time alive etc.).
Output: out/<alias>.json per champion + one line per tab. Real-data checks (pick, win rate of swapped items) are done
afterwards by tab_report.py from the page dump.

    python3 research/page-review/tab_optimize.py /tmp/page-review/pages.json Zeri,Yunara,... [--procs 4]
"""
import argparse, json, os, random, statistics, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "research", "fun-builds"))
os.environ.setdefault("FB_SEARCH_TRIALS", "100")
import ceiling as cl  # noqa: E402

N_TEAMS = int(os.environ.get("TO_TEAMS", "30"))
T_EVAL = int(os.environ.get("TO_TRIALS", "150"))


def sim_key(i):
    return cl.KEY_OF_ID.get(i) or cl.KEY_OF_ID.get(i % 10000) or cl.KEY_OF_ID.get(120000 + i % 10000)


def situations(champ_key, seed=5):
    rnd = random.Random(seed)
    pool = [e for e in cl.ENEMIES if e["id"] != champ_key]
    out = []
    for _ in range(N_TEAMS):
        left, team = list(pool), []
        while len(team) < 5:
            tot = sum(e["weight"] for e in left)
            r, acc = rnd.random() * tot, 0
            for e in left:
                acc += e["weight"]
                if acc >= r:
                    break
            team.append(e)
            left.remove(e)
        out += [(team, s) for s in cl.SIZES]
    return out


def evaluate(C, items, augs, sits, seed):
    return C.R.many([(C.name, items, augs, (), [e["id"] for e in t], s, T_EVAL, seed) for t, s in sits])


def gains(C, a, b):
    return [cl.score(C.w, x, y) for x, y in zip(a, b) if x and y and cl.score(C.w, x, y) is not None]


def ci(v, boot=1000):
    rnd = random.Random(7)
    m = sorted(statistics.mean(rnd.choice(v) for _ in v) for _ in range(boot))
    return statistics.mean(v), m[int(0.025 * boot)], m[int(0.975 * boot)]


def run_tab(C, style, path_ids, boots_id, sits):
    keys = [sim_key(i) for i in path_ids]
    missing = [i for i, k in zip(path_ids, keys) if not k]
    legs = [k for k in keys if k and k in cl.LEGENDARY][:5]
    boots = sim_key(boots_id) if boots_id else C.boots
    tab = [boots or C.boots] + legs
    t0 = time.time()
    ref0 = C.ref(tab, C.usual_augs)
    augs = C.fill_augs(tab, [], ref0)
    ref = C.ref(tab, augs)
    opt = C.item_search(augs, ref, max_common=6, style=style, flex=1)
    base = evaluate(C, tab, augs, sits, 21)
    new = evaluate(C, opt, augs, sits, 21)
    noise = evaluate(C, tab, augs, sits, 99)
    g = gains(C, new, base)
    n = gains(C, noise, base)
    m, lo, hi = ci(g)
    job = cl.mean_job(C.role, new, base)
    return {"style": style, "tab": tab, "augs": augs, "opt": opt, "missing": missing, "gain": round(m, 2), "lo": round(lo, 2),
            "hi": round(hi, 2), "win_share": round(sum(1 for x in g if x > 0) / len(g), 2), "noise_sd": round(statistics.pstdev(n), 2),
            "job": job, "secs": round(time.time() - t0)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pages")
    ap.add_argument("champs", help="comma list of champion aliases, in order")
    ap.add_argument("--procs", type=int, default=os.cpu_count() or 4)
    ap.add_argument("--out", default=os.path.join(HERE, "out"))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    pages = {c["alias"]: c for c in json.load(open(a.pages))["champions"]}
    R = cl.Runner(a.procs)
    for alias in a.champs.split(","):
        p = pages.get(alias)
        if os.path.exists(os.path.join(a.out, f"{alias}.json")):  # resume after a restart
            continue
        if not p or not any(not b["main"] for b in p["builds"]):
            continue
        dd = next((k for k, v in cl.CID.items() if v == p["id"]), None)
        if not dd or dd not in cl.CHAMPS:
            print(f"{alias}: not in simulator", flush=True)
            continue
        C = cl.Champ(dd, R)
        sits = situations(dd)
        res = []
        for b in p["builds"]:
            if b["main"]:
                continue
            path = list(b["core"]["items"]) + [i for i in (b["core"].get("picks") or []) if i not in b["core"]["items"]]
            r = run_tab(C, b["style"], path, b["core"].get("boots"), sits)
            r.update({"niche": b["niche"], "share": b["share"], "games": b["games"]})
            res.append(r)
            name = lambda ks: ", ".join(cl.NAME.get(k, k) for k in ks)
            print(f"{alias:12s} {b['style']:9s} {r['gain']:+6.1f}% [{r['lo']:+.1f}, {r['hi']:+.1f}] job {r['job']}  "
                  f"tab: {name(r['tab'][1:])}  ->  {name(r['opt'][1:])}  ({r['secs']} s)", flush=True)
        json.dump({"alias": alias, "id": p["id"], "tabs": res}, open(os.path.join(a.out, f"{alias}.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
