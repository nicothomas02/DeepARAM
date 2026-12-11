"""An augment's value in the team frame (5v5 engine, --team5): your champion with its usual build, 4 fixed allies, against
the same five (mirror, no augments anywhere), so the fight starts even; the augment goes on your champion only and the
change in teamfight win rate is its value. Survival augments (Celestial Body, revives) aren't inflated here the way a
solo fight against five inflates them (fight ends at your death; calibration thread 2026-12-06, Hellbent).
Nico 2026-12-06: "find a number value for Celestial Body on champs considering the damage tradeoff for increased health
... list champs who get most value from it".
    python3 research/augment-interactions/team_mirror.py --aug celestial_body [--trials 1000] [--out file]
Projected (simulator); real AramHex pick/win columns where the augment has them.
"""
import json, os, subprocess, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
import anchor_pairs as ap  # noqa: E402

ut = cb.ut
ALLIES = ["Leona", "Jinx", "Lux", "Garen"]
SUBS = ["Nautilus", "Caitlyn", "Xerath", "Darius"]
SEEDS = [7, 8]
# The game allows a champion on one team only, so the enemy team is the allies' role twins plus a stand-in of your role
# (no augments anywhere); base_win shows how even the fight starts.
STAND_IN = {"tank": ["Malphite", "Ornn"], "fighter": ["Sett", "Aatrox"], "mage": ["Annie", "Ziggs"], "marksman": ["Ashe", "Sivir"],
            "assassin": ["Zed", "Talon"], "support": ["Janna", "Sona"]}


def run(job):
    champ, items, aug, seed, trials = job
    allies = [a if a != champ else s for a, s in zip(ALLIES, SUBS)]
    foes = [s for s in SUBS if s != champ and s not in allies]
    role = ut.CROLE.get(champ.lower()) or "fighter"
    pad = STAND_IN.get(role, STAND_IN["fighter"]) + [x for v in STAND_IN.values() for x in v]
    for x in pad:
        if len(foes) == 5: break
        if x != champ and x not in allies and x not in foes: foes.append(x)
    cmd = [ut.SIM, "--champ", champ, "--items", ",".join(items), "--augs", aug or "", "--allies", ",".join(a + ":augs=" for a in allies),
           "--team", ",".join(f + ":augs=" for f in foes), "--team5", "--trials", str(trials), "--seed", str(seed), "--json",
           "--set", "level=16,enemy_level=16"]
    try:
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, timeout=300, cwd=os.path.dirname(ut.SIM)).stdout)
        m = d["members"][0]
        return {"win": d["win_rate"], "share": m["share"], "alive": m["time_alive"], "dmg": m["summary"]["damage_per_fight"]}
    except Exception:
        return None


def main():
    a = sys.argv
    aug = cb.resolve_aug(a[a.index("--aug") + 1])
    trials = int(a[a.index("--trials") + 1]) if "--trials" in a else 1000
    out = a[a.index("--out") + 1] if "--out" in a else f"/mnt/project-files/research/augment-interactions/team-{aug}.json"
    champs = [c for c in cb.LIST["champions"] if aug in (c.get("augments") or [])]
    jobs, meta = [], []
    for c in champs:
        try: b, u, _ = cb.usual_path(c["key"])
        except Exception: continue
        items = [ut.KEY[i] for i in b + u]
        for x in (None, aug):
            for s in SEEDS:
                jobs.append((c["id"], items, x, s, trials)); meta.append((c["id"], x))
    with Pool(os.cpu_count() or 4) as p: res = p.map(run, jobs, chunksize=2)
    agg = {}
    for (cid, x), r in zip(meta, res):
        if r: agg.setdefault((cid, x), []).append(r)
    rows = []
    for c in champs:
        w0, w1 = agg.get((c["id"], None)), agg.get((c["id"], aug))
        if not w0 or not w1: continue
        f = lambda L, k: sum(r[k] for r in L) / len(L)
        pr, dwr = ap.real(c["key"], aug)
        rows.append({"champ": c["id"], "role": ut.CROLE.get(c["id"].lower()), "win_pts": round(100 * (f(w1, "win") - f(w0, "win")), 1),
                     "base_win": round(100 * f(w0, "win"), 1), "dmg_pct": round(100 * (f(w1, "dmg") / max(1, f(w0, "dmg")) - 1), 1),
                     "alive_s": round(f(w1, "alive") - f(w0, "alive"), 2), "pick_pct": pr, "real_win_vs_avg": dwr})
    rows.sort(key=lambda r: -r["win_pts"])
    se = round(100 * (0.25 / (trials * len(SEEDS))) ** 0.5 * 2 ** 0.5, 1)
    json.dump({"augment": aug, "allies": ALLIES, "trials": trials, "seeds": SEEDS, "se_pts": se, "rows": rows, "projected": True}, open(out, "w"), indent=1)
    for r in rows[:15]: print(r)
    print("...", [(r["champ"], r["win_pts"]) for r in rows[-8:]], "se", se)


if __name__ == "__main__":
    main()
