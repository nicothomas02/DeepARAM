"""Champions whose simulated kit falls short of their real share of team damage at every attack rate.

fit_rates.py replays archived Mayhem games at six attack rates per champion. Where the simulator's share of team damage
stays below the real share even at the full rate ("kit: rate can't close the gap (too low at every rate)"), its
abilities deal too little, so the simulator over-weights basic attacks there: an on-attack item's simulated gain from a
converter augment is overstated (Nico 2026-11-29: "Runaan isn't good on ezreal and miss fortune based on the majority
of damage in their kits"). The engine's converterTiming rule then trusts the simulator's gain only for items the
champion's own players list.
    python3 research/deep-review/sim-vs-real/kit_short.py   -> web/src/data/sim-kit-short.json
Aggregates only.
"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
d = json.load(open(os.path.join(HERE, "fit-rates.json")))
short = {}
for name, v in sorted(d["champions"].items()):
    if v.get("verdict", "").startswith("kit: rate can't close the gap (too low"):
        g = v["gap_points_by_rate"]
        short[name.lower()] = g.get("1.0", g.get(max(g, key=float)))
json.dump({"about": "Champions whose simulated share of team damage stays under the real share at every attack rate (fit_rates.py "
           "verdict 'too low at every rate'): value = the gap at the full rate, points (simulated minus real). Made by "
           "research/deep-review/sim-vs-real/kit_short.py; aggregates only.", "champions": short},
          open(os.path.join(ROOT, "web/src/data/sim-kit-short.json"), "w"), indent=1)
print(len(short), "champions")
