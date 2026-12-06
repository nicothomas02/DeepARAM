"""Elixir or Stat Anvil (Nico 2026-12-05: "elixirs shouldn't be strictly limited by class and should consider if
tradeoff of losing stat anvil is worth it"). Each elixir (and all three) is scored per champion at the same two points
as shard_sim.py (mid: level 13, first three card items; late: level 18, full card build), same seeds and weights.
An anvil's worth is its expected pick: for each tier, the mean over all 3-shard draws of the best shard for that
champion, weighted by how often shop anvils roll each tier (archive: research/anvils/picks.json, the shards named
there; tenacity and attack speed are presence-only matches and left out of the tier count).
Per gold and minute: anvil = value * minutes left / 750, elixir = value * min(3, minutes left) / 500.

    python3 research/anvils/elixir_vs_anvil.py FEEDS shard_sim.json picks.json out.json
"""
import itertools, json, os, shutil, sys, tempfile
from multiprocessing import Pool
os.environ.setdefault("UT_SCORE", "role")
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "breakpoints")); sys.path.insert(0, os.path.join(HERE, "death-shopping"))
import upgrade_timing as ut  # noqa: E402
import elixir_sim as es  # noqa: E402

STAGES = {"mid": (13, 3), "late": (18, None)}


def run(job):
    champ, items, stage, s = job
    lvl, _ = STAGES[stage]
    out = []
    for seed in ut.SEEDS:
        cmd = [ut.SIM, "--champ", champ, "--items", ",".join(items), "--trials", str(ut.TRIALS), "--seed", str(seed), "--json",
               "--set", f"level={lvl},enemy_level={lvl},team_size=5", "--rules", os.path.join(es.GD, "mayhem_rules.json")]
        if es.SETS[s]: cmd += ["--extra-augs", ",".join(x if x != "elixir_wrath" else f"elixir_wrath_{es.PHYS.get(champ, 5)}" for x in es.SETS[s])]
        o = __import__("subprocess").run(cmd, capture_output=True, text=True, cwd=os.path.dirname(ut.SIM))
        try: out.append(json.loads(o.stdout)["builds"][0]["summary"])
        except Exception: return None
    return out


def init(gd, phys):
    es.GD, es.PHYS = gd, phys


def main():
    feeds, shard_path, picks_path, out = sys.argv[1:5]
    gd = tempfile.mkdtemp(); data = os.path.join(os.path.dirname(ut.SIM), "data")
    for f in os.listdir(data):
        if f != "headliners.json": os.symlink(os.path.join(data, f), os.path.join(gd, f))
    h = json.load(open(os.path.join(data, "headliners.json"))); h["augments"].update(es.ELIXIRS)
    json.dump(h, open(os.path.join(gd, "headliners.json"), "w"))
    phys = {c: int(round((1 - m) * 10)) for c, m in json.load(open(os.path.join(feeds, "damage-types.json")))["champions"].items()}
    jobs = []
    for c in json.load(open(os.path.join(feeds, "overlay.json")))["champions"]:
        items = [ut.KEY.get(i["id"]) or ut.KEY.get(i["id"] % 10000) or ut.KEY.get(220000 + i["id"] % 10000) for i in c["items"] + c["full"]]
        if None in items: continue
        for stage, (_, n) in STAGES.items():
            for s in es.SETS: jobs.append((c["id"], tuple(items[:n] if n else items), stage, s))
    with Pool(int(os.environ.get("POOL", "8")), initializer=init, initargs=(gd, phys)) as p:
        res = dict(zip(jobs, p.map(run, jobs, chunksize=4)))
    shutil.rmtree(gd)
    # tier odds from the archive's named shop picks
    picks = json.load(open(picks_path))["picks"]
    tiers = {"s": 0, "g": 0, "p": 0}
    for k, n in picks.items():
        if k in ("shard_s_as", "shard_p_tenacity"): continue
        tiers[k.split("_")[1]] += n
    tot = sum(tiers.values()); odds = {t: n / tot for t, n in tiers.items()}
    shards = json.load(open(shard_path))["champions"]
    table = {}
    for (champ, items, stage, s), r in res.items():
        b = res.get((champ, items, stage, "none"))
        if s == "none" or not r or not b: continue
        t = table.setdefault(champ, {"role": ut.CROLE.get(champ.lower())}).setdefault(stage, {})
        t[s] = es.score(champ, r, b)
    for champ, t in table.items():
        for stage in STAGES:
            sv = shards.get(champ, {}).get(stage)
            if not sv or stage not in t: continue
            ev = 0.0
            for tier, p in odds.items():
                vals = [v for k, v in sv.items() if k.split("_")[1] == tier]
                if len(vals) < 3: continue
                draws = list(itertools.combinations(vals, 3))
                ev += p * sum(max(d) for d in draws) / len(draws)
            t[stage]["anvil"] = round(ev, 2)
    json.dump({"note": __doc__.split("\n\n")[0], "tier_odds": odds, "champions": table}, open(out, "w"), indent=0)
    print(len(table), "champions; tier odds", {k: round(v, 3) for k, v in odds.items()})


if __name__ == "__main__":
    main()
