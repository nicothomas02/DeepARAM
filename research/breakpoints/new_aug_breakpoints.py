"""Item breakpoints for the augments newly modeled in the thread "Model unmodeled augments' build effects" (2026-11-28):
does holding One Hit Wonder, Mercy's Strike, Mad Scientist, RISE or Arcane Axiom change which item should come next?
Same method as aug_breakpoints.py (base + x vs base + the planned item y at legendary decisions 2..6, with and without
the augment, flip = |rel| >= MARGIN on opposite sides), with two changes these augments need:
  - real five-enemy team fights at each decision's level (team_size=5, enemies die), so kill effects (RISE, Arcane Axiom)
    can happen; same seeds = same fights
  - candidate items x of any role its players build 2,000+ times (the 8 most built) (heal and shield power and haste items count here)
    python3 research/breakpoints/new_aug_breakpoints.py [--out research/breakpoints/new_aug_sweep.jsonl] [--procs 4] [--count]
Estimated (simulator).
"""
import json, os, subprocess, sys
from functools import lru_cache
from multiprocessing import Pool
import aug_breakpoints as ab

ab.SIM = os.environ.get("SIM", ab.SIM)  # a copy, so rebuilding the simulator mid-sweep is safe
NEW = {3060: "one_hit_wonder", 2133: "mercys_strike", 1053: "mad_scientist", 3159: "rise", 3118: "arcane_axiom"}
TRIALS = 300
ALTS = 8  # the 8 most built candidates per champion


@lru_cache(maxsize=None)
def _dps(champ, items, st, aug):
    lvl = st[0]
    cmd = [ab.SIM, "--champ", champ, "--items", ",".join(ab.KEY[i] for i in items), "--trials", str(TRIALS), "--seed", "7",
           "--json", "--set", f"level={lvl},enemy_level={lvl},team_size=5"]
    if aug: cmd[5:5] = ["--augs", aug]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ab.SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]["mean_dps"]
    except Exception: return None


def dps(champ, items, st, aug=None):  # base + y is shared by every x at a slot: run it once
    return _dps(champ, tuple(items), tuple(st), aug)


def rel(champ, base, x, y, st, aug=None):
    a, p = dps(champ, base + [y], st, aug), dps(champ, base + [x], st, aug)
    return round(100 * (p / a - 1), 1) if a and p else None


def plan(f):
    b = json.load(open(os.path.join(ab.ROOT, "data/cn/builds", f)))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    champ = ab.names.get(int(b["id"])) if "id" in b else None
    if not champ or not core or any(i not in ab.KEY for i in core + boots): return None
    pool = set(ab.POOL.get(str(b["id"])) or [])
    augs = [(i, k) for i, k in NEW.items() if k in pool]
    if not augs: return None
    want = ab.AP if any(ab.ROLE.get(i, set()) & ab.AP for i in core) else ab.AD
    others = [r["items"][0] for r in sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))]
    path = core + [x for x in others if x not in core and x in ab.KEY and ab.ROLE.get(x, set()) & want and x not in boots][:3]
    alts = [r["items"][0] for r in it.get("other") or [] if r.get("games", 0) >= 2000]
    alts = [x for x in alts if x not in path and x in ab.KEY and x not in boots][:ALTS]
    return champ, boots, path, alts, augs


def job(f):
    p = plan(f)
    if not p: return []
    champ, boots, path, alts, augs = p
    rows = []
    for s, st in ab.STATE.items():
        if s - 1 >= len(path): break
        y, base = path[s - 1], boots + path[: s - 1]
        for x in alts:
            r0 = rel(champ, base, x, y, st)
            if r0 is None: continue
            row = {"champ": champ, "slot": s, "item": ab.KEY[x], "vs": ab.KEY[y], "none": r0, "with": {}}
            for aid, ak in augs: row["with"][ak] = rel(champ, base, x, y, st, ak)
            row["flips"] = [k for k, v in row["with"].items() if v is not None and
                            ((r0 <= -ab.MARGIN and v >= ab.MARGIN) or (r0 >= ab.MARGIN and v <= -ab.MARGIN))]
            rows.append(row)
    return rows


if __name__ == "__main__":
    files = []
    for f in sorted(os.listdir(os.path.join(ab.ROOT, "data/cn/builds"))):
        try:
            if "id" in json.load(open(os.path.join(ab.ROOT, "data/cn/builds", f))): files.append(f)
        except ValueError: pass
    if "--count" in sys.argv:
        n = 0
        for f in files:
            p = plan(f)
            if p: n += sum((len(p[3]) + 1) * (1 + len(p[4])) for s in ab.STATE if s - 1 < len(p[2]))
        print("sim runs", n); sys.exit()
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), "new_aug_sweep.jsonl")
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    with open(out, "w") as fo, Pool(procs) as pool:
        for n, rows in enumerate(pool.imap_unordered(job, files)):
            for r in rows: fo.write(json.dumps(r) + "\n")
            fo.flush(); print(n, len(files), len(rows), flush=True)
