"""Pentakill Empowers per build style (Nico 2026-11-28: "AP Ashe would want R"). For every champion with more than
one build style (augment-picks.json builds: boots + 3 core + first 2 later items), the simulator's gain from each
Empower on that style's build, start pick at level 14 (Q/W/E), level 18 pick given the style's start (the other two
basics or DOOM). Value = damage per fight + healing + shielding. Kit math only (estimated, simulator).
Run: python3 research/headliners/pentakill_styles.py <augment-picks.json> <penta.json> <out.json>
"""
import json, subprocess, sys, os
PICKS, PENTA, OUT = sys.argv[1:4]
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "simulator")
items = {v["id"]: k for k, v in json.load(open(os.path.join(HERE, "data/items.json")))["items"].items()}
sim_champs = {c["id"] for c in json.load(open(os.path.join(HERE, "data/champions.json")))["champions"]}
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
    return s["damage_per_fight"] + s["healing"] + s["shielding"], s["share_by_source"]


res = {}
for ch, styles in json.load(open(PICKS))["builds"].items():
    if len(styles) < 2 or ch not in sim_champs or ch not in data:
        continue
    res[ch] = {}
    for st in styles:
        name, share, boots, core, later = st[0], st[1], st[2], st[3], st[4]
        its = [items[i] for i in (boots + core + later[:2]) if i in items][:6]
        b = run(ch, its, [], 14)
        if not b:
            continue
        start = {s: round((run(ch, its, [EMP[s]], 14) or b)[0] / b[0] - 1, 4) for s in "QWE"}
        s0 = max(start, key=start.get)
        b18 = run(ch, its, [EMP[s0]], 18)
        l18 = {s: round((run(ch, its, [EMP[s0], EMP[s]], 18) or b18)[0] / b18[0] - 1, 4) for s in "QWER" if s != s0}
        res[ch][name] = dict(share=share, start=start, sim_start=s0, l18=l18, sim_18=max(l18, key=l18.get), shares=b[1])
    print(ch, {k: (v["sim_start"], v["sim_18"], round(v["share"], 2)) for k, v in res[ch].items()},
          "data:", data[ch]["start"], data[ch]["level18"], flush=True)
json.dump(res, open(OUT, "w"), indent=0)
