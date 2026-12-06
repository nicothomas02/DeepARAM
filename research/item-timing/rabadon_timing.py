"""When should Rabadon's Deathcap be bought? Nico 2026-12-04: "builds should dynamically find when best to build
rabadon". Rabadon's multiplies Ability Power (+30%), so it pays more the more AP you already have; the slot it should
take depends on this game's AP, not a fixed place.

For every champion whose players build Rabadon's (data/cn/builds 'other', 1,000+ games), its path (top core + boots,
then its players' most built AP items; Rabadon's taken out), and at each legendary decision 1..6 (archive state per
decision, five-enemy team fights, the role's fitted score as converter_timing.py: UT_SCORE=role) compare
    base + Rabadon's   vs   base + the planned item there
while adding extra AP on top of the base build (simulator bonus_ap, which Rabadon's multiplies like any AP: 0 to 250).
Per slot: wins_from = the least extra AP at which Rabadon's clearly beats the planned item (lead past FLOOR and twice
its seed noise, upgrade_timing.need), loses_to = the most extra AP at which it clearly loses; ap = the base build's AP
at that decision (the "usual" AP the engine compares this game's live AP with).
    SIM=... UT_SCORE=role python3 research/item-timing/rabadon_timing.py [--out research/item-timing/rabadon_timing.jsonl]
        [--json web/src/data/rabadon-timing.json] [--procs 4]
Estimated (simulator).
"""
import json, os, sys, subprocess
from multiprocessing import Pool
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "breakpoints"))
import upgrade_timing as ut

RAB = 3089
GRID = [0, 40, 80, 120, 180, 250]
EXTRA = {"bonus_ap": 0}


def summary(champ, items, st, aug=None):
    lvl = st[0]
    cmd = [ut.SIM, "--champ", champ, "--items", ",".join(ut.KEY[i] for i in items), "--trials", str(ut.TRIALS), "--seed", str(ut.SEED), "--json",
           "--set", f"level={lvl},enemy_level={lvl},team_size=5,bonus_ap={EXTRA['bonus_ap']}"]
    if aug: cmd[5:5] = ["--augs", aug]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ut.SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]
    except Exception: return None


ut.summary = summary


def sheet_ap(champ, items, lvl):
    out = subprocess.run([ut.SIM, "--champ", champ, "--items", ",".join(ut.KEY[i] for i in items), "--sheet", "--set", f"level={lvl}"],
                         capture_output=True, text=True, cwd=os.path.dirname(ut.SIM))
    try: return round(json.loads(out.stdout)["sheet"]["abilityPower"])
    except Exception: return None


def job(f):
    b = json.load(open(os.path.join(ut.ROOT, "data/cn/builds", f)))
    it = b.get("items") or {}
    other = sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))
    if next((r.get("games", 0) for r in other if r["items"][0] == RAB), 0) < 1000: return None
    core = [i for i in ((it.get("core") or [{}])[0].get("items") or [])[:3]]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    champ = ut.names.get(int(b["id"])) if "id" in b else None
    if not champ or not core or any(i not in ut.KEY for i in core + boots) or RAB not in ut.KEY: return None
    planned = core.index(RAB) + 1 if RAB in core else None
    path = [i for i in core if i != RAB]
    path += [x for x in (r["items"][0] for r in other) if x not in path and x != RAB and x in ut.KEY and ut.ROLE.get(x, set()) & ut.AP and x not in boots][: 6 - len(path)]
    if planned is None:  # where its players have it: the n-th most built AP legendary
        ranked = [x for x in (r["items"][0] for r in other) if x in ut.KEY and ut.ROLE.get(x, set()) & ut.AP and x not in boots]
        planned = min(6, ranked.index(RAB) + 1) if RAB in ranked else None
    r = {"champ": champ, "id": int(b["id"]), "path": path, "planned": planned, "slots": {}}
    for s, st in ut.STATE.items():
        if s - 1 >= len(path): break
        base = boots + path[: s - 1]
        row = {"ap": sheet_ap(champ, base, st[0]), "lead": {}}
        wins = loses = None
        for x in GRID:
            EXTRA["bonus_ap"] = x
            m, se = ut.rel2(champ, base, RAB, path[s - 1], st, both=True)
            if m is None: break
            row["lead"][x] = [m, se]
            if m >= ut.need(se) and wins is None: wins = x
            if m <= -ut.need(se): loses = x
        EXTRA["bonus_ap"] = 0
        row["wins_from"], row["loses_to"] = wins, loses
        r["slots"][s] = row
    return r


if __name__ == "__main__":
    arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    out, js, procs = arg("--out", os.path.join(os.path.dirname(os.path.abspath(__file__)), "rabadon_timing.jsonl")), arg("--json", None), int(arg("--procs", "4"))
    files = sorted(os.listdir(os.path.join(ut.ROOT, "data/cn/builds")))
    rows = []
    with open(out, "w") as fo, Pool(procs) as pool:
        for r in pool.imap_unordered(job, files):
            if not r: continue
            rows.append(r); fo.write(json.dumps(r) + "\n"); fo.flush()
            print(r["champ"], r["planned"], {s: (v["wins_from"], v["loses_to"]) for s, v in r["slots"].items()}, flush=True)
    if js:
        about = ("Rabadon's Deathcap timing by this game's Ability Power (research/item-timing/rabadon_timing.py). Per champion "
                 "and legendary slot 1-6: ap = the usual build's AP at that decision, from = the least extra AP over it at which "
                 "Rabadon's clearly beats the planned item there in five-enemy fights (role score), to = the most extra AP at "
                 "which it clearly loses (null: never within 0-250). Estimated (simulator).")
        champs = {str(r["id"]): {"planned": r["planned"], "slots": [[v["ap"], v["wins_from"], v["loses_to"]] for _, v in sorted(r["slots"].items())]} for r in sorted(rows, key=lambda r: r["id"])}
        json.dump({"about": about, "champions": champs}, open(js, "w"), indent=0)
