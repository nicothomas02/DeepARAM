"""What an Ornn Masterwork (also King Me's upgrade) is worth on each item of each champion's build, from the
simulator: the item gets 1,000 gold of its own upgradeable stats, split evenly (Ornn's bin 16.23: AD 35 gold, AP 20,
health 2.66, armor 20, MR 18, ability haste 31.25, 1% attack speed 30). The slot-1 cue (engine rule slotFirst) keeps
the owned legendary with the biggest gain in inventory slot 1, where all three upgrades land.

Per champion: its most common simulator build (simulator/viewer/replay-data/common-builds.json), at the mid stage
(level 13, first four items, two augments) and the late stage (level 18, six items, four augments) of
champion_upgrades.py, scored with its role-weighted gain (damage, healing/shielding and crowd control per second
alive, plus time alive). Two seeds. Items the game won't upgrade (Mejai's, Tear items, support items) are left out.

Run: make -C simulator mayhem_sim && python3 research/slot-first/masterwork_value.py
Writes web/src/data/masterwork-value.json: champion (engine champKey) -> base item id -> gain (log points x 100, mean of stages) and se.
"""
import json, os, statistics, sys
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
import champion_upgrades as cu

GOLD = 1000.0
EFF = {"ad": 35.0, "ap": 20.0, "hp": 2.66, "armor": 20.0, "mr": 18.0, "ah": 31.25, "as": 3000.0}  # as: per 1.0 (100%)
# Not upgradeable (patch 14.11): Mejai's, support items, Vigilant Wardstone, Tear upgrades
NO_MW = {3041, 3003, 3040, 3004, 3042, 3119, 3121, 2065, 3050, 4005, 3190, 3107, 6616, 6617, 3504, 3222, 4643, 2530, 2526, 3011, 6620, 6621}
SEEDS = (26, 27)
TRIALS = 2000

items = cu.load_json(os.path.join(cu.SIM, "data", "items.json"))["items"]
pool = {e["id"]: e for e in cu.load_json(os.path.join(cu.SIM, "data", "cn_enemy_pool.json"))["enemies"]}
common = cu.load_json(os.path.join(cu.SIM, "viewer", "replay-data", "common-builds.json"))["champions"]
GAME = os.path.join(cu.CACHE, "game-masterwork")


# The item's own upgradeable stats are the ones the game prints on it: the item bin's stat fields plus stats its stacking
# passive makes innate (V25.05), the same list Weapon of Destiny upgrades (data/estimates/weapon_of_destiny.py). Not the
# simulator's item stats, which fold passives in: Endless Hunger's Famine ability haste is a passive, not an item stat,
# and counting it split the Masterwork's gold between attack damage and ability haste (2026-12-14 sweep after Nico's
# "Yun tal did add crit look at wiki").
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
import weapon_of_destiny as wod  # noqa: E402
BINS = wod.fetch("game/items.cdtb.bin.json")


def own_stats(it):
    gid = it.get("id")
    return [k for k, (_, field) in wod.UPGRADES.items()
            if BINS.get(f"Items/{gid}", {}).get(field) or k in wod.INNATE_STACKS.get(gid, ())]


def mw_stats(key):
    it = items[key]
    up = {k: 1 for k in own_stats(it) if k in EFF}
    if not up or it.get("id") in NO_MW or it.get("cost", 0) < 2000 or it.get("slot") == "boots":
        return None
    return {k: round(GOLD / len(up) / EFF[k], 4) for k in up}


def ensure_game():
    d = GAME
    if os.path.exists(os.path.join(d, "augments.json")):
        return
    os.makedirs(d, exist_ok=True)
    for f in ("champions.json", "items.json", "augment_pools.json"):
        p = os.path.join(d, f)
        if not os.path.exists(p):
            os.symlink(os.path.join(cu.SIM, "data", f), p)
    augs = cu.load_json(os.path.join(cu.SIM, "data", "augments.json"))
    for key in items:
        s = mw_stats(key)
        if s:
            augs["augments"][f"mw_{key}"] = {"id": 0, "name": "Masterwork", "rarity": "gold", "stats": s}
    with open(os.path.join(d, "augments.json"), "w", encoding="utf-8") as f:
        json.dump(augs, f)


def run(champ, its, augs, settings, seed, mw=None):
    import hashlib, subprocess
    key = json.dumps(["mw2", champ, its, sorted(augs), mw, settings, TRIALS, seed, cu.BIN_STAMP])
    h = hashlib.sha1(key.encode()).hexdigest()
    path = os.path.join(cu.CACHE, "runs", h[:2], h + ".json")
    if os.path.exists(path):
        return cu.load_json(path)
    all_augs = list(augs) + ([f"mw_{mw}"] if mw else [])
    cmd = [cu.SIM_BIN, "--champ", champ, "--items", ",".join(its), "--set", settings, "--json", "--trials", str(TRIALS),
           "--threads", "1", "--seed", str(seed), "--game-data", GAME]
    if all_augs:
        cmd += ["--augs", ",".join(all_augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=cu.SIM)
    if r.returncode:
        raise RuntimeError(f"{champ} {its} {all_augs}: {r.stderr.strip()[:300]}")
    s = json.loads(r.stdout)["builds"][0]["summary"]
    out = {k: s.get(k, 0) for k in ("mean_dps", "healing", "shielding", "cc_seconds", "cc_hard_seconds", "time_alive")}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(out, f)
    return out


def one(champ):
    builds = common.get(champ) or []
    if not builds:
        return champ, None
    b = builds[0]
    role = (pool.get(champ) or {}).get("role", "fighter")
    its, augs = cu.legal(b["items"]), b.get("augments", [])
    gains = {}
    for stage in ("mid", "late"):
        n_i, n_a, settings = cu.STAGES[stage]
        it, au = its[:n_i], augs[:n_a]
        for seed in SEEDS:
            base = run(champ, it, au, settings, seed)
            for key in it:
                if mw_stats(key) is None:
                    continue
                new = run(champ, it, au, settings, seed, key)
                gains.setdefault(items[key]["id"], []).append(100 * cu.gain(base, new, role))
    out = {}
    for iid, g in gains.items():
        out[str(iid % 10000)] = [round(statistics.mean(g), 2), round(statistics.stdev(g) / len(g) ** 0.5, 2) if len(g) > 1 else None]
    return champ, out


if __name__ == "__main__":
    ensure_game()
    champs = sorted(common)
    if len(sys.argv) > 1:
        champs = [c for c in champs if c in sys.argv[1:]]
    res = {}
    with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        for champ, out in ex.map(lambda c: (lambda: one(c))() if True else None, champs):
            if out:
                res["".join(ch for ch in champ.lower() if "a" <= ch <= "z")] = out  # engine champKey
                print(champ, out, file=sys.stderr, flush=True)
    dest = os.path.join(ROOT, "web", "src", "data", "masterwork-value.json")
    if len(sys.argv) > 1:
        dest = os.path.join(HERE, "masterwork-value.sample.json")
    with open(dest, "w") as f:
        json.dump({"about": "Simulated gain from an Ornn Masterwork (+1,000 gold of the item's own stats) per champion and item "
                   "(research/slot-first/masterwork_value.py): [gain, se] in role-weighted log points x 100, mean of the mid "
                   "(level 13) and late (level 18) stages. Estimated. The slot-1 cue (rule slotFirst) keeps the owned "
                   "legendary with the biggest gain in slot 1.", "champions": res}, f, separators=(",", ":"))
    print("wrote", dest, len(res), file=sys.stderr)
