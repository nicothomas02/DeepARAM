"""Pentakill Empowers, simulator check against the real-game picks (Pentakill tab, AramHex Empower win rates).
For every champion: its card build (/data/sim-builds.json items, no augments so the Empower is the only change),
one fight model, same seed for each option. Start pick: HEAVY (Q) / POWER (W) / THRASH (E) at level 14 (mid game,
the Empower is held from minute 1). Level 18 pick: given the start, the two others and DOOM (R) at level 18.
Value = damage per fight + healing + shielding (the Empower adds 10% to all three, +20 haste). Simulator = kit
math only (zero weight for augment decisions per project rules): this flags kit disagreements for review.
Run: python3 research/headliners/pentakill_sim.py <sim-builds.json> <penta.json> <out.json>
"""
import json, subprocess, sys, os
SIMB, PENTA, OUT = sys.argv[1:4]
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "simulator")
items = {v["id"]: k for k, v in json.load(open(os.path.join(HERE, "data/items.json")))["items"].items()}
champs = {c["id"].lower(): c["id"] for c in json.load(open(os.path.join(HERE, "data/champions.json")))["champions"]}
data = {r["champion"]: r for r in json.load(open(PENTA))}
EMP = {"Q": "heavy", "W": "power", "E": "thrash", "R": "doom"}


def run(ch, its, extra, level):
    cmd = [os.path.join(HERE, "mayhem_sim"), "--champ", ch, "--items", ",".join(its), "--augs", "", "--json",
           "--trials", "1500", "--seed", "7", "--set", f"level={level}"]
    if extra:
        cmd += ["--extra-augs", ",".join(extra)]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=HERE)
    try:
        s = json.loads(out.stdout)["builds"][0]["summary"]
    except Exception:
        return None
    return s["damage_per_fight"] + s["healing"] + s["shielding"]


res = {}
for key, b in json.load(open(SIMB))["champions"].items():
    ch = champs.get(key)
    if not ch or ch not in data:
        continue
    its = [items[i] for i in b["items"] if i in items]
    base = run(ch, its, [], 14)
    if not base:
        continue
    start = {s: (run(ch, its, [EMP[s]], 14) or base) / base - 1 for s in "QWE"}
    sim_start = max(start, key=start.get)
    real = data[ch]["start"]
    b18 = run(ch, its, [EMP[real]], 18)
    l18 = {s: (run(ch, its, [EMP[real], EMP[s]], 18) or b18) / b18 - 1 for s in "QWER" if s != real} if b18 else {}
    res[ch] = dict(start_gain={k: round(v, 4) for k, v in start.items()}, sim_start=sim_start, real_start=real,
                   close=data[ch]["closeCall"], l18_gain={k: round(v, 4) for k, v in l18.items()},
                   sim_18=max(l18, key=l18.get) if l18 else None, real_18=data[ch]["level18"], items_used=len(its))
    print(ch, res[ch]["sim_start"], real, res[ch]["sim_18"], data[ch]["level18"], flush=True)
json.dump(res, open(OUT, "w"), indent=0)
