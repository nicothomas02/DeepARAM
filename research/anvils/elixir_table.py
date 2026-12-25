"""Elixir or Stat Anvil on death: the engine's table (web/src/data/elixir-values.json).

Inputs:
- research/anvils/sim-elixir-values.json: per champion and level (9/12/15/18), each elixir's value per fight while it
  runs (3 minutes) and the expected Stat Anvil pick's permanent value per fight, in the shared calibration's units
  (a snapshot of /mnt/project-files/anvils/sim-elixir-values.json from "Make the simulator match real games", made by its research/anvils/sim_elixir_values.py).
- research/anvils/next-item-values.json: per champion and level (9/12/15), the next item's value per fight in the same
  units (research/anvils/next_item_values.py), turned into value per 1,000 gold of that item (negative read as 0; level
  18 takes 15's), to charge an elixir or anvil bought before the build is done for the gold it takes from items.
- the owner archive's timelines (DeepARAM-PC archive/timelines, 1,292 games): minutes left in the game once a level is
  reached (mean) and gold per minute at each level (median over minute frames), to compare a 3-minute buff with a
  permanent stat and to tell when the next item can't come before the game ends.

Usage: python3 research/anvils/elixir_table.py [<DeepARAM-PC archive dir>]
Without the archive (GitHub runners can't read it) the table's minutes left and gold per minute stay as they are.
"""
import collections, glob, gzip, json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
arch = sys.argv[1] if len(sys.argv) > 1 else None
path = os.path.join(ROOT, "web", "src", "data", "elixir-values.json")
prev = json.load(open(path)) if os.path.exists(path) else {}

left, gpm = collections.defaultdict(list), collections.defaultdict(list)
for f in (sorted(glob.glob(os.path.join(arch, "timelines", "*.json.gz"))) if arch else []):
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
nxt = json.load(open(os.path.join(HERE, "next-item-values.json")))["champions"]
# twice the 90th-percentile swing of one 600-trial comparison (1.5%, simNoise in the build engine's rules), the elixir
# runs being 2 seeds x 300 trials
NOISE_PCT = 3.0
cost = {k: v.get("cost") for k, v in json.load(open(os.path.join(ROOT, "simulator", "data", "items.json")))["items"].items()}


def per_k(c, L):
    r = nxt.get(c, {}).get(L) or nxt.get(c, {}).get("15" if L == "18" else "")
    if not r or not cost.get(r["item"]): return None
    return round(max(0.0, r["value"]) / cost[r["item"]] * 1000, 3)


champs = {}
for c, lv in sorted(sim["champions"].items()):
    champs[c] = {}
    for L, v in sorted(lv.items(), key=lambda x: int(x[0])):
        el = v["elixirs"]
        # noise bar: an elixir counts only where the simulator sees it move damage or survival by NOISE_PCT or more; below
        # that its calibrated value is noise or a role weight's sign (support's damage weight is negative, mage's time
        # alive too), which made Wrath's 1.4% damage the best elixir on AP Morgana (Nico 2026-12-06: "Wrath was
        # recommended for Morgana"). None = never bought.
        def worth(i):
            return el[i]["value"] if max(el[i]["dmg_pct"], el[i]["ehp_pct"]) >= NOISE_PCT else None
        row = [(None if worth(i) is None else round(worth(i), 3)) for i in ("2138", "2139", "2140")] + [round(v["anvil_ev"]["value"], 3)]
        k = per_k(c, L)
        champs[c][L] = row + ([k] if k is not None else [])
games = len(glob.glob(os.path.join(arch, "timelines", "*.json.gz"))) if arch else None
if games is None:
    import re
    m = re.search(r"owner archive, (\d+) games", prev.get("note", ""))
    games = int(m.group(1)) if m else 0
out = {
    "note": "Per champion and level: [Iron, Sorcery, Wrath, Stat Anvil, next item per 1,000 gold] value per fight (shared calibration units); an "
            "elixir's lasts 3 minutes, the anvil's for the rest of the game. minutesLeft: mean minutes left once a level "
            "is reached; gpm: median gold per minute at a level (owner archive, %d games). An elixir the simulator sees move damage and survival by under "
            "3%% is null (never bought). research/anvils/elixir_table.py." % games,
    "minutesLeft": {str(L): round(statistics.mean(v), 2) for L, v in sorted(left.items()) if 6 <= L <= 18} if arch else prev["minutesLeft"],
    "gpm": {str(L): round(statistics.median(v)) for L, v in sorted(gpm.items()) if 6 <= L <= 18} if arch else prev["gpm"],
    "champions": champs,
}
json.dump(out, open(path, "w"), separators=(",", ":"))
print(path, len(champs), out["minutesLeft"], out["gpm"])
