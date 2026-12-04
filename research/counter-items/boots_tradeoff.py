"""Do defensive boots pay for the boots they replace? (Nico 2026-12-04: "app would recommend merc treads or steel caps
against correct damage type, but on champs that poke or deal damage. Not sure if damage/omnivamp tradeoff is worth it".)

Mercury's Treads (vs magic damage) and Plated Steelcaps (vs auto attacks) are proven counters (they cut the damage
taken of their type, research/counter-items), so the engine swaps them in for the champion's boots. That says nothing
about what the replaced boots gave. For every champion whose app build has other boots, the simulator plays the
champion's first two legendaries plus its own boots, then plus Mercury's against five mages (Lux, Brand, Syndra, Annie,
Veigar), and plus Steelcaps against five marksmen (Jinx, Ashe, Caitlyn, Ezreal, Vayne), at level 11, 800 fights x 2
seeds, and records the change in damage per fight (the damage roles' fitted score) and time alive. Against a whole team
of that damage type the defensive boots are at their best, so a loss there is a loss in any real game.

    python research/counter-items/boots_tradeoff.py --sim simulator/mayhem_sim --feed <overlay.json> [--out web/src/data/boots-tradeoff.json]
"""
import argparse, json, os, subprocess, sys
from multiprocessing import Pool

ap = argparse.ArgumentParser()
ap.add_argument("--sim", default="simulator/mayhem_sim")
ap.add_argument("--feed", required=True, help="the app's overlay.json (champion builds)")
ap.add_argument("--out", default="web/src/data/boots-tradeoff.json")
ap.add_argument("--procs", type=int, default=4)
a = ap.parse_args()
SIM = os.path.abspath(a.sim); CWD = os.path.dirname(SIM)
lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=CWD).stdout)
KEY = {i["id"]: i["key"] for i in lst["items"] if i.get("modeled")}
BOOTS = {i["id"]: i["key"] for i in lst["items"] if i.get("slot") == "boots"}
MAGIC, PHYS = "Lux,Brand,Syndra,Annie,Veigar", "Jinx,Ashe,Caitlyn,Ezreal,Vayne"


def run(champ, items, team, seed):
    out = subprocess.run([SIM, "--champ", champ, "--items", ",".join(items), "--team", team, "--set", "level=11",
                          "--trials", "800", "--seed", str(seed), "--json"], capture_output=True, text=True, cwd=CWD)
    try:
        s = json.loads(out.stdout)["builds"][0]["summary"]
        return s["damage_per_fight"], s["time_alive"]
    except Exception:
        return None


def job(j):
    champ, boots, legs = j
    res = {}
    for team, alt, tag in ((MAGIC, "mercurys", "3111"), (PHYS, "plated", "3047")):
        d, t = [], []
        for seed in (7, 8):
            x, y = run(champ, legs + [boots], team, seed), run(champ, legs + [alt], team, seed)
            if not x or not y or not x[0]: return champ, None
            d.append(y[0] / x[0] - 1); t.append(y[1] / x[1] - 1)
        res[tag] = [round(100 * sum(d) / 2, 1), round(100 * sum(t) / 2, 1)]
    return champ, {"boots": int(next(k for k, v in BOOTS.items() if v == boots)), **res}


if __name__ == "__main__":
    jobs = []
    for ch in json.load(open(a.feed))["champions"]:
        ids = [x.get("id") for x in ch["items"]]
        b = [BOOTS[i] for i in ids if i in BOOTS]
        legs = [KEY[i] for i in ids if i in KEY and i not in BOOTS][:2]
        if b and b[0] not in ("mercurys", "plated") and len(legs) == 2: jobs.append((ch["id"], b[0], legs))
    with Pool(a.procs) as p:
        champs = {c: r for c, r in p.imap_unordered(job, jobs) if r}
    json.dump({"about": "Defensive boots vs the champion's own boots (research/counter-items/boots_tradeoff.py): per champion, "
               "its own boots' id, then per defensive boots id [change in damage per fight %, change in time alive %] "
               "against a whole team of the damage type they answer. The engine's bootsTradeoff rule reads the damage change.",
               "champions": dict(sorted(champs.items()))}, open(a.out, "w"), indent=0)
    print(len(champs), "champions ->", a.out)
