"""Shared helpers for the headliner sims (research only, estimated).

OVERLAY / SIMBUILDS: the site's /data/overlay.json and /data/sim-builds.json (curl https://deeparam.com/data/...).
mayhem_sim must be built first (make -C simulator mayhem_sim).
"""
import json, os, random, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SIM = os.path.join(ROOT, "simulator")
DD = os.path.join(ROOT, "web", "public", "assets", "dd", "16.23.1", "data", "en_US", "item.json")

ITEMS = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
BY_NAME = {v["name"]: k for k, v in ITEMS.items()}
BY_ID = {}
for k, v in ITEMS.items():
    BY_ID.setdefault(v["id"], k)
    BY_ID.setdefault(v["id"] % 100000 if v["id"] > 100000 else v["id"] + 220000, k)
DDI = json.load(open(DD))["data"]


def sim_key(named):
    """Overlay entry {name, id} -> simulator item key (or None)."""
    if named.get("id") in BY_ID:
        return BY_ID[named["id"]]
    return BY_NAME.get(named.get("name"))


def recipe(key, depth=2):
    """Components (sim keys) an item is built from, up to `depth` levels down."""
    out = []
    iid = str(ITEMS[key]["id"])
    if iid not in DDI and int(iid) > 100000:
        iid = str(int(iid) % 100000)
    frontier = DDI.get(iid, {}).get("from", [])
    for _ in range(depth):
        nxt = []
        for f in frontier:
            k = BY_ID.get(int(f))
            if k and ITEMS[k]["slot"] in ("component", "starter"):
                out.append(k)
            nxt += DDI.get(f, {}).get("from", [])
        frontier = nxt
    return out


def run(champ, items, augs=(), level=18, enemy_level=None, team=None, trials=1500, game_data=None, extra=(), sets=None, seed=None):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--augs", ",".join(augs),
           "--trials", str(trials), "--threads", "1", "--json"]
    s = {"level": level, "enemy_level": enemy_level or level}
    if level < 6:
        s["r_ready_chance"] = 0
    s.update(sets or {})
    cmd += ["--set", ",".join(f"{k}={v}" for k, v in s.items())]
    if game_data:
        cmd += ["--game-data", game_data, "--rules", os.path.join(game_data, "mayhem_rules.json")]
    if team:
        cmd += ["--team", team]
    if extra:
        cmd += ["--extra-augs", ",".join(extra)]
    if seed is not None:
        cmd += ["--seed", str(seed)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[:300] + " :: " + " ".join(cmd))
    return json.loads(r.stdout)["builds"][0]["summary"]


def overlay():
    p = os.environ.get("OVERLAY", os.path.join(HERE, "..", "..", "..", "overlay.json"))
    return {c["id"]: c for c in json.load(open(p))["champions"]}


def early_teams(ov, n=3, seed=7, exclude=None):
    """n enemy teams of 5 drawn by Mayhem pick weight from the enemy pool, each enemy with its card start."""
    pool = json.load(open(os.path.join(SIM, "data", "cn_enemy_pool.json")))
    ens = pool.get("enemies", pool)
    champs = {c["champion_id"]: c["id"] for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}
    cand = []
    for e in (ens if isinstance(ens, list) else ens.values()):
        cid = e.get("champion_id") or e.get("id")
        name = champs.get(cid)
        if name and name in ov:
            start = [sim_key(x) for x in ov[name]["start"]]
            start = [s for s in start if s]
            if start:
                cand.append((name, e.get("weight", e.get("pick_rate", 1)), start))
    rng = random.Random(seed)
    teams = []
    for _ in range(n):
        picked = []
        while len(picked) < 5:
            x = rng.choices(cand, weights=[c[1] for c in cand])[0]
            if x not in picked and x[0] != exclude:
                picked.append(x)
        teams.append(",".join(f"{nm}:items={'+'.join(st)}" for nm, _, st in picked))
    return teams
