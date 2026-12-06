# How often real win rates agree with themselves: the most any predictor of them could score on the win-gap check.
#
# The weekly accuracy check grades the simulator (through the shared calibration) on "clear pairs": two of one
# champion's items, or two of its augments, whose real win-rate gap is 2+ standard errors. This asks the same question
# of the real data itself (Nico 2026-12-05, "how close could a perfect simulator get?"): on the pairs that are clear in
# the latest patch, how often does an independent sample of games (the earlier patches pooled) order them the same way?
# A predictor can't beat the data's own reproducibility, so progress reads as a share of what is reachable.
#
# Sampling noise alone is not the limit (games per option are large: a perfect predictor of the true effects would
# agree on ~99.9% of clear pairs). What caps it is that real gaps move between patches and player groups. This is an
# upper bound for a fight simulator: real gaps also carry why people pick things (a cleanse bought when losing, an
# augment leaned into when ahead), which no fight can see, and public data can't split that part out.
#
# Public AramHex data only (data/aramhex/patches); the same options tools/calibration.py grades: each champion's
# PER_CHAMP most-played legendary items and modeled augments in the latest patch, MIN_GAMES+ games each.
#
#   python3 simulator/tools/reproducibility.py
import json, math, os
from collections import defaultdict

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
P = os.path.join(R, "data", "aramhex", "patches")
MIN_GAMES, PER_CHAMP = 300, 10  # as in tools/calibration.py: each champion's 10 most-played options of a kind


def _maps():
    sim = os.path.join(R, "simulator", "data")
    items = json.load(open(os.path.join(sim, "items.json")))["items"]
    augs = json.load(open(os.path.join(sim, "augments.json")))["augments"]
    champs = json.load(open(os.path.join(sim, "champions.json")))["champions"]
    champs = champs.values() if isinstance(champs, dict) else champs
    return ({str(c["champion_id"]): c["id"] for c in champs},
            {str(v["id"]): k for k, v in items.items() if v.get("slot") == "legendary"},
            {str(v["id"]): k for k, v in augs.items()})


def _load(patch, kind, maps):
    """{(champion, kind, key): [games, wins]} for one patch, or None when the patch has no file for that kind."""
    path = os.path.join(P, patch, "items.json" if kind == "item" else "augments.json")
    if not os.path.exists(path):
        return None
    cid, iid, aid = maps
    ids = iid if kind == "item" else aid
    out = {}
    for c, v in json.load(open(path)).items():
        opts = v.get("items", {}) if kind == "item" else v
        for o, gw in opts.items():
            if isinstance(gw, list) and c in cid and o in ids:
                out[(cid[c], kind, ids[o])] = [gw[0], gw[1]]
    return out


def _rates(counts, keep=None):
    return {k: (w / g, math.sqrt(max(w / g * (1 - w / g), 1e-6) / g)) for k, (g, w) in counts.items()
            if g >= MIN_GAMES and (keep is None or k in keep)}


def _top(counts):
    """Each champion's PER_CHAMP most-played options of a kind with MIN_GAMES+ games (the pairs calibration grades)."""
    by = defaultdict(list)
    for k, (g, _) in counts.items():
        if g >= MIN_GAMES:
            by[k[:2]].append((g, k))
    return {k for v in by.values() for _, k in sorted(v, reverse=True)[:PER_CHAMP]}


def agreement(a, b):
    """Of the pairs clear in a (same champion and kind), the share b orders the same way, and how many."""
    by = defaultdict(list)
    for k in a:
        if k in b:
            by[k[:2]].append(k)
    n = agree = 0
    for ks in by.values():
        for i in range(len(ks)):
            for j in range(i + 1, len(ks)):
                x, y = ks[i], ks[j]
                d, db = a[x][0] - a[y][0], b[x][0] - b[y][0]
                if abs(d) >= 2 * math.hypot(a[x][1], a[y][1]) and db != 0:
                    n += 1
                    agree += (d > 0) == (db > 0)
    return (round(agree / n, 3) if n else None), n


def ceiling():
    """Latest patch's clear pairs re-checked on the earlier patches pooled, items and augments together and apart."""
    index = json.load(open(os.path.join(P, "index.json")))
    latest, older = index["latest"], [p for p in index["patches"] if p != index["latest"]]
    maps = _maps()
    out, tot_a, tot_n = {"patch": latest, "against": older}, 0, 0
    for kind in ("item", "augment"):
        now = _load(latest, kind, maps)
        pooled = defaultdict(lambda: [0, 0])
        for p in older:
            for k, (g, w) in (_load(p, kind, maps) or {}).items():
                pooled[k][0] += g
                pooled[k][1] += w
        if not now or not pooled:
            continue
        share, n = agreement(_rates(now, _top(now)), _rates(pooled))
        out[kind] = {"direction_agreement": share, "clear_pairs": n}
        if share is not None:
            tot_a += share * n
            tot_n += n
    out["direction_agreement"] = round(tot_a / tot_n, 3) if tot_n else None
    out["clear_pairs"] = tot_n
    return out


if __name__ == "__main__":
    print(json.dumps(ceiling(), indent=1))
