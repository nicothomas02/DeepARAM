"""Which champions shield a lot: web/src/data/shield-profile.json, for the engine's "Vs shields" count (shieldReaver).

Nico 2026-12-11: "make sure generalizations aren't being made like champ classes since builds and specific
items/augments change it". "Vs shields" counted Riot's Enchanter class, which takes in Soraka and Nami (no shield in
their kits) and leaves out Karma's peers outside the class (K'Sante, Orianna, Riven, Galio, Sett...).

Match data has no shield stat (the archive's match files carry totalHeal only), so this one is measured in the
simulator, the gap-filler where real data has nothing (data-first rule): each champion's most-played build and augments
(simulator/viewer/replay-data/leaderboards.json, the default Mayhem teamfight, 300 trials, seed 7), shield per fight =
damage its own shields absorbed + shields it put on allies. A champion shields a lot at or above the 80th percentile.
Kit shields the simulator doesn't produce yet (the wiki's ability tags list a shield, the simulator measures 0: Lulu E,
Shen passive and R, Blitzcrank/Malphite/Poppy/Vi passives, ...) are left out of champions (listed in simGaps), so they
count by class (Enchanter) as before, like a champion the simulator doesn't have. Counting them all as shielders instead
made the trigger fire in 54% of archive team-games and split Serpent's Fang buyers the wrong way (see below).

Archive check (research/generalizations/shield_vs_serpents.py, 2,618 team-games of 8+ min): the class count fires in
19.4%, this one in 44.2%. Serpent's Fang buyers vs non-buyers on the same side of the trigger: class count, fires
45.3 vs 49.5 (-4.2), doesn't fire 49.6 vs 50.5 (-0.9); this count, fires 49.3 vs 49.3 (0.0), doesn't 46.1 vs 51.0
(-4.9). Within noise (+-4 each), but this count puts the Fang where it doesn't lose and the class count the reverse.

    python3 research/generalizations/shield_sim_run.py   # needs the simulator's shield_allies summary field:
        /mnt/project-files/research/generalizations/sim-shield-allies-output.patch (output only), writes raw.json
    python3 research/generalizations/shield_profile.py <raw.json>
"""
import json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOP = 0.8
raw = json.load(open(sys.argv[1]))
per = {c: round(j["builds"][0]["summary"]["shielding"] + j["builds"][0]["summary"]["shield_allies"]) for c, j in raw.items()}
vals = sorted(per.values())
cut = vals[int(TOP * (len(vals) - 1))]
tags = json.load(open(os.path.join(ROOT, "data", "wiki", "ability_tags.json")))
kit = {c for c, a in tags.items() if isinstance(a, dict) and any(isinstance(v, dict) and "shield" in v.get("tags", []) for v in a.values())}
sim_gaps = sorted(c for c in kit if per.get(c) == 0)
per = {c: v for c, v in per.items() if c not in sim_gaps}
out = {"note": "Shield per fight in the simulator (own shields absorbed + shields put on allies), each champion's most-played build "
               "and augments, default Mayhem teamfight, 300 trials; shields a lot at or above cut (80th percentile). simGaps: a shield "
               "in the kit (wiki ability tags) the simulator doesn't produce yet: left out, so they count by class (Enchanter). Match data has no shield stat. "
               "research/generalizations/shield_profile.py",
       "cut": cut, "simGaps": sim_gaps, "champions": dict(sorted(per.items()))}
path = os.path.join(ROOT, "web", "src", "data", "shield-profile.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
print(path, len(per), "champions, cut", cut, "shield a lot:", sorted(c for c, v in per.items() if v >= cut), "simGaps:", sim_gaps)
