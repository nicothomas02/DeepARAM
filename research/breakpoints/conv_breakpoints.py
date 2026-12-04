"""How a converting augment changes which item should come next (augment deep review 2026-11-28, Nico: "explore how
each augment can influence build. ADAPt makes Might anvils stronger, unlocks AD items like Manamune, Gunblade, Hubris,
and may allow Rabadon to be built earlier (find breakpoints)").

Same method as aug_breakpoints.py (simulator damage per second against the archive's median target at each legendary
decision), for the augments that convert one stat into another or scale with one (simulator effects ad_to_ap,
ap_to_ad, ad_to_as, as_to_ah, as_to_crit, hp_to_lethality, mana_to_ap...). No hand lists: the candidates at each
decision are the champion's own often-built damage items plus every item the augment's real holders pull into their
builds (web/src/data/augment-item-shift.json, build lift >= 3 pts, 50+ holders), so an item the augment "unlocks" is
tried even when the champion's players never build it.
    python3 research/breakpoints/conv_breakpoints.py [--out research/breakpoints/conv_sweep.jsonl] [--procs 4] [--fresh]
        [--augs conv|mech] [--shard K/N]
--augs opens (Nico 2026-11-29: "Infinity edge for karthus and twisted fate likely means they have adapt and jeweled
gauntlet, so other ad items shouldn't be rejected immediately. Also consider other augments like purist caster opening
more options like experimental hexplate"): the conversions plus Jeweled Gauntlet, with every legendary that carries the
stat the augment converts as a candidate too (OPENS: ADAPt -> AD items, Purist - Caster -> attack speed items...), not
only the ones players already build, so an item the augment opens is found even when nobody builds it yet.
--augs wide (Nico 2026-12-04: "not sure if there's enough item variety when augments might adjust what to go"): every
augment the simulator models, with every legendary of the champion's damage type as a candidate (not only what its
players or the augment's holders build), so an augment that re-prices any item is found; rare finds are "opened".
--augs mech: every other augment the simulator models (all except the flat-stat set of aug_breakpoints.py and the
conversions), the second batch of the per-augment build model. --shard K/N: champions K, K+N, ... only (GitHub matrix).
Estimated (simulator); conv_analyse.py checks each result against how real holders build.
"""
import json, os, sys
from multiprocessing import Pool
import aug_breakpoints as ab

CONV = {1205, 1206, 3058, 2018, 3018, 3063, 3059, 3094, 1056, 1129, 1030, 2016}
# the stat each conversion re-prices (its simulator effect: ad_to_ap reads AD, as_to_ah attack speed...), whose items it opens
OPENS = {1205: {"ad"}, 1206: {"ap"}, 3058: {"ad"}, 2018: {"as"}, 3018: {"as", "crit"}, 3063: {"hp"}, 3059: {"mana"}, 3094: {"hp"},
         1056: {"mana"}, 1129: {"as"}, 1030: {"ap"}, 2016: {"as", "mana"}, 1048: {"crit"}}
SLOTS = (2, 3, 4)
ab.STATE = {s: ab.STATE[s] for s in SLOTS}
MODE = sys.argv[sys.argv.index("--augs") + 1] if "--augs" in sys.argv else "conv"
WANT = ((lambda i: i in CONV) if MODE == "conv" else (lambda i: i in OPENS) if MODE == "opens" else (lambda i: i >= 1000) if MODE == "wide"
        else (lambda i: i >= 1000 and i not in CONV and i not in ab.STAT_AUGS))
AKEY = {a["id"]: a["key"] for a in ab.lst["augments"] if a.get("modeled") and WANT(a["id"])}
SHIFT = json.load(open(os.path.join(ab.ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
PULLS = {aid: [int(i) for i, v in SHIFT.get(str(aid), {}).items() if v[0] >= 0.03 and v[2] >= 50 and int(i) in ab.KEY]
         for aid in AKEY}
LEGEND = {i["id"] for i in ab.lst["items"] if i.get("modeled") and (i.get("cost") or i.get("gold") or 0) >= 2000} or set(ab.KEY)
_ITEMS = json.load(open(os.path.join(ab.ROOT, "simulator/data/items.json")))["items"]
STATS = {v["id"]: set(v.get("stats") or {}) for v in _ITEMS.values() if v.get("slot") == "legendary"}
# --augs opens: every legendary carrying the converted stat joins the candidates
OPENED = {aid: [i for i, st in STATS.items() if st & OPENS[aid] and i in ab.KEY] for aid in AKEY} if MODE == "opens" else {}


def dps_trials(champ, items, st, aug=None):
    lvl, hp, ar, mr = st
    cmd = [ab.SIM, "--champ", champ, "--items", ",".join(ab.KEY[i] for i in items), "--trials", "100", "--seed", "7", "--json",
           "--set", f"level={lvl},enemy_level={lvl},fixed_target=1,target_hp={hp},target_armor={ar},target_mr={mr},until_death=0"]
    if aug: cmd[5:5] = ["--augs", aug]
    out = ab.subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ab.SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]["mean_dps"]
    except Exception: return None


def job(f):
    b = json.load(open(os.path.join(ab.ROOT, "data/cn/builds", f)))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    champ = ab.names.get(int(b["id"])) if "id" in b else None
    if not champ or not core or any(i not in ab.KEY for i in core + boots): return []
    pool = set(ab.POOL.get(str(b["id"])) or [])
    augs = [(i, k) for i, k in AKEY.items() if k in pool]
    if not augs: return []
    want = ab.AP if any(ab.ROLE.get(i, set()) & ab.AP for i in core) else ab.AD
    others = [r["items"][0] for r in sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))]
    path = core + [x for x in others if x not in core and x in ab.KEY and ab.ROLE.get(x, set()) & want and x not in boots][:3]
    own = [r["items"][0] for r in it.get("other") or [] if r.get("games", 0) >= 2000]
    rows = []
    cache = {}
    def d(items, st, aug=None):
        k = (tuple(items), st, aug)
        if k not in cache: cache[k] = dps_trials(champ, items, st, aug)
        return cache[k]
    for s in SLOTS:
        if s - 1 >= len(path): break
        st = ab.STATE[s]
        y, base = path[s - 1], boots + path[: s - 1]
        for aid, ak in augs:
            cand = {x for x in own + PULLS[aid] if x in ab.KEY and x not in path and x not in boots and ab.ROLE.get(x, set()) & ab.DMG}
            cand |= {x for x in OPENED.get(aid, []) if x not in path and x not in boots}
            if MODE == "wide": cand |= {x for x in LEGEND if x in ab.KEY and x not in path and x not in boots and ab.ROLE.get(x, set()) & want}
            for x in sorted(cand):
                a0, p0, a1, p1 = d(base + [y], st), d(base + [x], st), d(base + [y], st, ak), d(base + [x], st, ak)
                if not all((a0, p0, a1, p1)): continue
                rows.append({"champ": champ, "id": b["id"], "slot": s, "aug": aid, "item": x, "vs": y,
                             "none": round(100 * (p0 / a0 - 1), 1), "with": round(100 * (p1 / a1 - 1), 1),
                             "pulled": x in PULLS[aid], "own": x in own, **({"opened": True} if (x in OPENED.get(aid, []) or MODE == "wide") and x not in own and x not in PULLS[aid] else {})})
    return rows


if __name__ == "__main__":
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(os.path.dirname(__file__), "conv_sweep.jsonl")
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    done = set()
    if os.path.exists(out) and "--fresh" not in sys.argv:
        done = {json.loads(l)["id"] for l in open(out) if l.strip()}
    files = [f for f in sorted(os.listdir(os.path.join(ab.ROOT, "data/cn/builds"))) if f.endswith(".json") and f[:-5].isdigit() and int(f[:-5]) not in done]
    if "--shard" in sys.argv:
        k, n = map(int, sys.argv[sys.argv.index("--shard") + 1].split("/"))
        files = files[k::n]
    with open(out, "w" if "--fresh" in sys.argv else "a") as fh, Pool(procs) as p:
        for i, rows in enumerate(p.imap_unordered(job, files)):
            for r in rows: fh.write(json.dumps(r) + "\n")
            fh.flush()
            if i % 10 == 0: print(f"{i + 1}/{len(files)}", file=sys.stderr, flush=True)
