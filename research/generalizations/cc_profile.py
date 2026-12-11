"""Which champions crowd-control a lot: web/src/data/cc-profile.json, for the engine's ccCounters rule.

Nico 2026-12-11: "make sure generalizations aren't being made like champ classes since builds and specific
items/augments change it". "Vs heavy crowd control" counted Riot's Catcher/Vanguard classes (3+ fired in 1.8% of
archive team-games); the measured count (3+ champions in the top fifth by real CC) fires in 4.4%, and those teams deal
+5.3 s/min more CC than the rest vs +3.5 for the class count (research/generalizations/class_triggers.py).

Per champion: the median seconds of crowd control on enemy champions per minute (Match-v5 timeCCingOthers) over every
player in the owner archive's games of 8+ minutes; champions with 20+ games. A champion CCs a lot at or above the 80th
percentile of champions.

    python3 research/generalizations/cc_profile.py <DeepARAM-PC archive dir>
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
            per[names[p["championId"]]].append(p["stats"].get("timeCCingOthers", 0) / m)
med = {c: statistics.median(v) for c, v in per.items() if len(v) >= MIN_GAMES}
vals = sorted(med.values())
cut = vals[int(TOP * (len(vals) - 1))]
out = {"note": "Median seconds of crowd control on enemy champions per minute (timeCCingOthers) per champion, owner archive (%d games of 8+ min, "
               "champions with %d+ games); CCs a lot at or above cut, the %dth percentile of champions. research/generalizations/cc_profile.py."
               % (len(files), MIN_GAMES, TOP * 100),
       "cut": round(cut, 2), "champions": {c: round(v, 2) for c, v in sorted(med.items())}}
path = os.path.join(ROOT, "web", "src", "data", "cc-profile.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
print(path, len(med), "champions, cut", round(cut, 2), "CC a lot:", sorted(c for c, v in med.items() if v >= cut))
