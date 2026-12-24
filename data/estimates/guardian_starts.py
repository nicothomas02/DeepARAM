"""Guardian's Hammer instead of Guardian's Blade, per champion (Nico 2026-12-24: "Think some low pr high wr items like
guardian's hammer should be considered" in the app's list of other starts).

The feeds list about five starts per champion and Hammer is in none of them, and the archived lobbies hold too few Hammer
openers to score (70). Both items cost 950, are attack damage starters and build into nothing, so players still holding
one at the end of the game compare fairly with each other. They don't compare with a start whose parts were built into
something, nor with the champion's average, so this file never becomes a start's score.

101's item table per champion (all augments), the live patch and the one before pooled. A champion is listed when Hammer
isn't behind Blade: within CLOSE points and not beyond the 95% margin, with MIN_GAMES of each.

    python3 data/estimates/guardian_starts.py      # writes data/estimates/guardian_starts.json
"""
import json, math, os, sys, time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from augment_perf import odp, records  # noqa: E402

HAMMER, BLADE = 3184, 3177
MIN_GAMES = 1000  # the site's bar for an item the champion's own players build
CLOSE = 1.0  # the engine's clear-lead margin (CLEAR_LEAD_MARGIN)
ALL_AUGMENTS = 255


def pull(job):
    version, cid = job
    for attempt in range(4):
        try:
            _, p = odp("hex_station_hero_equip_perf", {"version_id": version, "championid": int(cid), "augmentid": ALL_AUGMENTS,
                                                       "item_type": 0, "hide_low_sample": 0, "sort_metric": 1, "sort_order": 2})
            out = {HAMMER: [0, 0], BLADE: [0, 0]}
            for r in records(p, "datadetails")[1]:
                i = int(r[0]) % 10000 if int(r[0]) >= 100000 else int(r[0])
                if i in out:
                    out[i][0] += int(r[3])
                    out[i][1] += int(r[4])
            return cid, out
        except Exception as e:  # the endpoint drops a request now and then
            err = e
            time.sleep(2 * (attempt + 1))
    raise SystemExit(f"{version} {cid}: {err}")


def main():
    perf = os.path.join(ROOT, "data", "cn", "augment_perf")
    patches = sorted((f[:-5] for f in os.listdir(perf) if f.endswith(".json")), key=lambda p: [int(x) for x in p.split(".")])[-2:]
    champs = json.load(open(os.path.join(perf, patches[-1] + ".json"), encoding="utf-8"))["champions"]
    tot = {}
    with ThreadPoolExecutor(6) as ex:
        for cid, got in ex.map(pull, [(p, c) for p in patches for c in champs]):
            t = tot.setdefault(cid, {HAMMER: [0, 0], BLADE: [0, 0]})
            for i in got:
                for k in (0, 1):
                    t[i][k] += got[i][k]
    out = {}
    for cid, t in tot.items():
        (hg, hw), (bg, bw) = t[HAMMER], t[BLADE]
        if min(hg, bg) < MIN_GAMES:
            continue
        lead = 100 * (hw / hg - bw / bg)
        margin = 196 * math.sqrt(0.25 / hg + 0.25 / bg)
        if "-v" in sys.argv:
            print(cid, round(lead, 2), round(margin, 2), hg, bg)
        if lead > -CLOSE and lead + margin >= 0:
            out[cid] = {"lead": round(lead, 1), "margin": round(margin, 1), "games": hg}
    path = os.path.join(ROOT, "data", "estimates", "guardian_starts.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"note": "Champions whose Guardian's Hammer holders win about as much as or more than their Guardian's Blade holders (points, 95% margin, Hammer games). Built by guardian_starts.py.",
                   "patches": patches, "champions": dict(sorted(out.items(), key=lambda x: int(x[0])))}, f, indent=1)
        f.write("\n")
    print(len(out), "of", len(tot), "champions")


if __name__ == "__main__":
    main()
