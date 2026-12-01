#!/usr/bin/env python3
"""research/fun-builds/out/*.json -> web/src/data/fun-builds.json (Tier List Fun builds tab, champion pages' More
playstyles card). Estimated (simulator); every number is relative to the champion's usual playstyle at its own best.

    python3 research/fun-builds/build_data.py [OUT_DIR] [web/src/data/fun-builds.json]
"""
import glob, json, os, sys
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
        rows.sort(key=lambda r: -r["best"])
        champs[d["champion"]] = {"id": C.CID[d["champion"]], "role": d["role"], "noise": round(d["noise_floor_p95"], 1),
                                 "usual": {"items": [item_id(x) for x in ub["items"]], "augments": [aug_id(x) for x in ub["augments"]], "anvils": [STAT[x] for x in ub["anvils"]]},
                                 "styles": rows}
    out = {"_note": "Estimated (simulator, Realistic, level 18). research/fun-builds/README.md. Each style's best build vs the champion's usual playstyle at its own best (both with searched items, their best augments and 2 Gold stat anvils), over 120 matchups: mean = average gain %, best = 95th percentile (the 5% of matchups that suit it best), bestLow = its 95% lower bound.",
           "anvils": C.ANVILS, "teams": C.K_TEAMS, "champions": champs}
    json.dump(out, open(DST, "w"), indent=1, ensure_ascii=False)
    print(f"{len(champs)} champions -> {DST}")


if __name__ == "__main__":
    main()
