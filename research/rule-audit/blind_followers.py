"""Do players who build an augment-driven item WITHOUT its augment do worse? (Nico 2026-11-29: "some public builds may
be inexperienced players and/or ones blindly following a build that requires something they don't have".)

Archive, all ten players. For each champion x item where augment holders account for 30%+ of the champion's buyers
(data/estimates/augment_free.json, hold), players of that champion WITHOUT any of the item's driver augments: win rate of those
whose first three legendaries hold the item vs those whose don't, within champion x legendary count (Mantel-Haenszel
style weights). Same for holders of a driver, and for the champion's other items (control), so a gap specific to
following without the augment shows up against the usual item-buyer gap.
    python3 research/rule-audit/blind_followers.py
"""
import collections, gzip, json, math, os, runpy, io, contextlib
HERE = os.path.dirname(os.path.abspath(__file__))
with contextlib.redirect_stdout(io.StringIO()):
    S = runpy.run_path(os.path.join(HERE, "augment_skew.py"))
players, rises, FIN, NAME, AN = S["players"], S["rises"], S["FIN"], S["NAME"], S["AN"]
T = json.load(open(os.path.join(os.path.dirname(os.path.dirname(HERE)), "data/estimates/augment_free.json")))["champions"]
drivers = collections.defaultdict(set)  # item -> augments that drive holding it
for (a, d, o) in rises:
    if d in ("hold", "core", "first"): drivers[o[1]].add(a)
def cell_gap(rows):
    """rows: (stratum, exposed, win). Weighted difference exposed - unexposed, and its SE."""
    cells = collections.defaultdict(lambda: [[], []])
    for s, e, w in rows: cells[s][e].append(w)
    num = den = var = 0.0
    for a, b in cells.values():
        if a and b:
            wt = len(a) * len(b) / (len(a) + len(b))
            pa, pb = sum(a) / len(a), sum(b) / len(b)
            num += wt * (pb - pa); den += wt
            var += wt * wt * (pb * (1 - pb) / len(b) + pa * (1 - pa) / len(a))
    return (num / den, math.sqrt(var) / den) if den else (0.0, 0.0)
out = {}
for group in ("driven", "control"):
    nohold, hold = [], []
    for p in players:
        t = T.get(str(p["c"]), {}).get("hold", {})
        if not p["legs"] or len(p["legs"]) < 3: continue
        first3 = {i for _, i in p["legs"][:3]}
        mine = {a for a, _ in p["augs"]}
        for i_s, (share, _) in t.items():
            i = int(i_s)
            if i not in FIN: continue
            if (group == "driven") != (share >= 0.3): continue
            if group == "control" and share > 0.05: continue
            s = (p["c"], i, min(6, len(p["legs"])))
            has = bool(mine & drivers.get(i, set()))
            (hold if has else nohold).append((s, i in first3, p["win"]))
    out[group] = {"without the augment (pp)": [round(100 * x, 1) for x in cell_gap(nohold)],
                  "with a driver augment (pp)": [round(100 * x, 1) for x in cell_gap(hold)],
                  "rows": [len(nohold), len(hold)]}
print(json.dumps(out, indent=1))
