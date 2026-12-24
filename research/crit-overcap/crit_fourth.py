"""Does a champion's own data back a 4th crit item? Full builds with 4+ crit items vs exactly 3, by win rate.

Reads each champion's full builds (data/cn/builds/<id>.json, items.full_builds: six items, pick rate, win rate) and the
live patch's champion game count (data/aramhex/patches/<patch>/items.json, all[0]), counts crit items by the site's
item tags (the /data/damage-types.json route, saved to a file), and weighs each build by its games. Writes web/src/data/crit-fourth.json:
champion key -> [4-crit minus 3-crit win rate in points, its standard error, games with 3 crit, games with 4+ crit,
patches with 4+ crit ahead, patches checked].
The full-build feed gives no game counts, so the games are estimates (its pick rates times the live patch's champion
game count from the other feed) and the error rests on them. So the same gap must also repeat: the last REPEAT_OF
patches' saved full builds (data/cn/history/builds/<patch>.json, which need no game count) are compared the same way.
Only champions with 300+ estimated games on both sides are listed; the engine (critFourthData) reads a 4th crit item
as backed when the gap is above twice its error AND 4+ crit was ahead in REPEAT_MIN of those patches. Win rates are
correlated, not causal.

    python3 research/crit-overcap/crit_fourth.py DAMAGE_TYPES.json   (saved from the site's /data/damage-types.json)
"""
import glob
import json
import math
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MIN_GAMES = 300
REPEAT_OF, REPEAT_MIN = 4, 3


def gap_of(rows, crit):
    """4+ crit minus exactly-3 crit win rate (0-1) from rows of (items, pick rate, win rate), weighted by pick rate."""
    g = {3: [0.0, 0.0], 4: [0.0, 0.0]}
    for items, pick, win in rows:
        n = sum(1 for i in items if i % 10000 in crit)
        if n < 3 or not pick or win is None:
            continue
        side = 3 if n == 3 else 4
        g[side][0] += pick
        g[side][1] += pick * win
    if not g[3][0] or not g[4][0]:
        return None
    return g[4][1] / g[4][0] - g[3][1] / g[3][0]


def main():
    tags = json.load(open(sys.argv[1]))["items"]
    crit = {int(i) for i, t in tags.items() if "crit" in t}
    alias = {v: k for k, v in json.load(open(os.path.join(ROOT, "web/src/data/champion-ids.json"))).items()}
    patches = sorted(os.listdir(os.path.join(ROOT, "data/aramhex/patches")), key=lambda p: [int(x) for x in p.split(".") if x.isdigit()])
    patches = [p for p in patches if re.fullmatch(r"\d+\.\d+", p)]
    patch = patches[-1]
    counts = json.load(open(os.path.join(ROOT, "data/aramhex/patches", patch, "items.json")))
    hist_dir = os.path.join(ROOT, "data/cn/history/builds")
    hist = sorted((f[:-5] for f in os.listdir(hist_dir) if re.fullmatch(r"\d+\.\d+\.json", f)), key=lambda p: [int(x) for x in p.split(".")])
    hist = [json.load(open(os.path.join(hist_dir, p + ".json")))["champions"] for p in hist[-REPEAT_OF:]]
    out = {}
    for f in sorted(glob.glob(os.path.join(ROOT, "data/cn/builds/*.json"))):
        d = json.load(open(f))
        fb = (d.get("items") or {}).get("full_builds") or []
        h = counts.get(str(d.get("id")))
        if not fb or not h or d.get("id") not in alias:
            continue
        total = h["all"][0]
        g = {3: [0.0, 0.0], 4: [0.0, 0.0]}
        for b in fb:
            n = sum(1 for i in b["items"] if i % 10000 in crit)
            if n < 3:
                continue
            side = 3 if n == 3 else 4
            games = b["pick_rate"] * total
            g[side][0] += games
            g[side][1] += games * b["win_rate"]
        if g[3][0] < MIN_GAMES or g[4][0] < MIN_GAMES:
            continue
        w3, w4 = g[3][1] / g[3][0], g[4][1] / g[4][0]
        se = math.sqrt(w3 * (1 - w3) / g[3][0] + w4 * (1 - w4) / g[4][0])
        key = re.sub(r"[^a-z]", "", alias[d["id"]].lower())
        gaps = [gap_of(h.get(str(d["id"]), {}).get("items", {}).get("full_builds") or [], crit) for h in hist]
        ahead = sum(1 for x in gaps if x is not None and x > 0)
        out[key] = [round(100 * (w4 - w3), 2), round(100 * se, 2), round(g[3][0]), round(g[4][0]), ahead, len(hist)]
    about = (f"Full builds ({patch}) with 4+ crit items vs exactly 3: [4-crit minus 3-crit win rate in points, standard error, "
             f"games with 3 crit, games with 4+ crit (estimated: the feed has pick rates only), patches of the last {len(hist)} "
             f"with 4+ crit ahead, patches checked]; {MIN_GAMES}+ estimated games on both sides; backed needs the gap above "
             f"twice the error and 4+ crit ahead in {REPEAT_MIN}+ patches. Correlated, not causal. "
             "research/crit-overcap/crit_fourth.py.")
    json.dump({"about": about, "patch": patch, "champions": out}, open(os.path.join(ROOT, "web/src/data/crit-fourth.json"), "w"), separators=(",", ":"))
    backed = sorted(k for k, v in out.items() if v[0] - 2 * v[1] > 0 and v[4] >= REPEAT_MIN)
    print(f"{len(out)} champions, backed: {', '.join(backed)}")


if __name__ == "__main__":
    main()
