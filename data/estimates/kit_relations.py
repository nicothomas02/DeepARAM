#!/usr/bin/env python3
"""How each champion's kit relates to the items its players buy (kit_relations.json). Champion study 2026-11-28: Nico
asked the champion thread to model, for every champion, how the kit's scalings, damage type, on-hit, mana and ult
work with each item, using simulator math, checked against real games.

Per champion:
  kit       from the simulator's parsed abilities (simulator/data/champions.json, level 18, max ranks): ratio totals per
            stat, the magic share of ability damage if built AP (450 AP) or AD (250 bonus AD), on-hit/crit hits,
            resource, ultimate cooldown, dashes and blinks.
  items     the simulator (mayhem_sim, the card's path) with the path's last item replaced by each item the
            champion's players buy in at least CAND of games (AramHex 16.22+16.23): damage per fight and time alive
            against the card's own last item, next to the item's buy share and win rate lift (AramHex, correlational).
  agree     Spearman rank correlation between the simulated damage gain and the win-rate lift over those items: how
            far the kit math and real games agree on this champion. Low or negative = the champion's items are
            bought for something the damage sim doesn't model (survival, utility) or the parsed kit is off.
  leads     items the sim ranks in its top 3 for damage that players buy in under THIN of games (kit-math overlook,
            or a sim blind spot); the card's last item when the sim ranks it in the bottom third AND its win lift
            is below the median of the candidates.

Leads are things to look at, not verdicts: the sim models damage and survival only (no utility, no positioning).

Usage: python3 data/estimates/kit_relations.py [overlay.json]   (needs simulator/mayhem_sim: cd simulator && make)
"""

import json
import os
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SIM = os.path.join(REPO, "simulator", "mayhem_sim")
OUT = os.path.join(HERE, "kit_relations.json")
from common import aramhex_patches  # noqa: E402
PATCHES = aramhex_patches(2)
CAND = 0.005
THIN = 0.01
TRIALS = 1000
REF_AP, REF_AD = 450, 250


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def base(i):
    return i % 10000 if i and i > 100000 else i


def spearman(xs, ys):
    if len(xs) < 4:
        return None
    rank = lambda v: {i: r for r, i in enumerate(sorted(range(len(v)), key=lambda k: v[k]))}
    rx, ry = rank(xs), rank(ys)
    n = len(xs)
    d = sum((rx[i] - ry[i]) ** 2 for i in range(n))
    return round(1 - 6 * d / (n * (n * n - 1)), 3)


def kit(c):
    ratios, onhit, crit, moves = {}, 0, 0, 0
    dmg = {"ap": {"magic": 0.0, "other": 0.0}, "ad": {"magic": 0.0, "other": 0.0}}
    for a in c.get("abilities", []):
        if a["geometry"].get("move"):
            moves += 1
        for h in a["hits"]:
            if h.get("alt"):
                continue
            s = h["scaling"]
            for k, v in s.items():
                if k != "const":
                    ratios[k] = round(ratios.get(k, 0) + v, 3)
            if "onhit" in h["calc"].lower():
                onhit += 1
            if "crit" in s or "crit" in h["calc"].lower():
                crit += 1
            if h["target"] != "flat":
                continue
            for build, extra in (("ap", s.get("ap", 0) * REF_AP), ("ad", s.get("bonus_ad", 0) * REF_AD)):
                v = s.get("const", 0) + extra
                dmg[build]["magic" if h["type"] == "magic" else "other"] += v
    share = {b: round(x["magic"] / (x["magic"] + x["other"]), 3) if x["magic"] + x["other"] else None for b, x in dmg.items()}
    r = next((a for a in c.get("abilities", []) if a["slot"] == "R"), None)
    return {"ratios": ratios, "magic_if_ap": share["ap"], "magic_if_ad": share["ad"], "onhit_hits": onhit, "crit_hits": crit,
            "resource": c.get("resource", {}).get("kind"), "ult_cd": r and r.get("cooldown"), "moves": moves,
            "kit_effects": sorted((c.get("kit") or {}).get("effects", {})), "parse": c.get("parse_quality")}


def simulate(champ, items):
    out = subprocess.run([SIM, "--champ", champ, "--items", ",".join(items), "--trials", str(TRIALS), "--threads", "1",
                          "--seed", "7", "--json"], capture_output=True, text=True, timeout=120, cwd=os.path.dirname(SIM))
    if out.returncode:
        return None
    s = json.loads(out.stdout)["builds"][0]["summary"]
    return {"dmg": s["damage_per_fight"], "alive": s["time_alive"], "dps": s["mean_dps"]}


def main():
    if len(sys.argv) > 1:
        ov = load(sys.argv[1])
    else:
        with urllib.request.urlopen("https://deeparam.com/data/overlay.json", timeout=60) as r:
            ov = json.load(r)
    lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=os.path.dirname(SIM)).stdout)
    sim_key = {i["id"]: i["key"] for i in lst["items"] if i.get("modeled")}
    legendary = {i["id"] for i in lst["items"] if i.get("slot") == "legendary"}
    names = {i["id"]: i["name"] for i in lst["items"]}
    champs = {c["id"]: c for c in load(os.path.join(REPO, "simulator", "data", "champions.json"))["champions"]}
    ids = load(os.path.join(REPO, "web", "src", "data", "champion-ids.json"))
    games, buys = {}, {}
    for p in PATCHES:
        f = os.path.join(REPO, "data", "aramhex", "patches", p, "items.json")
        if not os.path.exists(f):
            continue
        for ch, v in load(f).items():
            g = games.setdefault(ch, [0, 0])
            g[0] += v["all"][0]
            g[1] += v["all"][1]
            for i, (n, w) in v["items"].items():
                b = buys.setdefault(ch, {}).setdefault(base(int(i)), [0, 0])
                b[0] += n
                b[1] += w

    def one(c):
        ch = c["id"]
        sc = champs.get(ch)
        key = str(ids.get(ch, ch))
        if not sc or key not in games:
            return ch, None
        n, wins = games[key]
        wr = wins / n
        path = [base(it["id"]) for it in [*c.get("items", []), *c.get("full", [])]]
        if len(path) < 2 or any(i not in sim_key for i in path):
            return ch, {"kit": kit(sc), "skipped": "path item the sim doesn't model"}
        last = path[-1]
        rest = [sim_key[i] for i in path[:-1]]
        cand = sorted({i for i, (g, _) in buys[key].items() if g / n >= CAND and i in legendary and i in sim_key
                       and i not in path[:-1]} | {last})
        ref = simulate(ch, rest + [sim_key[last]])
        if not ref:
            return ch, {"kit": kit(sc), "skipped": "sim failed"}
        rows = []
        for i in cand:
            r = ref if i == last else simulate(ch, rest + [sim_key[i]])
            if not r:
                continue
            g, w = buys[key].get(i, [0, 0])
            rows.append({"id": i, "name": names.get(i, str(i)), "dmg": round(r["dmg"] / ref["dmg"] - 1, 3) if ref["dmg"] else 0,
                         "alive": round(r["alive"] - ref["alive"], 2), "buy": round(g / n, 4),
                         "lift": round(w / g - wr, 4) if g >= 200 else None, "card": i == last})
        rows.sort(key=lambda x: -x["dmg"])
        rated = [x for x in rows if x["lift"] is not None and x["buy"] >= THIN]
        agree = spearman([x["dmg"] for x in rated], [x["lift"] for x in rated])
        leads = [f"{x['name']}: sim top {k + 1} for damage (+{x['dmg']:.0%} vs the card's last item), bought in {x['buy']:.1%}"
                 for k, x in enumerate(rows[:3]) if x["buy"] < THIN and not x["card"]]
        me = next((x for x in rows if x["card"]), None)
        lifts = sorted(x["lift"] for x in rated)
        if me and me["lift"] is not None and lifts and rows.index(me) >= 2 * len(rows) / 3 and me["lift"] < lifts[len(lifts) // 2]:
            leads.append(f"card's last item {me['name']}: sim bottom third for damage and win lift {me['lift']:+.1%} below the median")
        return ch, {"kit": kit(sc), "typeShare": c.get("typeShare"), "path": [names.get(i, str(i)) for i in path],
                    "agree": agree, "items": rows, "leads": leads}

    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as ex:
        only = set(filter(None, os.environ.get("CHAMPS", "").split(",")))
        res = dict(ex.map(one, [c for c in ov["champions"] if not only or c["id"] in only]))
    res = {k: v for k, v in sorted(res.items()) if v}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"patches": PATCHES, "trials": TRIALS, "note": __doc__.split("\n\n")[1], "champions": res}, f, indent=1)
        f.write("\n")
    ag = [v["agree"] for v in res.values() if v.get("agree") is not None]
    print(f"{len(res)} champions; agreement median {sorted(ag)[len(ag) // 2] if ag else None}; "
          f"{sum(len(v.get('leads', [])) for v in res.values())} leads -> {os.path.relpath(OUT, REPO)}")


if __name__ == "__main__":
    main()
