"""Upgrade-item timing: with an "Upgrade X" augment, from which legendary slot should X be built?
Simulator math for Nico's question (2026-11-28: "find breakpoints for this item to calculate when it should be built").

For every champion (data/cn/builds: top core + boots, later slots from its players' most built items of the same damage
type, as aug_breakpoints.py) whose Mayhem pool (simulator/data/augment_pools.json) has an Upgrade augment the simulator
models, and whose players build the upgraded item, at each legendary decision 1..6 (archive state per decision) compare
simulated damage per second of
    base + X   vs   base + the planned item y
without and with the augment. X "wins" at a slot when it beats y by MARGIN %. The breakpoint is the first slot where X
wins with the augment (breakpoint_none: without it); "planned" means X is already the path's item at that slot. Fights
are five-enemy team fights at each decision's level (not one fixed target), so area (Ravenous, Stormsurge)
and execute (Collector) upgrades count.
    python3 research/breakpoints/upgrade_timing.py [--out research/breakpoints/upgrade_timing.jsonl] [--procs 4] [--only aug_key]
Estimated (simulator). upgrade_analyse.py compares the breakpoints with how early real holders build X
(web/src/data/augment-item-shift.json, early pull).
"""
import json, subprocess, sys, os, glob, statistics
from multiprocessing import Pool
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIM = os.environ.get("SIM") or os.path.join(ROOT, "simulator", "mayhem_sim")  # SIM: a copy, safe from rebuilds
# decision -> (level, enemy HP, armor, MR), as aug_breakpoints.py (archive state per legendary decision)
STATE = {1: (1, 621, 29.6, 36.4), 2: (6, 1321, 53.0, 44.0), 3: (10, 2068, 75.8, 54.0), 4: (13, 2758, 98.4, 64.0), 5: (16, 3331, 118.4, 73.4), 6: (17, 3725, 132.6, 81.8)}
# Rules audit 2026-11-29, row 1: "X wins" used to mean a lead of MARGIN 2% at one seed (600 trials). Now each comparison
# runs SEEDS seeds (each seed = one set of drawn fights, the same for both builds) and X wins when the mean lead beats
# both its own seed noise (2 standard errors, seed_noise.py: one 600-trial seed swings by 0.7 pts at the median, 1.5 at
# the 90th percentile, so 17 of the 45 opens kept at seed 7 failed at another seed) and FLOOR, the smallest gap at
# which the simulator orders a champion's items the way real games do clearly more often than a coin flip
# (research/deep-review/sim-vs-real/item-margin.json: under 0.5% 48%, 0.5-1% 55% (95% low 49%), 1-2% 59% (low 55%)).
# UT_SEEDS=7 UT_TRIALS=600 gives the old single-seed run; MARGIN is kept for scripts that still use it.
MARGIN = 2.0
FLOOR = 1.0
TRIALS = int(os.environ.get("UT_TRIALS", "300"))
SEEDS = [int(x) for x in os.environ.get("UT_SEEDS", "7,8,9,10").split(",")]
SEED = SEEDS[0]
DMG = {"ap", "ad", "crit", "lethality", "ability_ad", "onhit", "ap_onhit", "bruiser"}
AP, AD = {"ap", "ap_onhit"}, {"ad", "crit", "lethality", "ability_ad", "onhit", "bruiser"}
lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=os.path.dirname(SIM)).stdout)
KEY = {i["id"]: i["key"] for i in lst["items"] if i.get("modeled")}
ID = {v: k for k, v in KEY.items()}
ROLE = {i["id"]: set(i.get("roles") or [i.get("role")]) for i in lst["items"]}
AUGS = json.load(open(os.path.join(ROOT, "simulator/data/augments.json")))["augments"]
SPELLBLADE = {ID[k] for k in ("trinity", "lich_bane", "essence_reaver", "iceborn", "dusk_and_dawn") if k in ID}
# Upgrade augments with a simulator effect: augment key -> items it upgrades (simulator ids)
UPG = {}
for k, a in AUGS.items():
    if not k.startswith("upgrade_") or not (a.get("effects") or a.get("stats")): continue
    if a.get("requires_item"): UPG[k] = (a["id"], {ID[a["requires_item"]]})
    elif k == "upgrade_sheen": UPG[k] = (a["id"], SPELLBLADE)
POOL = json.load(open(os.path.join(ROOT, "simulator/data/augment_pools.json")))["pools"]
DD = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/champion.json")), key=lambda p: [int(x) for x in p.split("/dd/")[1].split("/")[0].split(".")])[-1]
names = {int(v["key"]): k for k, v in json.load(open(DD))["data"].items()}


# UT_SCORE=role (Nico 2026-11-29: "pure dps isn't only consideration"): compare items by the champion role's fitted
# score (web/src/data/item-purpose.json, fitted on real item lifts) over damage per fight, time alive, damage taken,
# mitigated, healing, shielding, heals and shields on allies and CC, each as a relative change, instead of damage per
# second alive (which never credits staying alive). Fighters, assassins and marksmen fit to damage alone, so for them
# this is damage per fight: an item that keeps you alive longer now counts through the damage you get to deal.
SCORE = os.environ.get("UT_SCORE", "dps")
WEIGHTS = {r: v["weights"] for r, v in json.load(open(os.path.join(ROOT, "web/src/data/item-purpose.json")))["roles"].items()}
CROLE = {c["id"].lower(): c.get("role") for c in json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))["champions"]}
# Each side metric's change is taken against max(the planned build's own value, the shared calibration's floor share of
# the role's typical value) (simulator/analysis/calibration.json: scale_floor 0.25 of role_scales, as calibration.py
# floors its scales). A plain relative change exploded on a metric the planned build barely produces: Ahri with Upgrade
# Sheen, healing 8 -> 296 (+3,600%) times the mage healing weight was +548 of a +745 score with damage only +3
# (simulator thread, 2026-12-06); with the floor (84 for mages), +50: she gains most of a typical mage's healing.
# Damage, which every build produces, keeps its plain relative change: the role's typical damage is a late fight's
# (marksman 10,322), and Jinx deals 1,147 per fight at her 2nd item, so a floor there would shrink early damage changes
# for damage-only roles. (Was left uncapped at first: the cap belongs to calibration.py's per-champion scales, and
# here it would hide real doublings (Critical Healing roughly doubles Karma's heals and shields out with Rite of Ruin,
# +117% against +56% without it, which real holders back: +14 pts, z 15.8; with the cap it no longer opened).)
_CAL = json.load(open(os.path.join(ROOT, "simulator/analysis/calibration.json")))
# 2026-12-06 evening: capped at the calibration's clip after all (simulator thread: Karthus with ADAPt, Endless Hunger for
# Void Staff, healing 37 -> 2,331 with damage -10% scored +556%; calibration.py change() caps each result at +-clip, so the
# two scorers can't drift). Karma's Critical Healing Rite of Ruin no longer depends on the uncapped doubling: its path
# plans Rite of Ruin itself now.
ROLE_SCALE, SCALE_FLOOR, CLIP = _CAL.get("role_scales", {}), _CAL.get("scale_floor", 0.0), _CAL.get("clip")
# A role whose typical fight has none of a metric (tanks' healing, every role's shielding but supports') takes the median
# of the roles that have it: with a zero floor, Blitzcrank with Upgrade Sheen still scored +580.
METRIC = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
          "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds"}
# Which way is better in an item choice: more damage, time alive, mitigation, healing, shielding, heals out, CC; less
# damage taken. Weights fitted the other way (correlations with winning) are left out of item choices.
DIRECTION = {"damage": 1, "alive": 1, "taken": -1, "mitigated": 1, "healing": 1, "shielding": 1, "heal_shield_out": 1, "cc": 1}
# self-healing and shield soak, measured as health (against the fight's damage taken)
HEALTH_TERMS = {"healing", "shielding"}
_ANY = {m: statistics.median(v) for m in METRIC if (v := [s[m] for s in ROLE_SCALE.values() if s.get(m, 0) > 0])}


def summary(champ, items, st, aug=None):
    lvl, hp, ar, mr = st
    cmd = [SIM, "--champ", champ, "--items", ",".join(KEY[i] for i in items), "--trials", str(TRIALS), "--seed", str(SEED), "--json",
           "--set", f"level={lvl},enemy_level={lvl},team_size=5"]
    if aug: cmd[5:5] = ["--augs", aug]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]
    except Exception: return None


def dps(champ, items, st, aug=None):
    lvl, hp, ar, mr = st
    # a real 5-enemy fight (drawn team, dying) so area and execute upgrades count; same seeds = same fights
    cmd = [SIM, "--champ", champ, "--items", ",".join(KEY[i] for i in items), "--trials", str(TRIALS), "--seed", str(SEED), "--json",
           "--set", f"level={lvl},enemy_level={lvl},team_size=5"]
    if aug: cmd[5:5] = ["--augs", aug]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]["mean_dps"]
    except Exception: return None


def rel2(champ, base, x, y, st, aug=None, both=False):
    """(mean lead of base + x over base + y in %, its standard error) over SEEDS; (None, None) if a run failed. both: count a
    role metric only where both builds produce it (for items of different kinds, where one side's small side effect, such
    as Cryptbloom's 33 healing against none, would otherwise count as a -100% change)."""
    global SEED
    v = []
    for s in SEEDS:
        SEED = s
        r = rel1(champ, base, x, y, st, aug, both)
        if r is None: return None, None
        v.append(r)
    SEED = SEEDS[0]
    se = (sum((a - sum(v) / len(v)) ** 2 for a in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else 0.0
    return round(sum(v) / len(v), 2), round(se, 2)


def need(se):
    """The lead a comparison must reach to count as clear: FLOOR, or twice its seed noise if that is larger."""
    return max(FLOOR, 2 * (se or 0))


def rel(champ, base, x, y, st, aug=None):
    return rel2(champ, base, x, y, st, aug)[0]


def rel1(champ, base, x, y, st, aug=None, both=False):
    if SCORE == "role":
        w = WEIGHTS.get(CROLE.get(champ.lower()) or "", {"damage": 1.0})
        a, p = summary(champ, base + [y], st, aug), summary(champ, base + [x], st, aug)
        if not a or not p: return None
        # relative change of each weighted metric (a metric the planned build doesn't produce adds nothing)
        on = lambda m: a.get(METRIC[m], 0) > 0 and (not both or p.get(METRIC[m], 0) > 0)
        typical = ROLE_SCALE.get(CROLE.get(champ.lower()) or "", {})
        # no credit for doing less: a fitted weight whose sign says less damage, healing or time alive (or more damage
        # taken) is better counts for nothing in an item choice (Nico 2026-12-06: Runaan's "won" on Soraka with Critical
        # Healing while her heals and shields fell 1,447 -> 1,160, because the support weights for damage and healing are
        # negative: real supports who deal damage lose, which says nothing about an item that makes her do less)
        w = {m: wt for m, wt in w.items() if wt * DIRECTION.get(m, 1) > 0}
        def ch(m):
            # your own healing and the damage your shields soak are health: counted against the damage you take in the
            # fight, as "taken" and "mitigated" are, not against the planned build's own healing (Nico 2026-12-06:
            # Spirit Visage on Syndra with Ravenous Bind doubled 54 healing to 108, a +100% that outweighed -13% damage;
            # 54 of 1,145 damage taken is +5%)
            if m in HEALTH_TERMS:
                x = (p[METRIC[m]] - a[METRIC[m]]) / max(a[METRIC["taken"]], a[METRIC[m]], 1.0)
                return max(-CLIP, min(CLIP, x)) if CLIP else x
            floor = 0.0 if m == "damage" else SCALE_FLOOR * (typical.get(m) or _ANY.get(m, 0.0))
            x = (p[METRIC[m]] - a[METRIC[m]]) / max(a[METRIC[m]], floor)
            return max(-CLIP, min(CLIP, x)) if CLIP else x
        return round(100 * sum(wt * ch(m) for m, wt in w.items() if wt and on(m))
                     / max(sum(abs(wt) for m, wt in w.items() if wt and on(m)), 1e-9), 1)
    a, p = dps(champ, base + [y], st, aug), dps(champ, base + [x], st, aug)
    return round(100 * (p / a - 1), 1) if a and p else None


def job(f):
    b = json.load(open(os.path.join(ROOT, "data/cn/builds", f)))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    champ = names.get(int(b["id"])) if "id" in b else None
    if not champ or not core or any(i not in KEY for i in core + boots): return []
    pool = set(POOL.get(str(b["id"])) or [])
    want = AP if any(ROLE.get(i, set()) & AP for i in core) else AD
    other = sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))
    others = [r["items"][0] for r in other]
    path = core + [x for x in others if x not in core and x in KEY and ROLE.get(x, set()) & want and x not in boots][:3]
    built = {r["items"][0]: r.get("games", 0) for r in other}
    for c in (it.get("core") or []):
        for i in c.get("items") or []: built[i] = built.get(i, 0) + c.get("games", 0)
    rows = []
    for ak, (aid, targets) in UPG.items():
        if ak not in pool: continue
        cands = sorted((x for x in targets if x in KEY and (x in path or built.get(x, 0) >= 500)), key=lambda x: -built.get(x, 0))
        if not cands: continue
        x = cands[0]
        row = {"champ": champ, "aug": ak, "item": KEY[x], "path": [KEY[i] for i in path], "slots": {}}
        for s, st in STATE.items():
            if s - 1 >= len(path): break
            if x in path[: s - 1]: break
            y, base = path[s - 1], boots + path[: s - 1]
            if y == x:
                row["slots"][s] = "planned"
                continue
            (n, ns), (w, ws) = rel2(champ, base, x, y, st), rel2(champ, base, x, y, st, ak)
            row["slots"][s] = {"vs": KEY[y], "none": n, "none_se": ns, "with": w, "with_se": ws}
        def first(k):
            for s, v in row["slots"].items():
                if v == "planned" or (v.get(k) is not None and v[k] >= need(v.get(k + "_se"))): return s
            return None
        row["breakpoint"], row["breakpoint_none"] = first("with"), first("none")
        rows.append(row)
    return rows


if __name__ == "__main__":
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), "upgrade_timing.jsonl")
    procs = int(sys.argv[sys.argv.index("--procs") + 1]) if "--procs" in sys.argv else 4
    files = sorted(os.listdir(os.path.join(ROOT, "data/cn/builds")))
    def ok(f):
        try: return "id" in json.load(open(os.path.join(ROOT, "data/cn/builds", f)))
        except ValueError: return False
    files = [f for f in files if ok(f)]
    # --only aug_key: recompute that augment's rows and keep the others already in the output
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    keep = []
    if only:
        for k in list(UPG):
            if k != only: del UPG[k]
        if os.path.exists(out): keep = [l for l in open(out) if json.loads(l)["aug"] != only]
    with open(out, "w") as fo, Pool(procs) as pool:
        fo.writelines(keep)
        for n, rows in enumerate(pool.imap_unordered(job, files)):
            for r in rows: fo.write(json.dumps(r) + "\n")
            fo.flush(); print(n, len(files), len(rows), flush=True)
