"""Card boots vs the champion's most played boots in the simulator (Nico 2026-12-04: "why are swifties recommended on
enchanters instead of lucidity? Do they need boots at all?").

The card's boots are the best-scoring boots row with a real following, so a rare pair with a higher win rate (Boots of
Swiftness on Nami: 51.2% in 1.6% of games vs Ionian Boots of Lucidity 49.2% in 40%) can lead on win rate alone, which
leans on who buys it and when. Here every champion's card build is run with each boots its players buy with 1,000+ games
(the card's floor) and with its most played boots (level 15, default fight mix, 800 fights x 2 seeds). A pair is
vetoed (web/src/data/boots-veto.json, champion-page withBoots: the card then takes the next best pair) when the
simulator says it clearly does less than the most played pair in the champion's role (support: heal and shield given,
else damage per fight): down 2%+, or damage down 2%+ with the role's outcome down too; time alive not up 2%+. Also the card build with no boots, for the record. Not counted: the
simulator has no kiting, so movement speed is worth little (Swiftness's main stat).

    python3 research/boots-sim/boots_sim.py FEEDS out.json   (FEEDS: web/scripts/dump-feeds.ts output folder)
"""
import json, os, subprocess, sys
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CWD = os.path.join(ROOT, "simulator")
SIM = os.environ.get("MAYHEM_SIM", os.path.join(CWD, "mayhem_sim"))
KEY = {i["id"]: i["key"] for i in json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=CWD).stdout)["items"]}
M = ["damage_per_fight", "time_alive", "heal_shield_out"]
ROLE = {k: v.get("score") for k, v in json.load(open(os.path.join(ROOT, "data/estimates/role_scores.json"))).get("champions", {}).items()}


def key(i):
    for x in (i, i % 10000, 120000 + i % 10000, 220000 + i % 10000):
        if x in KEY:
            return KEY[x]
    return None


def run(job):
    champ, items = job
    out = []
    for seed in (7, 8):
        o = subprocess.run([SIM, "--champ", champ, "--items", ",".join(items), "--set", "level=15", "--trials", "800", "--seed", str(seed), "--json"],
                           capture_output=True, text=True, cwd=CWD)
        try:
            s = json.loads(o.stdout)["builds"][0]["summary"]
            out.append([s.get(m, 0) or 0 for m in M])
        except Exception:
            return None
    return [(a + b) / 2 for a, b in zip(*out)]


def main():
    feeds = sys.argv[1]
    ids = json.load(open(os.path.join(ROOT, "web/src/data/champion-ids.json")))
    boots = set(json.load(open(os.path.join(feeds, "damage-types.json")))["boots"])
    plans, jobs = [], set()
    for c in json.load(open(os.path.join(feeds, "overlay.json")))["champions"]:
        card = [i["id"] for i in c["items"] + c["full"]]
        cb = [i % 10000 for i in card if i % 10000 in boots]
        try:
            rows = json.load(open(os.path.join(ROOT, f"data/cn/builds/{ids[c['id']]}.json")))["items"]["boots"]
        except Exception:
            continue
        if not cb or not rows:
            continue
        top = max(rows, key=lambda r: r["pick_rate"])["items"][0] % 10000
        rest = [key(i) for i in card if i % 10000 not in boots]
        if None in rest or not key(top):
            continue
        others = {r["items"][0] % 10000 for r in rows if r.get("games", 0) >= 1000} | {cb[0]}
        for o in sorted(others - {top}):
            if not key(o):
                continue
            plans.append((c["id"], o, top, tuple(rest)))
            for x in (tuple(rest) + (key(o),), tuple(rest) + (key(top),), tuple(rest)):
                jobs.add((c["id"], x))
    jobs = sorted(jobs)
    with Pool(int(os.environ.get("POOL", "4"))) as p:
        res = dict(zip(jobs, p.map(run, jobs)))
    out, veto = [], {}
    for champ, card_b, top, rest in plans:
        a, b, n = res[(champ, rest + (key(card_b),))], res[(champ, rest + (key(top),))], res[(champ, rest)]
        if not a or not b:
            continue
        d = [round((a[k] / b[k] - 1) * 100, 1) if b[k] else 0.0 for k in range(3)]
        nb = [round((n[k] / b[k] - 1) * 100, 1) if b[k] and n else None for k in range(3)]
        # clearly less in the champion's role (data/estimates/role_scores.json: support -> heal and shield given, else
        # damage): down 2%+, or damage down 2%+ with the role's outcome down too; time alive not up 2%+ (Sona's
        # Berserker's: damage +3%, heals -4%, vetoed; Janna's Swiftness: damage -4%, heals -1%, vetoed)
        k = 2 if ROLE.get(str(ids[champ])) == "support" and b[2] > 0 else 0
        vetoed = (d[k] <= -2 or (d[0] <= -2 and d[k] < 0)) and d[1] < 2
        out.append(dict(champ=champ, boots=card_b, top=top, card_vs_top=d, none_vs_top=nb, veto=vetoed))
        if vetoed:
            veto.setdefault(str(ids[champ]), []).append(card_b)
    json.dump(out, open(sys.argv[2], "w"), indent=1)
    json.dump({"about": "Boots the simulator says clearly do less than the champion's most played boots in its role (heal and shield "
                        "given for supports, else damage per fight: down 2%+, or damage down 2%+ with the role's outcome down too; time "
                        "alive not up 2%+; level 15, default fight mix). Champion id -> vetoed boots. "
                        "Estimated: the simulator has no kiting, so movement speed is worth little. research/boots-sim/boots_sim.py.",
               "champions": veto}, open(os.path.join(ROOT, "web/src/data/boots-veto.json"), "w"), indent=0)
    print(len(out), "pairs;", sum(map(len, veto.values())), "vetoed on", len(veto), "champions")


if __name__ == "__main__":
    main()
