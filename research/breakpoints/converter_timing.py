"""Converter-item timing: with a converter augment, from which legendary slot does its item pay on this champion?
Nico 2026-11-29: "make sure double tap rushing runaan actually makes use of on-hits making up for lost damage while
accounting for crit chance frequency". The engine's converterItems rule puts the augment's item (web/src/data/
augment-converters.json, e.g. Double Tap -> Blade of the Ruined King, Kraken Slayer, Runaan's Hurricane) in the core
and buys it next. This checks that call with the simulator, the same method as upgrade_timing.py: for every champion
whose Mayhem pool has the augment, its path (data/cn/builds: top core + boots, later slots from its players' most built
items of the same damage type), and at each legendary decision 1..6 (archive state per decision, five-enemy team
fights) compare simulated damage per second of
    base + X   vs   base + the planned item y
with and without the augment, for every converter item X (all of them, whether or not its players build it). X "wins"
at a slot when it beats y by MARGIN %. slot = the first slot X wins with the augment (null: never in six); "planned"
means X is the path's item there. gain = the mean of what the augment adds to X's lead over y across the slots (with -
none, pts): the augment re-prices X on this champion only when gain >= MARGIN (a mean, so one noisy slot doesn't count). Crit chance frequency is the simulator's own: every attack rolls crit at the build's crit
chance (Double Tap adds 25%), and Double Tap's second on-hit applies only on a basic attack that crits (augment text:
"Basic attacks that critically strike apply on-hit effects an additional time"), so Runaan's bolts don't double.
    python3 research/breakpoints/converter_timing.py [--aug double_tap] [--out research/breakpoints/converter_timing.jsonl]
        [--procs 4] [--json web/src/data/converter-timing.json]
Estimated (simulator).
"""
import json, os, sys
from multiprocessing import Pool
import upgrade_timing as ut

AUG = sys.argv[sys.argv.index("--aug") + 1] if "--aug" in sys.argv else "double_tap"
AID = ut.AUGS[AUG]["id"]
CONV = json.load(open(os.path.join(ut.ROOT, "web/src/data/augment-converters.json")))["pairs"]
ITEMS = [i for i in CONV[str(AID)]["items"] if i in ut.KEY]


def job(f):
    b = json.load(open(os.path.join(ut.ROOT, "data/cn/builds", f)))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    champ = ut.names.get(int(b["id"])) if "id" in b else None
    if not champ or not core or any(i not in ut.KEY for i in core + boots): return []
    if AUG not in set(ut.POOL.get(str(b["id"])) or []): return []
    want = ut.AP if any(ut.ROLE.get(i, set()) & ut.AP for i in core) else ut.AD
    other = sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))
    path = core + [x for x in (r["items"][0] for r in other) if x not in core and x in ut.KEY and ut.ROLE.get(x, set()) & want and x not in boots][:3]
    built = {r["items"][0]: r.get("games", 0) for r in other}
    for c in (it.get("core") or []):
        for i in c.get("items") or []: built[i] = built.get(i, 0) + c.get("games", 0)
    rows = []
    for x in ITEMS:
        row = {"champ": champ, "id": b["id"], "aug": AID, "item": x, "path": [ut.KEY[i] for i in path], "games": built.get(x, 0), "slots": {}}
        for s, st in ut.STATE.items():
            if s - 1 >= len(path) or x in path[: s - 1]: break
            y, base = path[s - 1], boots + path[: s - 1]
            if y == x:
                row["slots"][s] = "planned"
                continue
            (n, ns), (w, ws) = ut.rel2(champ, base, x, y, st), ut.rel2(champ, base, x, y, st, AUG)
            row["slots"][s] = {"vs": ut.KEY[y], "none": n, "none_se": ns, "with": w, "with_se": ws}
        def first(k):
            for s, v in row["slots"].items():
                if v == "planned" or (v.get(k) is not None and v[k] >= ut.need(v.get(k + "_se"))): return s
            return None
        row["slot"], row["slot_none"] = first("with"), first("none")
        d = [v for v in row["slots"].values() if v != "planned" and v["with"] is not None and v["none"] is not None]
        row["gain"] = round(sum(v["with"] - v["none"] for v in d) / len(d), 1) if d else None
        # its seed noise: the slots' with and none errors combined (each slot's runs are independent seeds' means)
        row["se"] = round(sum(v["with_se"] ** 2 + v["none_se"] ** 2 for v in d) ** 0.5 / len(d), 2) if d else None
        rows.append(row)
    return rows


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(here, "converter_timing.jsonl")
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    files = [f for f in sorted(os.listdir(os.path.join(ut.ROOT, "data/cn/builds"))) if f.endswith(".json") and f[:-5].isdigit()]
    keep = [l for l in open(out) if json.loads(l)["aug"] != AID] if os.path.exists(out) else []
    rows = []
    with open(out, "w") as fo, Pool(procs) as pool:
        fo.writelines(keep)
        for n, rs in enumerate(pool.imap_unordered(job, files)):
            for r in rs: fo.write(json.dumps(r) + "\n"); rows.append(r)
            fo.flush()
    print(f"{len(rows)} rows", file=sys.stderr)
    if "--json" in sys.argv:
        dest = sys.argv[sys.argv.index("--json") + 1]
        data = json.load(open(dest)) if os.path.exists(dest) else {"augments": {}}
        data["about"] = ("Converter items' simulator timing per champion (research/breakpoints/converter_timing.py, 5-enemy fights, decisions 1-6; "
                         "estimated). slot = first legendary slot the item clearly beats the planned one with the augment (mean of 4 seeds above "
                         "both 1% and twice its seed noise), without = without it (null: never); gain = the mean of what the augment adds to its "
                         "lead over the planned item across slots (pts), se = its seed noise. The engine's converterTiming rule adds a listed "
                         "item only when gain clears the same bar and buys it from its slot.")
        data["made"] = __import__("datetime").date.today().isoformat()
        data["augments"][str(AID)] = {}
        for r in sorted(rows, key=lambda r: (r["champ"], r["item"])):
            data["augments"][str(AID)].setdefault(r["champ"].lower(), {})[str(r["item"])] = {"slot": r["slot"], "without": r["slot_none"], "gain": r["gain"], "se": r["se"]}
        json.dump(data, open(dest, "w"), indent=1)
