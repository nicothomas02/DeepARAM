"""Elixirs in the simulator (Nico 2026-12-05: "recommend when elixirs should be purchased and which ones (can do
multiple). From experience usually iron is only one worth it"). The simulator has no elixir items, so each is added as
an extra stat package on top of the champion's full card build at level 18 (--extra-augs, from a copy of the simulator data with the three added):
Iron 300 health + 25% tenacity; Wrath 30 AD + 12% physical vamp (as omnivamp scaled by the champion's physical share of its damage, damage-types feed, in 10% steps);
Sorcery 50 AP (its 25 true damage per champion every 5 s and mana regen are NOT modeled, so it reads low); and all
three at once (the item bin has no limit across elixirs: only the 5 s purchase cooldown and one Iron at a time;
level 9 gate). Scored by the champion role's fitted weights (upgrade_timing.py UT_SCORE=role) against the bare full build,
five-enemy fights, 4 seeds x 300.

    python3 research/death-shopping/elixir_sim.py FEEDS out.json
"""
import json, os, shutil, subprocess, sys, tempfile
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "breakpoints"))
import upgrade_timing as ut  # noqa: E402

ELIXIRS = {
    "elixir_iron": {"name": "Elixir of Iron", "headliner": "anvil", "rarity": "gold", "stats": {"hp": 300}, "effects": {"tenacity": 0.25}},
    "elixir_sorcery": {"name": "Elixir of Sorcery", "headliner": "anvil", "rarity": "gold", "stats": {"ap": 50}},
}
for _t in range(11):
    ELIXIRS[f"elixir_wrath_{_t}"] = {"name": "Elixir of Wrath", "headliner": "anvil", "rarity": "gold", "stats": {"ad": 30, "omnivamp": round(0.012 * _t, 4)}}
SETS = {"none": [], "iron": ["elixir_iron"], "wrath": ["elixir_wrath"], "sorcery": ["elixir_sorcery"],
        "all": ["elixir_iron", "elixir_wrath", "elixir_sorcery"]}
PHYS = {}
GD = None


def run(job):
    champ, items, s = job
    out = []
    for seed in ut.SEEDS:
        cmd = [ut.SIM, "--champ", champ, "--items", ",".join(items), "--trials", str(ut.TRIALS), "--seed", str(seed), "--json",
               "--set", "level=18,enemy_level=18,team_size=5", "--rules", os.path.join(GD, "mayhem_rules.json")]
        if SETS[s]: cmd += ["--extra-augs", ",".join(x if x != "elixir_wrath" else f"elixir_wrath_{PHYS.get(champ, 5)}" for x in SETS[s])]
        o = subprocess.run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ut.SIM))
        try: out.append(json.loads(o.stdout)["builds"][0]["summary"])
        except Exception: return None
    return out


def score(champ, a, b):
    w = ut.WEIGHTS.get(ut.CROLE.get(champ.lower()) or "", {"damage": 1.0})
    v = []
    for x, y in zip(a, b):
        on = lambda m: y.get(ut.METRIC[m], 0) > 0
        den = max(sum(abs(wt) for m, wt in w.items() if wt and on(m)), 1e-9)
        v.append(100 * sum(wt * (x[ut.METRIC[m]] / y[ut.METRIC[m]] - 1) for m, wt in w.items() if wt and on(m)) / den)
    return round(sum(v) / len(v), 2)


def main():
    global GD
    feeds, out = sys.argv[1:3]
    GD = tempfile.mkdtemp()
    data = os.path.join(os.path.dirname(ut.SIM), "data")
    for f in os.listdir(data):
        if f != "headliners.json": os.symlink(os.path.join(data, f), os.path.join(GD, f))
    h = json.load(open(os.path.join(data, "headliners.json"))); h["augments"].update(ELIXIRS)
    json.dump(h, open(os.path.join(GD, "headliners.json"), "w"))
    kinds = json.load(open(os.path.join(feeds, "damage-types.json")))["champions"]
    for c, magic in kinds.items(): PHYS[c] = int(round((1 - magic) * 10))
    jobs = []
    for c in json.load(open(os.path.join(feeds, "overlay.json")))["champions"]:
        items = [ut.KEY.get(i["id"]) or ut.KEY.get(i["id"] % 10000) or ut.KEY.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        if None in items: continue
        for s in SETS: jobs.append((c["id"], tuple(items), s))
    with Pool(int(os.environ.get("POOL", "8"))) as p: res = dict(zip(jobs, p.map(run, jobs)))
    table = {}
    for (champ, items, s), r in res.items():
        b = res.get((champ, items, "none"))
        if s == "none" or not r or not b: continue
        t = table.setdefault(champ, {"role": ut.CROLE.get(champ.lower())})
        t[s] = score(champ, r, b)
        for m, key in (("dmg", "damage_per_fight"), ("alive", "time_alive")):
            t[f"{s}_{m}"] = round(100 * (sum(x[key] for x in r) / max(sum(y[key] for y in b), 1e-9) - 1), 2)
    json.dump(table, open(out, "w"), indent=0)
    shutil.rmtree(GD)


if __name__ == "__main__":
    main()
