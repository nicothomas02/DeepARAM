"""Converter swaps: items whose scaling a converter augment zeroes (Nico 2026-12-13, Vayne with escAPADe on the AP build:
Nashor's Tooth's on-hit AP does nothing once every AP point turns into AD; card "Yes, by simulator"; "if items have
scalings zeroed by augment but are still stronger than other options stat-wise, then it's ok... we don't want exceptions").

One general check. escAPADe (simulator effect ap_to_ad) leaves ability power at 0 after converting it, ADAPt (ad_to_ap)
leaves bonus attack damage at 0. On every build a converter switches to another style (converter_waste_paths.mjs: the
engine's own path with the augment held), an item with an effect that reads the zeroed stat (an item effect key with an AP
ratio, e.g. onhit_magic_ap, or a bonus-AD ratio, e.g. trig_heal_bonus_ad; stat sources such as Rabadon's amp or
Riftmaker's health-to-AP still convert and count as stats) is tried against every legendary sharing a role with the path's
other items, in 5v5 fights with the augment held (team_mirror.py, level 16): screen 2 seeds x 600 fights, then the best
swap 4 new seeds x 1,000. A swap is kept when it wins by more than 1 point and twice its seed noise (simNoise bar); the
item stays otherwise, however much of its scaling is zeroed. Kept swaps apply in turn (the next round tries the remaining
items on the new path), up to 3 per build. Rows go to web/src/data/converter-beats.json with `champions` and `why`
(converterBeats' simulator tier, Projected).
    python3 research/augment-interactions/converter_waste.py [--budget 540]   # resumable, run until "done"
    python3 research/augment-interactions/converter_waste.py --write
"""
import json, math, os, re, statistics as st, sys, time
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
sys.path.insert(0, HERE)
OUT = os.path.join(HERE, "converter-waste")
ITEMS = json.load(open(os.path.join(ROOT, "simulator", "data", "items.json")))["items"]
# one-of groups (Last Whisper, Lifeline...): web/src/data/item-limits.json, the engine's itemLimits
LIMITS = [set(g["items"]) for g in json.load(open(os.path.join(ROOT, "web", "src", "data", "item-limits.json"))) if g["max"] == 1]


def clash(a, b):
    ia, ib = ITEMS[a]["id"], ITEMS[b]["id"]
    return a != b and any(ia in g and ib in g for g in LIMITS)


HELD = json.load(open(os.path.join(ROOT, "web", "src", "data", "augment-items.json")))["pairs"]
AUGS = json.load(open(os.path.join(ROOT, "simulator", "data", "augments.json")))["augments"]
KEY = {v["id"]: k for k, v in ITEMS.items()}
SCREEN = (7, 8, 600)
CONFIRM = (5, 6, 9, 10)
CONFIRM_TRIALS = 1000
MAX_SWAPS = 3
ALTS = 2  # confirmed alternates per swap (used when the winner is already in the path)
BAR = 1.0


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def zeroed(aug):
    e = AUGS[aug].get("effects", {})
    return "ap" if e.get("ap_to_ad") else "bonus_ad" if e.get("ad_to_ap") else None


def reads(k, stat):
    """An effect that takes the stat as its input (a ratio), not one that produces it."""
    if stat == "ap": return bool(re.search(r"_ap(_|$|~)", k)) and not k.startswith(("ap_", "awe_")) and k != "timed_ap"
    return "bonus_ad" in k and not k.startswith("ad_")


def wasted(key, stat):
    return any(reads(k, stat) for k in ITEMS[key].get("effects", {}))


def sim_key(i):
    return KEY.get(i) or KEY.get(i % 220000) or KEY.get(220000 + i) or KEY.get(i % 100000) or KEY.get(i % 10000)


def candidates(path, stat, bought):
    """Legendaries the champion's own players build (the overlay's `bought`: 1,000+ games and 0.5%+ of its games, the
    engine's ownStyleBuild / augmentItemsOwn bar) that aren't in the path. Nico 2026-12-13: 'make sure items are actually
    built and not just recommended by simulator' (Liandry's on Vayne). An item that also reads the zeroed stat stays a
    candidate (2026-12-14: Terminus, whose on-hit has a 10% ability power ratio next to its flat damage and penetration,
    was skipped for Vayne): the fight runs with the augment held, so the zeroed part already counts for nothing there
    (Nico 2026-12-13: 'if items have scalings zeroed by augment but are still stronger than other options stat-wise,
    then it's ok')."""
    own = {sim_key(i) for i in bought} - {None}
    return sorted(k for k in own if ITEMS[k].get("slot") == "legendary" and k not in path)


def job(j):
    import team_mirror as tm
    champ, items, aug, seed, trials = j
    r = tm.run((champ, list(items), aug, seed, trials))
    return {"champ": champ, "items": list(items), "aug": aug, "seed": seed, "trials": trials, "win": r["win"] if r else None}


def load(path):
    rows = {}
    if os.path.exists(path):
        for l in open(path):
            r = json.loads(l); rows[(r["champ"], tuple(r["items"]), r["aug"], r["seed"], r["trials"])] = r["win"]
    return rows


def run_jobs(jobs, path, budget, t0):
    done = load(path)
    todo = list(dict.fromkeys(j for j in jobs if (j[0], tuple(j[1]), j[2], j[3], j[4]) not in done))
    if not todo: return True
    with Pool(os.cpu_count() or 4) as p, open(path, "a") as f:
        for r in p.imap_unordered(job, todo):
            f.write(json.dumps(r) + "\n"); f.flush()
            if time.time() - t0 > budget: p.terminate(); return False
    return True


def gain(rows, champ, a, b, aug, seeds, trials):
    g = [100 * (rows[(champ, tuple(b), aug, s, trials)] - rows[(champ, tuple(a), aug, s, trials)]) for s in seeds
         if rows.get((champ, tuple(b), aug, s, trials)) is not None and rows.get((champ, tuple(a), aug, s, trials)) is not None]
    if len(g) < len(seeds): return None
    return st.mean(g), (st.stdev(g) / math.sqrt(len(g)) if len(g) > 1 else 0.0)


def main():
    budget = float(arg("--budget", "540")); t0 = time.time()
    builds = json.load(open(os.path.join(OUT, "paths.json")))
    res = os.path.join(OUT, "runs.jsonl")
    state = {}
    for b in builds:
        stat = zeroed(b["augment"])
        path = [sim_key(i) for i in b["path"]]
        if not stat or None in path: print("skip", b["champ"], b["path"]); continue
        tried = set()
        # real data first: an item the augment's holders clearly build more (web/src/data/augment-items.json, the engine's
        # "With escAPADe, 12% of players build Hextech Gunblade (2% without it)") stays
        held = {sim_key(p["item"]) for p in HELD if p["augment"] == b["augmentId"] and p["holders"] >= 50}
        swaps = []
        while len(swaps) < MAX_SWAPS:
            waste = [k for k in path if wasted(k, stat) and k not in tried and k not in held]
            if not waste: break
            cands = candidates(path, stat, b.get("bought", []))
            screen = [(b["champ"], tuple(path), b["augment"], s, SCREEN[2]) for s in SCREEN[:2]]
            ok = lambda w, c: not any(clash(c, x) for x in path if x != w)
            for w in waste:
                for c in cands:
                    if not ok(w, c): continue
                    v = tuple(c if x == w else x for x in path)
                    screen += [(b["champ"], v, b["augment"], s, SCREEN[2]) for s in SCREEN[:2]]
            if not run_jobs(screen, res, budget, t0): print("budget hit; run again", flush=True); return
            rows = load(res)
            best = None
            for w in waste:
                for c in cands:
                    if not ok(w, c): continue
                    v = [c if x == w else x for x in path]
                    g = gain(rows, b["champ"], path, v, b["augment"], SCREEN[:2], SCREEN[2])
                    if g and (best is None or g[0] > best[0]): best = (g[0], w, c, v)
            if not best or best[0] < BAR: break
            conf = [(b["champ"], tuple(x), b["augment"], s, CONFIRM_TRIALS) for x in (path, best[3]) for s in CONFIRM]
            if not run_jobs(conf, res, budget, t0): print("budget hit; run again", flush=True); return
            m, se = gain(load(res), b["champ"], path, best[3], b["augment"], CONFIRM, CONFIRM_TRIALS)
            if m > max(BAR, 2 * se):
                # alternates for when the winner is already planned or owned: the next screened candidates for this
                # item, each confirmed the same way against the path that still holds it
                ranked = sorted(((g[0], c) for c in cands if c != best[2] and ok(best[1], c) and not clash(c, best[2])
                                 for g in [gain(rows, b["champ"], path, [c if x == best[1] else x for x in path], b["augment"], SCREEN[:2], SCREEN[2])]
                                 if g and g[0] >= BAR), reverse=True)[:ALTS]
                alts = []
                for _, c in ranked:
                    v = [c if x == best[1] else x for x in path]
                    conf = [(b["champ"], tuple(x), b["augment"], s, CONFIRM_TRIALS) for x in (path, v) for s in CONFIRM]
                    if not run_jobs(conf, res, budget, t0): print("budget hit; run again", flush=True); return
                    am, ase = gain(load(res), b["champ"], path, v, b["augment"], CONFIRM, CONFIRM_TRIALS)
                    if am > max(BAR, 2 * ase): alts.append({"by": c, "gain": round(am, 2), "se": round(ase, 2)})
                swaps.append({"replaces": best[1], "by": best[2], "gain": round(m, 2), "se": round(se, 2), "alts": alts})
                path = best[3]
            else:
                tried.add(best[1])  # this item stays: nothing clearly beats it
        state[f"{b['champ']}|{b['augment']}"] = {"champ": b["champ"], "augment": b["augment"], "augmentId": b["augmentId"],
                                                 "style": b["style"], "swaps": swaps}
    json.dump(state, open(os.path.join(OUT, "swaps.json"), "w"), indent=1)
    print("done", sum(len(s["swaps"]) for s in state.values()), "swaps on", sum(1 for s in state.values() if s["swaps"]), "builds", flush=True)


def write():
    state = json.load(open(os.path.join(OUT, "swaps.json")))
    path = os.path.join(ROOT, "web", "src", "data", "converter-beats.json")
    doc = json.load(open(path))
    keep = [p for p in doc["pairs"] if p.get("source") != "converter_waste"]

    def why(aug, new, old, gains):
        a, n, o = next(v for v in AUGS.values() if v["id"] == aug), ITEMS[new], ITEMS[old]
        what = "ability power" if zeroed(next(k for k, v in AUGS.items() if v["id"] == aug)) == "ap" else "bonus attack damage"
        return (f"{a['name']}: {n['name']} (built by this champion's players) over {o['name']}, whose {what} scaling the"
                f" augment zeroes, in simulated 5v5 fights ({gains} win pts). Projected.")

    by = {}
    for s in state.values():
        ck = re.sub(r"[^a-z]", "", s["champ"].lower())
        for w in s["swaps"]:
            alts = tuple(x["by"] for x in sorted(w.get("alts", []), key=lambda x: -x["gain"]))
            by.setdefault((s["augmentId"], w["replaces"], w["by"], alts), []).append((ck, s["champ"], w))
    for (aid, rep, nw, alts), cs in sorted(by.items()):
        a, o, n = next(v for v in AUGS.values() if v["id"] == aid), ITEMS[rep], ITEMS[nw]
        gains = " / ".join(f"{name} +{w['gain']:.1f}" for _, name, w in cs)
        alt_rows = []
        for x in alts:  # used when the winner is already planned or owned
            g = " / ".join(f"{name} +{next(y['gain'] for y in w['alts'] if y['by'] == x):.1f}" for _, name, w in cs)
            alt_rows.append({"by": ITEMS[x]["id"], "why": why(aid, x, rep, g)})
        keep.append({"augment": aid, "augmentName": a["name"], "replaces": o["id"], "by": n["id"], "was": o["name"],
                     "now": f"{n['name']} in 5v5 fights ({gains} win pts)", "givesUp": [], "gold": n["cost"] - o["cost"],
                     "champions": sorted(c for c, *_ in cs), "source": "converter_waste", "why": why(aid, nw, rep, gains),
                     **({"alts": alt_rows} if alt_rows else {})})
    doc["pairs"] = keep
    with open(path, "w") as f: json.dump(doc, f, indent=1); f.write("\n")
    print(sum(p.get("source") == "converter_waste" for p in keep), "rows written")


if __name__ == "__main__":
    write() if "--write" in sys.argv else main()
