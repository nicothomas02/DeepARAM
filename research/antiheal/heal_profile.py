"""Which champions heal a lot from their own kit: web/src/data/heal-profile.json, for the engine's kitHealers rule.

Nico 2026-12-06: "Morgana build wasn't recommending anti-heal. Even though enemies technically didn't have specific
healing augments, Sylas was frequently casting w with high ap to heal and illaoi was too". Before this the engine
counted an enemy as a healer only when they owned a sustain item.

Per champion: the median healing done per minute (Match-v5 totalHeal, which includes heals on allies, as anti-heal
cuts those too) over every player in the owner archive's games of 8+ minutes; champions with 20+ games. A champion
heals a lot when that median is at or above the 80th percentile of champions (the top fifth).

    python3 research/antiheal/heal_profile.py <DeepARAM-PC archive dir>
"""
import collections, glob, gzip, json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
MIN_GAMES, TOP = 20, 0.8
names = {c["champion_id"]: c["id"] for c in json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json")))["champions"]}
per = collections.defaultdict(list)
files = sorted(glob.glob(os.path.join(sys.argv[1], "games", "*.json.gz")))
for f in files:
    g = json.load(gzip.open(f))
    m = g["gameDuration"] / 60
    if m < 8:
        continue
    for p in g["participants"]:
        if p["championId"] in names:
            per[names[p["championId"]]].append(p["stats"].get("totalHeal", 0) / m)
med = {c: statistics.median(v) for c, v in per.items() if len(v) >= MIN_GAMES}
vals = sorted(med.values())
cut = vals[int(TOP * (len(vals) - 1))]
out = {"note": "Median healing done per minute (totalHeal, allies included) per champion, owner archive (%d games of 8+ min, "
               "champions with %d+ games); heals a lot at or above cut, the %dth percentile of champions. research/antiheal/heal_profile.py."
               % (len(files), MIN_GAMES, TOP * 100),
       "cut": round(cut), "champions": {c: round(v) for c, v in sorted(med.items())}}
path = os.path.join(ROOT, "web", "src", "data", "heal-profile.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
print(path, len(med), "champions, cut", round(cut), "heal a lot:", sorted(c for c, v in med.items() if v >= cut))
