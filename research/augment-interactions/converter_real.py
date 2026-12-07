"""Real-game side of converter-flips.json for the engine's converterRealFlip rule (Nico 2026-12-07, card "Should Qiyana's
escAPADe AP build switch even though the simulator says it's worse?": "Follow real games (switch)": real games override the
simulator block where real data clearly favors the switch).

For every champion and style that converterSimFlip has a simulator row for, compares the style's real win rate (the
champion's niche build in data/estimates/niche_builds.json, AramHex) with the win rate of the champion's players who
held the converter (data/cn/builds/<id>.json augments), whatever they built. The style's players are mostly holders
(the converter is the style's strongest trigger), so a style that beats all holders means switching beats staying.
z = lead / standard error of the style's win rate (the holder pool is far larger). Writes "real" into
web/src/data/converter-flips.json: augment -> champion -> style -> [lead in win-rate points, z, style games, holder games].

    python3 research/augment-interactions/converter_real.py
"""
import glob, json, math, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FLIPS = os.path.join(ROOT, "web/src/data/converter-flips.json")


def key(s):
    return re.sub(r"[^a-z]", "", s.lower())


def main():
    flips = json.load(open(FLIPS))
    niche = json.load(open(os.path.join(ROOT, "data/estimates/niche_builds.json")))["champions"]
    builds = {}
    for p in glob.glob(os.path.join(ROOT, "data/cn/builds/*.json")):
        d = json.load(open(p))
        if isinstance(d, dict) and d.get("name") and d.get("augments"): builds[key(d["name"])] = d
    real = {}
    for a, champs in flips["augments"].items():
        for ck, styles in champs.items():
            d = builds.get(ck)
            if not d: continue
            held = next((x for x in d["augments"]["all"] if x["id"] == int(a)), None)
            for st in styles:
                e = next((x for x in niche.get(str(d["id"]), []) if x["style"] == st), None)
                if not held or not e or not e.get("games"): continue
                lead = e["win_rate"] - held["win_rate"]
                z = lead / math.sqrt(e["win_rate"] * (1 - e["win_rate"]) / e["games"])
                real.setdefault(a, {}).setdefault(ck, {})[st] = [round(lead * 100, 1), round(z, 1), e["games"], held["games"]]
                print(a, ck, st, real[a][ck][st])
    flips["real"] = real
    flips["about_real"] = ("converterRealFlip (Nico 2026-12-07 'Follow real games (switch)'): the switched style's real win rate "
                           "minus the win rate of the champion's converter holders (AramHex): [points, z, style games, holder games]. "
                           "A switch the simulator blocks goes ahead where z >= 4 (nicheBuilds' trigger bar). "
                           "research/augment-interactions/converter_real.py.")
    json.dump(flips, open(FLIPS, "w"), indent=1, sort_keys=False)


if __name__ == "__main__":
    main()
