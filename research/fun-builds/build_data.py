#!/usr/bin/env python3
"""research/fun-builds/out/*.json -> web/src/data/fun-builds.json (Tier List Fun builds tab, champion pages' More
playstyles card). Estimated (simulator); every number is relative to the champion's usual playstyle at its own best.

    python3 research/fun-builds/build_data.py [OUT_DIR] [web/src/data/fun-builds.json]
"""
import glob, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ceiling as C

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(C.ROOT, "research/fun-builds/out")
DST = sys.argv[2] if len(sys.argv) > 2 else os.path.join(C.ROOT, "web/src/data/fun-builds.json")
STAT = {k: v["name"].replace(" shard (Gold)", "") for k, v in C.SHARDS.items()}


def item_id(k): return C.ITEMS[k]["id"]
def aug_id(k): return C.AUGS[k]["id"]


def cues(st):
    t, a = st["top_situations"], st["all_situations"]
    out = []
    if t["hp"] > a["hp"] * 1.15: out.append("tanky")
    if t["hp"] < a["hp"] * 0.85: out.append("squishy")
    if t["mr"] < a["mr"] - 8: out.append("low-mr")
    if t["armor"] < a["armor"] - 12: out.append("low-armor")
    if t["phys"] > a["phys"] + 0.1: out.append("ad-heavy")
    if t["phys"] < a["phys"] - 0.1: out.append("ap-heavy")
    return out


PAIRS_FILE = os.path.join(C.ROOT, "research/augment-pairs/pairs.json")
PAIRS = json.load(open(PAIRS_FILE))["champions"] if os.path.exists(PAIRS_FILE) else {}
# The build engine's tier odds (web/src/lib/engine/build-engine.ts TIER_ODDS.later, archive since 16.21, Nico approved
# 2026-11-24) and cards a screen can show (3 offered + one reroll each).
# Real-game calibration of simulated pair synergy (research/augment-pairs/archive_check.py, archived games): the share of
# a simulated synergy that shows up in real damage shares, relative to a simulated single-augment gain. 2026-12-01:
# 0.37 (95% interval of the pair slope touches zero), so the site shows synergies at about a third of the simulator's.
_CHECK = os.path.join(C.ROOT, "research/augment-pairs/archive_check.json")
KAPPA = 0.37
if os.path.exists(_CHECK):
    KAPPA = max(0.0, min(1.0, json.load(open(_CHECK))["damage"]["share_z"]["pair_vs_single"] or 0.0))
TIER_LATER = {"gold": 0.453, "prismatic": 0.25, "silver": 0.296}
SCREENS, SCREEN_DRAWS = 4, 6


def both_offered(champ, a, b):
    """Share of games (0-1) whose four augment screens show both augments of a pair at some point, with an even draw
    from the champion's Mayhem pool at each tier (estimated; ignores offer weights and headliners)."""
    pool = C.POOL.get(str(C.CID[champ])) or []
    size = {}
    for x in pool:
        r = C.AUGS.get(x, {}).get("rarity")
        if r: size[r] = size.get(r, 0) + 1
    def seen(x):
        r = C.AUGS.get(x, {}).get("rarity")
        if not r or not size.get(r): return 0.0
        p = TIER_LATER.get(r, 0) * min(1.0, SCREEN_DRAWS / size[r])
        return 1 - (1 - p) ** SCREENS
    return round(seen(a) * seen(b), 3)


ORDER = ["crit", "onhit", "lethality", "ap", "fighter", "tank", "enchanter"]
RELABELED = []


def label_fits(style, counts, n):
    """As web/src/lib/champion-page.ts labelFits: at least half the items count toward the name, or it is the class
    most of them count toward (ties too) with two or more."""
    mine, top = counts.get(style, 0), max(counts.values(), default=0)
    return mine * 2 >= n or (mine == top and mine >= 2)


def relabel(champ, rows, log):
    """A playstyle's name follows its items (Nico 2026-12-06: "make sure builds match"): a style row whose legendaries
    (boots left out) don't read as its name takes the class most of them read as (labelStyles), and is dropped when
    another row of the champion already has that name. Combo rows keep theirs (named by their augments)."""
    by_id = {i["id"]: i for i in C.ITEMS.values()}
    # as web/src/lib/items.ts styleRoles: Mayhem's own copies (123430 Rite of Ruin) under either id
    def item(i):
        for k in (i, i % 10000, 120000 + i % 10000):
            if by_id.get(k, {}).get("roles") or by_id.get(k, {}).get("role"): return by_id[k]
        return by_id.get(i, by_id.get(i % 10000, {}))
    out = []
    for r in rows:
        if r["style"] == "combo":
            out.append(r); continue
        legs = [i for i in r["items"] if item(i).get("slot") != "boots"]
        counts = {}
        for i in legs:
            it = item(i)
            for st in set(C.item_styles(it.get("roles") or [it.get("role")])):
                counts[st] = counts.get(st, 0) + 1
        if label_fits(r["style"], counts, len(legs)):
            out.append(r); continue
        top = max(counts.values(), default=0)
        to = next((x for x in ORDER if counts.get(x, 0) == top and top >= 2), None)
        taken = to is None or any(o is not r and o["style"] == to for o in rows)
        log.append({"champion": champ, "from": r["style"], "to": None if taken else to, "items": r["items"],
                    "count": counts.get(r["style"], 0), "of": len(legs), "reads_as": to})
        if not taken:
            out.append({**r, "style": to, "relabeled": r["style"]})
    return out


def main():
    champs, patch = {}, None
    for f in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        d = json.load(open(f))
        if "builds" not in d: continue
        usual = d["builds"]["usual"]["items"]
        ref = d.get("reference", "usual_best")
        ub = d["builds"][ref]
        # No searched style matches the usual build (enchanters, and usual builds that mix playstyles): the comparison
        # would be searched items against untuned mixed ones, so those styles are shown without a verdict ("unrated").
        rows = []
        for k, b in d["builds"].items():
            st = b.get("vs_usual_best")
            if not k.startswith("style:") or not st: continue
            # a style whose best build is the usual build (4+ of its legendaries) is the champion's own: not a new playstyle
            same = len(set(b["items"][1:]) & set(usual[1:]))
            rows.append({"style": k.split(":", 1)[1], "items": [item_id(x) for x in b["items"]], "augments": [aug_id(x) for x in b["augments"]],
                         "anvils": [STAT[x] for x in b["anvils"]], "mean": round(st["mean"], 1), "best": round(st["p95"], 1),
                         "bestLow": round(st["p95_lo"], 1), "wins": round(st["win_share"], 3), "verdict": b.get("verdict", "").split(", ")[0] if d.get("own_style") else "unrated",
                         "flags": [x for x in b.get("verdict", "").split(", ")[1:]], "cues": cues(st), "usual": same >= 4 or k == d.get("own_style"),
                         "rare": [item_id(x) for x in b["items"][1:] if b["item_share"].get(x, 0) < 0.01]})
        # Combo playstyles (research/augment-pairs): a fun:a+b theme build, with what it's worth when only one of the
        # pair shows up (the risk of building toward it) and how often a game offers both.
        pairs = {f"{r['a']}+{r['b']}": r for r in (PAIRS.get(d["champion"]) or {}).get("pairs", [])}
        for k, b in d["builds"].items():
            st = b.get("vs_usual_best")
            th = k.split(":", 1)[1] if k.startswith("fun:") else ""
            if not st or th not in pairs: continue
            pr = pairs[th]
            only = {x: d["builds"].get(f"only:{x}|{th}", {}).get("vs_usual_best") for x in th.split("+")}
            rows.append({"style": "combo", "combo": [aug_id(x) for x in th.split("+")],
                         "items": [item_id(x) for x in b["items"]], "augments": [aug_id(x) for x in b["augments"]],
                         "anvils": [STAT[x] for x in b["anvils"]], "mean": round(st["mean"], 1), "best": round(st["p95"], 1),
                         "bestLow": round(st["p95_lo"], 1), "wins": round(st["win_share"], 3),
                         "verdict": b.get("verdict", "").split(", ")[0] if d.get("own_style") else "unrated",
                         "flags": [x for x in b.get("verdict", "").split(", ")[1:]], "cues": cues(st), "usual": False,
                         "rare": [item_id(x) for x in b["items"][1:] if b["item_share"].get(x, 0) < 0.01],
                         # value beyond the two alone, %, calibrated to real games (KAPPA); synergySim = the simulator's own
                         "synergy": round(100 * (math.exp(KAPPA * pr["synergy"]) - 1)), "synergyLow": round(100 * (math.exp(KAPPA * pr["lo"]) - 1)),
                         "synergySim": round(100 * (math.exp(pr["synergy"]) - 1)),
                         "ifOnly": {str(aug_id(x)): round(v["mean"], 1) for x, v in only.items() if v},
                         "bothOffered": both_offered(d["champion"], *th.split("+"))})
        rows = relabel(d["champion"], rows, RELABELED)
        rows.sort(key=lambda r: -r["best"])
        champs[d["champion"]] = {"id": C.CID[d["champion"]], "role": d["role"], "noise": round(d["noise_floor_p95"], 1),
                                 "usual": {"items": [item_id(x) for x in ub["items"]], "augments": [aug_id(x) for x in ub["augments"]], "anvils": [STAT[x] for x in ub["anvils"]]},
                                 "styles": rows}
    out = {"_note": "Estimated (simulator, Realistic, level 18). research/fun-builds/README.md. Each style's best build vs the champion's usual playstyle at its own best (both with searched items, their best augments and 2 Gold stat anvils), over 120 matchups: mean = average gain %, best = 95th percentile (the 5% of matchups that suit it best), bestLow = its 95% lower bound.",
           "anvils": C.ANVILS, "teams": C.K_TEAMS, "champions": champs}
    json.dump(out, open(DST, "w"), indent=1, ensure_ascii=False)
    for x in RELABELED:
        print(f"relabel {x['champion']} {x['from']} -> {x['to'] or 'dropped'} ({x['count']} of {x['of']} items; reads as {x['reads_as']})")
    print(f"{len(champs)} champions -> {DST}")


if __name__ == "__main__":
    main()
