"""Elixir or Stat Anvil on death: the engine's table (web/src/data/elixir-values.json).

Inputs:
- research/anvils/sim-elixir-values.json: per champion and level (9/12/15/18), each elixir's value per fight while it
  runs (3 minutes) and the expected Stat Anvil pick's permanent value per fight, in the shared calibration's units
  (a snapshot of /mnt/project-files/anvils/sim-elixir-values.json from "Make the simulator match real games", made by its research/anvils/sim_elixir_values.py).
- the owner archive's timelines (DeepARAM-PC archive/timelines, 1,292 games): minutes left in the game once a level is
  reached (mean) and gold per minute at each level (median over minute frames), to compare a 3-minute buff with a
  permanent stat and to tell when the next item can't come before the game ends.

Usage: python3 research/anvils/elixir_table.py <DeepARAM-PC archive dir>
"""
import collections, glob, gzip, json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
arch = sys.argv[1]

left, gpm = collections.defaultdict(list), collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(arch, "timelines", "*.json.gz"))):
    info = json.load(gzip.open(f))
    info = info.get("info", info)
    frames = info.get("frames", [])
    if not frames:
        continue
    end = frames[-1]["timestamp"] / 60000
    for fr in frames:
        for e in fr.get("events", []):
            if e.get("type") == "LEVEL_UP":
                left[e["level"]].append(end - e["timestamp"] / 60000)
    for a, b in zip(frames, frames[1:]):
        dt = (b["timestamp"] - a["timestamp"]) / 60000
        if dt <= 0.5:
            continue
        for pid, pa in a["participantFrames"].items():
            pb = b["participantFrames"].get(pid)
            if pb:
                gpm[pa["level"]].append((pb["totalGold"] - pa["totalGold"]) / dt)

sim = json.load(open(os.path.join(HERE, "sim-elixir-values.json")))
champs = {}
for c, lv in sorted(sim["champions"].items()):
    champs[c] = {L: [round(v["elixirs"][i]["value"], 3) for i in ("2138", "2139", "2140")] + [round(v["anvil_ev"]["value"], 3)]
                 for L, v in sorted(lv.items(), key=lambda x: int(x[0]))}
out = {
    "note": "Per champion and level: [Iron, Sorcery, Wrath, Stat Anvil] value per fight (shared calibration units); an "
            "elixir's lasts 3 minutes, the anvil's for the rest of the game. minutesLeft: mean minutes left once a level "
            "is reached; gpm: median gold per minute at a level (owner archive, %d games). research/anvils/elixir_table.py." % len(glob.glob(os.path.join(arch, "timelines", "*.json.gz"))),
    "minutesLeft": {str(L): round(statistics.mean(v), 2) for L, v in sorted(left.items()) if 6 <= L <= 18},
    "gpm": {str(L): round(statistics.median(v)) for L, v in sorted(gpm.items()) if 6 <= L <= 18},
    "champions": champs,
}
path = os.path.join(ROOT, "web", "src", "data", "elixir-values.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
print(path, len(champs), out["minutesLeft"], out["gpm"])
