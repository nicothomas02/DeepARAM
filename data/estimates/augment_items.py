#!/usr/bin/env python3
"""Which items an augment makes better: the Tier List's "Augment items" tab and the augment pages' best-items list.

Nico 2026-11-30: an "Augment items" tier list for the augments that change what to build, Apex Inventor first.

What it measures, per augment and item: how much the augment adds to the item (the "augment boost"), in expected
win-rate points for the champions who take the augment. For each of those champions (AramHex champion x augment
games on the live patch, the most-played first until 80% of the augment's games, up to MAX_CHAMPS, each with
MIN_GAMES+), the simulator runs the champion's real build without one slot (boots + four Legendary items, as the
shared calibration does) and the same build with the item added, with and without the augment (on top of the
champion's other most-picked modeled augments). The shared calibration (simulator/tools/calibration.py,
predict()) turns each pair of results into win-rate points:

    with augment     predict(base + item, base)   both with the augment
    without          predict(base + item, base)   both without it
    boost            with augment - without        what the augment adds to the item

The champion's numbers are averaged over the champions the item fits, weighted by their games with the augment;
`fits` is the share of those games. Items a champion's players build (AramHex, live patch, Legendary, 0.5%+ of its
games: the "own players build it" share) are tried on it, plus the augment's confirmed pair items and lean-in items
(web/src/data/augment-items.json, augment-lean-in.json) when the champion's players build items of that damage type.

Real-game evidence, kept beside it and never mixed in: the confirmed follow patterns (augment-items.json: share of
holders who built the item, the same champions without the augment, measured payoff), and with --archive the same
two shares for every item from archived lobbies (all ten players).

Simulated, so it is labelled "Simulated" on the site. The calibration calls the better option about 6 times in 10
(simulator/analysis/calibration.json), so this ranks items for the augment; it does not settle close calls.

Needs the native simulator: `make -C simulator mayhem_sim` (SIM=path runs a copy, so rebuilds don't break a long run).
Run from the repo root:
    python3 data/estimates/augment_items.py [--trials 120] [--augments apex_inventor,...] [--archive archive-players.json]
Writes data/estimates/augment_items.json (aggregates only).
"""

import argparse
import json
import os
import statistics as st
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIM_DIR = os.path.join(ROOT, "simulator")
sys.path.insert(0, os.path.join(SIM_DIR, "tools"))
import calibration  # noqa: E402
from calibration import predict, results_of  # noqa: E402
from real_builds import load, real_build  # noqa: E402

OUT = os.path.join(ROOT, "data", "estimates", "augment_items.json")
MIN_GAMES = 300        # a champion's games with the augment (the calibration's pair minimum)
MAX_CHAMPS = 12        # champions per augment
COVER = 0.8            # most-played champions until this share of the augment's games
OWN_SHARE = 0.005      # an item its players build: 0.5%+ of the champion's games (engine OWN_ITEM_SHARE)
TYPE_MIN = 0.2         # an extra item's damage type: at least this share of the champion's typed Legendary buys
MIN_FITS = 0.1         # an item shows in an augment's list when it fits champions with this share of its games
TOP_AUGS = 3           # the champion's other most-picked modeled augments in every run
# The real-data check that decides which augments the site lists (Nico 2026-11-30: test every change against real
# games before shipping). Holders' real builds are a weak, correlated signal, so the check only asks that they don't
# contradict the simulation: across 16.23, boosts agree with holders' build lift on 61 of 101 augments.
BY_CHAMP_TOP = 5       # each champion's best items kept for the "By champion" view (the site shows 3)
MIN_SPREAD = 0.1       # the augment reorders items by at least this many points (else it doesn't change the build)
CHECK_HOLDERS = 30     # an item's holder share counts once this many archived holders exist
CHECK_ITEMS = 8        # ...and the agreement once this many items have it
AGREE = 0.1            # rank agreement (Spearman) between boost and holders' build lift that counts as support
PAIR_TOP = 3           # or a confirmed follow pattern (augment-items.json) ranking in the top 3 counts as support


# Item Haste augments are simmed with lifelines and Zhonya's back between fights only as often as real fight gaps allow
# (scenario lifeline_ready_from_cooldown), so what haste does between fights counts.
HASTE_SET = "lifeline_ready_from_cooldown=1"
# One fight with every cooldown up at its start: what the augment does inside a fight only.
IN_FIGHT_SET = "ready_from_cooldown=0,lifeline_ready_from_cooldown=0"


def sim(champ, items, augs, trials, seed, sets=""):
    """One build's simulator results (calibration.results_of), or None when the run fails."""
    cmd = [os.environ.get("SIM", calibration.SIM_BIN), "--champ", champ, "--items", ",".join(items), "--trials", str(trials),
           "--seed", str(seed), "--threads", "1", "--json"] + (["--augs", ",".join(augs)] if augs else []) + \
          (["--set", sets] if sets else [])
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM_DIR)
    try:
        return results_of(json.loads(r.stdout)["builds"][0]["summary"])
    except (ValueError, KeyError, IndexError):
        return None


def read(path):
    with open(os.path.join(ROOT, path)) as f:
        return json.load(f)


def damage_type(item):
    roles = set(item.get("roles", []))
    return "ap" if "ap" in roles else "ad" if roles & {"ad", "crit", "lethality", "onhit"} else None


def archive_rates(path, aug_ids, by_id):
    """Per augment and item: holders, holders who built it, and the share of the same champions' players without the
    augment who built it (weighted by the holders' champion mix), from archived lobbies."""
    rows = json.load(open(path))
    with_a = defaultdict(lambda: defaultdict(int))     # aug -> champion -> holders
    built_a = defaultdict(lambda: defaultdict(int))    # aug -> item -> holders who built it
    champ_n = defaultdict(int)                          # champion -> players
    champ_aug = defaultdict(lambda: defaultdict(int))  # champion -> aug -> holders
    champ_item = defaultdict(lambda: defaultdict(int))  # champion -> item -> players who built it
    champ_aug_item = defaultdict(int)                   # (champion, aug, item) -> holders who built it
    for r in rows:
        c, items, augs = r["champion_id"], set(r.get("items_in_order") or []), set(r.get("augments") or [])
        champ_n[c] += 1
        for i in items:
            champ_item[c][i] += 1
        for a in augs & aug_ids:
            with_a[a][c] += 1
            champ_aug[c][a] += 1
            for i in items:
                built_a[a][i] += 1
                champ_aug_item[(c, a, i)] += 1
    out = {}
    for a in aug_ids:
        holders = sum(with_a[a].values())
        if not holders:
            continue
        per = {}
        for i, b in built_a[a].items():
            if i not in by_id:
                continue
            base = 0.0
            for c, h in with_a[a].items():
                n = champ_n[c] - champ_aug[c][a]
                if n > 0:
                    base += h * (champ_item[c][i] - champ_aug_item[(c, a, i)]) / n
            per[by_id[i]] = {"built": b, "base": round(base / holders, 3)}
        out[a] = {"holders": holders, "items": per}
    return out


def _ranks(v):
    order = sorted(range(len(v)), key=lambda i: v[i])
    r = [0] * len(v)
    for pos, i in enumerate(order):
        r[i] = pos
    return r


def spearman(a, b):
    ra, rb = _ranks(a), _ranks(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    den = (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** 0.5
    return sum((x - ma) * (y - mb) for x, y in zip(ra, rb)) / den if den else 0.0


def check(aug):
    """The real-data check for one augment's list: listed when it reorders items (MIN_SPREAD), real builds don't
    contradict it (agreement >= 0 where measurable, its best confirmed pair item in the top half), and something supports it (agreement >= AGREE, or a confirmed
    follow pattern in its top PAIR_TOP)."""
    xs, ys = [], []
    for it in aug["items"]:
        ar = it.get("archive")
        if ar and ar["holders"] >= CHECK_HOLDERS:
            xs.append(it["boost"])
            ys.append(ar["built"] / ar["holders"] - ar["base"])
    agree = round(spearman(xs, ys), 3) if len(xs) >= CHECK_ITEMS else None
    order = [it["key"] for it in sorted(aug["items"], key=lambda x: -(x["boost"] - x["se"]))]
    pairs = sorted(order.index(it["key"]) + 1 for it in aug["items"] if it.get("pair"))
    support = (agree is not None and agree >= AGREE) or (bool(pairs) and pairs[0] <= PAIR_TOP)
    # a confirmed follow pattern whose item lands in the bottom half contradicts it too
    contradicted = (agree is not None and agree < 0) or (bool(pairs) and pairs[0] > len(order) / 2)
    listed = aug["spread"] >= MIN_SPREAD and not contradicted and support
    return {"agreement": agree, "items_checked": len(xs), "pair_places": pairs, "listed": listed}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=120)
    ap.add_argument("--recheck", help="only redo the real-data check on an existing output file (rewritten in place)")
    ap.add_argument("--seeds", default="7,8,9,10", help="each seed is a separate set of fights; their spread is the noise")
    ap.add_argument("--augments", default="", help="simulator augment keys (default: every augment with champions)")
    ap.add_argument("--archive", default=os.environ.get("DEEPARAM_ARCHIVE_PLAYERS", ""))
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    if args.recheck:
        with open(args.recheck) as f:
            doc = json.load(f)
        for aug in doc["augments"].values():
            aug["check"] = check(aug)
            aug["by_champion"] = {c: v[:BY_CHAMP_TOP] for c, v in aug["by_champion"].items()}
        with open(args.recheck, "w") as f:
            json.dump(doc, f, indent=1)
            f.write("\n")
        n = sum(a["check"]["listed"] for a in doc["augments"].values())
        print(f"rechecked {args.recheck}: {n} of {len(doc['augments'])} augments listed", file=sys.stderr)
        return

    by_id, aug_by_id = load()
    items = read("simulator/data/items.json")["items"]
    augments = read("simulator/data/augments.json")["augments"]
    champs = {c["champion_id"]: c for c in read("simulator/data/champions.json")["champions"]}
    patch = read("data/aramhex/patches/index.json")["latest"]
    real_items = read(f"data/aramhex/patches/{patch}/items.json")
    real_augs = read(f"data/aramhex/patches/{patch}/augments.json")
    pairs = read("web/src/data/augment-items.json")["pairs"]
    lean = read("web/src/data/augment-lean-in.json")["pairs"]
    # Item Haste augments (Apex Inventor) interact only with items that have a cooldown (Nico 2026-12-06: "make sure
    # they actually interact"); every such item that fits the champion is tried, built or not.
    cooldowns = read("data/estimates/item_cooldowns.json")["cooldowns"]
    haste = {k for k, a in augments.items() if a.get("effects", {}).get("item_haste")}

    # The augment's own item ideas: confirmed follow patterns and lean-in items (simulator keys).
    extra = defaultdict(set)
    for p in pairs:
        if p["augment"] in aug_by_id and p["item"] in by_id:
            extra[aug_by_id[p["augment"]]].add(by_id[p["item"]])
    for aid, p in lean.items():
        if int(aid) in aug_by_id:
            extra[aug_by_id[int(aid)]].update(by_id[i] for i in p.get("items", []) if i in by_id)

    wanted = [a for a in args.augments.split(",") if a] or list(augments)
    by_aug = defaultdict(list)  # augment key -> [(champion, games)]
    for cid, table in real_augs.items():
        c = champs.get(int(cid))
        if not c or not c.get("role"):
            continue
        for xid, (g, _w) in table.items():
            k = aug_by_id.get(int(xid))
            if k in wanted and g >= MIN_GAMES:
                by_aug[k].append((c, g))

    jobs, plan = [], {}
    for a, cs in by_aug.items():
        cs.sort(key=lambda x: -x[1])
        total, chosen, acc = sum(g for _, g in cs), [], 0
        for c, g in cs:
            if len(chosen) >= MAX_CHAMPS or (chosen and acc >= COVER * total):
                break
            chosen.append((c, g))
            acc += g
        plan[a] = []
        for c, g in chosen:
            rb = real_build(c, by_id, aug_by_id)
            ri = real_items.get(str(c["champion_id"]))
            if not rb or not ri:
                continue
            build, top = rb
            others = [x for x in top if x != a][:TOP_AUGS]
            games = ri["all"][0]
            own = {by_id[int(i)] for i, (n, _w) in ri["items"].items()
                   if int(i) in by_id and items[by_id[int(i)]].get("slot") == "legendary" and n >= OWN_SHARE * games}
            typed = defaultdict(int)
            for i, (n, _w) in ri["items"].items():
                k = by_id.get(int(i))
                t = damage_type(items[k]) if k else None
                if t:
                    typed[t] += n
            tsum = sum(typed.values()) or 1
            fits_type = {t for t, n in typed.items() if n / tsum >= TYPE_MIN}
            cand = set(own)
            if a in haste:
                cand = {k for k in cand if k in cooldowns}
                cand |= {k for k in cooldowns if items.get(k, {}).get("slot") == "legendary" and damage_type(items[k]) in fits_type}
            for k in extra.get(a, ()):
                if k in items and items[k].get("slot") == "legendary" and (damage_type(items[k]) in fits_type or damage_type(items[k]) is None and k in own):
                    cand.add(k)
            plan[a].append({"champion": c["id"], "games": g, "build": build, "others": others})
            for k in sorted(cand):
                rest = [i for i in build if i != k]
                boots = [i for i in rest if items[i].get("slot") == "boots"][:1]
                base = boots + [i for i in rest if items[i].get("slot") != "boots"][:4]
                jobs.append((a, c["id"], c["role"], g, k, base, others))

    seeds = [int(x) for x in args.seeds.split(",")]
    cache = {}

    def run_sim(champ, build, augs, seed, sets=""):
        key = (champ, tuple(build), tuple(augs), seed, sets)
        if key not in cache:
            cache[key] = sim(champ, build, augs, args.trials, seed, sets)
        return cache[key]

    def run(j):
        a, champ, role, g, k, base, others = j
        sets = HASTE_SET if a in haste else ""
        per = []  # (with, without) per seed
        for seed in seeds:
            r = {}
            for tag, augs in (("with", others + [a]), ("without", others)):
                b, f = run_sim(champ, base, augs, seed, sets), run_sim(champ, base + [k], augs, seed, sets)
                if not b or not f:
                    return None
                r[tag] = predict(champ, role, f, b, kind="item")
            per.append((r["with"], r["without"]))
        boosts = [w - o for w, o in per]
        return {"augment": a, "champion": champ, "games": g, "item": k, "with": st.mean(w for w, _ in per),
                "without": st.mean(o for _, o in per), "seed_boosts": boosts}

    print(f"{len(plan)} augments, {len(jobs)} item runs, {args.trials} fights each", file=sys.stderr)
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        rows = [r for r in ex.map(run, jobs) if r]

    # Whether the simulator sees the interaction at all: the item alone, with and without the augment, on the same
    # seed. Items it doesn't (a cooldown it doesn't model yet, or one that never holds you back) are listed as
    # "between fights" and not ranked. Items it sees only between fights (a lifeline, Zhonya's or Heartsteel's stacks
    # back for more fights, from real fight gaps; Nico 2026-12-06) are ranked but marked projected.
    in_fight, projected = {}, set()
    for a in haste & set(plan):
        for k in {r["item"] for r in rows if r["augment"] == a}:
            def differs(sets):
                return any(run_sim(p["champion"], [k], [], seeds[0], sets) != run_sim(p["champion"], [k], [a], seeds[0], sets)
                           for p in plan[a])
            in_fight[(a, k)] = differs(HASTE_SET)
            if in_fight[(a, k)] and not differs(IN_FIGHT_SET):
                projected.add((a, k))

    archive = {}
    if args.archive and os.path.exists(args.archive):
        archive = archive_rates(args.archive, {augments[a]["id"] for a in plan}, by_id)

    pair_of = {(aug_by_id.get(p["augment"]), by_id.get(p["item"])): p for p in pairs}
    out = {}
    for a, cs in plan.items():
        if not cs:
            continue
        total = sum(c["games"] for c in cs)
        per_item = defaultdict(list)
        between = set()
        for r in rows:
            if r["augment"] == a:
                if in_fight.get((a, r["item"]), True):
                    per_item[r["item"]].append(r)
                else:
                    between.add(r["item"])
        lst = []
        for k, rs in per_item.items():
            w = sum(r["games"] for r in rs)
            boost = sum((r["with"] - r["without"]) * r["games"] for r in rs) / w
            # noise: the spread of the games-weighted boost between seeds, over the square root of their number
            by_seed = [sum(r["seed_boosts"][i] * r["games"] for r in rs) / w for i in range(len(seeds))]
            se = st.stdev(by_seed) / len(seeds) ** 0.5 if len(seeds) > 1 else 0.0
            row = {"id": items[k]["id"], "key": k, "boost": round(boost, 2), "se": round(se, 3),
                   "with": round(sum(r["with"] * r["games"] for r in rs) / w, 2),
                   "without": round(sum(r["without"] * r["games"] for r in rs) / w, 2),
                   "fits": round(w / total, 3), "champions": len(rs)}
            if a in haste:
                row["cooldown"] = cooldowns[k]
                if (a, k) in projected:
                    row["projected"] = True
            p = pair_of.get((a, k))
            if p:
                row["pair"] = {"rate": p["rate"], "base": p["base"], "holders": p["holders"], "payoff": p.get("payoff")}
            arch = archive.get(augments[a]["id"], {})
            if arch and k in arch["items"]:
                row["archive"] = {"holders": arch["holders"], "built": arch["items"][k]["built"], "base": arch["items"][k]["base"]}
            lst.append(row)
        lst.sort(key=lambda x: -x["boost"])
        by_champ = defaultdict(list)
        for r in rows:
            if r["augment"] == a and r["item"] in per_item:
                by_champ[r["champion"]].append({"id": items[r["item"]]["id"], "key": r["item"],
                                                "boost": round(r["with"] - r["without"], 2), "with": round(r["with"], 2)})
        out[str(augments[a]["id"])] = {
            "key": a, "name": augments[a]["name"], "games": total,
            "champions": [{"champion": c["champion"], "games": c["games"]} for c in cs],
            "items": [x for x in lst if x["fits"] >= MIN_FITS],
            "by_champion": {c: sorted(v, key=lambda x: -x["boost"])[:BY_CHAMP_TOP] for c, v in by_champ.items()},
            # how much the augment reorders items: the spread of its item boosts (points)
            "spread": round((sum((x["boost"] - sum(y["boost"] for y in lst) / len(lst)) ** 2 for x in lst) / len(lst)) ** 0.5, 3) if lst else 0,
        }
        if a in haste:
            # cooldowns it shortens that the simulator doesn't value yet: real, but not ranked
            out[str(augments[a]["id"])]["unranked"] = [{"id": items[k]["id"], "key": k, "cooldown": cooldowns[k]}
                                                       for k in sorted(between, key=lambda k: cooldowns[k])]
        out[str(augments[a]["id"])]["check"] = check(out[str(augments[a]["id"])])
    doc = {"patch": patch, "trials": args.trials, "seeds": seeds,
           "about": "Simulated: what each augment adds to each item, in expected win-rate points for the champions who take it "
                    "(shared calibration); see data/estimates/augment_items.py.",
           "augments": out}
    with open(args.out, "w") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")
    print(f"wrote {args.out}: {len(out)} augments", file=sys.stderr)


if __name__ == "__main__":
    main()
