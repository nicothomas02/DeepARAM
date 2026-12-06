"""Which crit item to sell first once you're past 100% crit (Nico 2026-12-04: "for crit champs could we add a small
indicator that shows priority of their crit items, to know which to sell if overcapped").

For every champion whose card build (or another build style) holds 2+ crit items: at overcap (It's Critical, +50%
crit), each crit item the champion may hold (card items, plus crit items from its usual later picks, put in place of the
card's last crit item) is swapped for each of the champion's usual non-crit later picks (top 4 by DeepScore). A swap's
value is its change in mean DPS and burst (short-fight DPS, averaged), plus time alive, averaged over the usual swaps.
It's measured twice: in the simulator's default fight mix (fight sizes weighted by how often they happen, as
overcap_table.py) and in full 5-against-5 fights (a mixed team, five tanks, five mages). An item's sell value is the
lower of the two: it sells early only if the swap pays in both. Nico 2026-12-04, on Runaan's Hurricane: "it gives an
effect that stats alone can't replace"; its bolts are worth little in a skirmish and a lot in a teamfight, so the mix
alone sold it first. The higher the sell value, the sooner it's sold. 600 fights x 2 seeds. Crit converters (Yasuo,
Yone turn extra crit into AD) are left out. Estimated: simulator only. Not counted: the simulator lands every basic
attack, so a skillshot attack (Zeri's Burst Fire) never misses and homing bolts get no credit for consistency.

    python3 research/crit-overcap/crit_sell_order.py FEEDS out.jsonl   (FEEDS: web/scripts/dump-feeds.ts output folder)
    -> web/src/data/crit-sell-order.json
"""
import json, os, subprocess, sys
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CWD = os.path.join(ROOT, "simulator")
SIM = os.environ.get("MAYHEM_SIM", os.path.join(CWD, "mayhem_sim"))
lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=CWD).stdout)
KEY = {}
for i in lst["items"]:
    KEY.setdefault(i["id"] % 10000, i["key"])
# The site's own item stats (damage-types.json "crit"): Data Dragon still lists crit on items that lost it (Youmuu's
# Ghostblade, Trinity Force, Statikk Shiv) and none on Yun Tal Wildarrows, whose passive stacks it.
KINDS = json.load(open(os.path.join(sys.argv[1], "damage-types.json")))
CRIT = {int(k) % 10000 for k, v in KINDS["items"].items() if "crit" in v}
BOOTS = set(KINDS.get("boots") or [])
CONVERTERS = {"Yasuo", "Yone"}
TEAMS = ["", "Ahri,Lux,Garen,Jinx,Leona", "Malphite,Sion,Ornn,Braum,Alistar", "Lux,Brand,Syndra,Annie,Veigar"]  # default mix, then 5v5s


def team(champ, t):
    return ",".join(("Syndra" if champ != "Syndra" else "Orianna") if m == champ else m for m in t.split(","))


def run(job):
    champ, items, t = job
    out = []
    for seed in (7, 8):
        o = subprocess.run([SIM, "--champ", champ, "--items", ",".join(KEY[i] for i in items), *(["--team", team(champ, t)] if t else []),
                            "--augs", "its_critical", "--trials", "600", "--seed", str(seed), "--threads", "1", "--json"],
                           capture_output=True, text=True, cwd=CWD)
        try:
            s = json.loads(o.stdout)["builds"][0]["summary"]
            out.append((s["mean_dps"], s["dps_short_fight"], s["time_alive"]))
        except Exception:
            return None
    return tuple(sum(x[k] for x in out) / 2 for k in range(3))


def contexts(c):
    """Each build holding 2+ crit items: (6 item ids, crit ids in it, crit ids from later picks)."""
    later = [x["id"] % 10000 for x in c["later"]]
    builds = [[x["id"] % 10000 for x in c["items"] + c["full"]]]
    for b in c.get("builds") or []:
        ids = [x["id"] % 10000 for x in b.get("items") or []]
        if sum(i in CRIT for i in ids) >= 2 and ids not in builds:
            builds.append(ids)
    for ids in builds:
        crit = [i for i in ids if i in CRIT]
        if len(crit) < 2 or any(i not in KEY for i in ids):
            continue
        yield ids, crit, [i for i in later if i in CRIT and i not in ids and i in KEY]


def main():
    champs = json.load(open(os.path.join(sys.argv[1], "overlay.json")))["champions"]
    plans, jobs = [], set()
    for c in champs:
        if c["id"] in CONVERTERS:
            continue
        alts = [x["id"] % 10000 for x in sorted(c["later"], key=lambda x: -(x.get("deepScore") or 0))]
        for ids, crit, extra in contexts(c):
            alt = [a for a in alts if a not in CRIT and a not in BOOTS and a in KEY and a not in ids][:4]
            if not alt:
                continue
            for item in crit + extra:
                base = ids if item in ids else [item if i == crit[-1] else i for i in ids]
                for a in alt:
                    swap = [a if i == item else i for i in base]
                    plans.append((c["id"], item, tuple(base), tuple(swap)))
                    for t in TEAMS:
                        jobs.add((c["id"], tuple(base), t))
                        jobs.add((c["id"], tuple(swap), t))
    jobs = sorted(jobs)
    with Pool(4) as p:
        res = dict(zip(jobs, p.map(run, jobs, chunksize=4)))
    best = {}
    with open(sys.argv[2], "w") as f:
        for champ, item, base, swap in plans:
            d = []
            for t in TEAMS:
                x, y = res[(champ, base, t)], res[(champ, swap, t)]
                if not x or not y:
                    break
                pct = [(y[k] / x[k] - 1) * 100 for k in range(3)]
                d.append(((pct[0] + pct[1]) / 2, pct[2]))
            if len(d) < len(TEAMS):
                continue  # the swap can't be bought with the rest (unique groups) or the simulator lacks it
            v = [a + b for a, b in d]
            mix, fives = v[0], sum(v[1:]) / len(v[1:])
            f.write(json.dumps(dict(champ=champ, item=item, swap=swap[base.index(item)], dmg=[round(a, 1) for a, _ in d],
                                    alive=[round(b, 1) for _, b in d], mix=round(mix, 1), fives=round(fives, 1))) + "\n")
            best.setdefault((champ, item), []).append((mix, fives))
    out = {}
    for (champ, item), v in best.items():
        # averaged over the usual swaps in each setting, then the lower of the two: sold early only if it pays in both
        out.setdefault(champ, []).append((min(sum(m for m, _ in v) / len(v), sum(t for _, t in v) / len(v)), item))
    path = os.path.join(ROOT, "web/src/data/crit-sell-order.json")
    json.dump({"about": "Past 100% crit (It's Critical, level 15), the crit items a champion may hold, sell first to keep last: "
                        "each one swapped for the usual non-crit later picks, simulator mean DPS and burst plus time "
                        "alive, the lower of the default fight mix and full 5v5 fights. Estimated; research/crit-overcap/crit_sell_order.py.",
               "champions": {c: [i for _, i in sorted(v, key=lambda x: -x[0])] for c, v in sorted(out.items())},
               "scores": {c: {str(i): round(s, 1) for s, i in sorted(v, key=lambda x: -x[0])} for c, v in sorted(out.items())}},
              open(path, "w"), separators=(",", ":"))
    print(len(out), "champions;", sum(len(v) for v in out.values()), "crit items ranked")


if __name__ == "__main__":
    main()
