"""What an augment is worth with the right items: a Projected value for augments whose holders mostly miss the items
that make it work (Nico 2026-12-06: "Add right items value").

For each augment with known follow-up items (the simulator's top three for it in augment_items.json, plus the item
pairs confirmed in real lobbies, web/src/data/augment-items.json), on the live patch:

  - edge_c: the augment's holders' win rate minus their champion's win rate, per champion (300+ holder games);
  - s_c: the share of that champion's games that build one of the items (its usual build, capped at 1);
  - all = the games-weighted edge; right = the edge weighted by games x s_c (the champions who build those items);
  - delta = right - all, with a 95% range from resampling champions.

It is shown only where the holders mostly miss the items (games-weighted s_c under 50%) and the range is above 0.
ASSUMPTION: champions who usually build the items stand in for holders who build them. This compares champions, so
champion type is mixed in; within one champion, the owner's archive is far too small to measure it (Apex Inventor:
191 holders, a 95% range of +-15 points), so the archive split is stored as a check, never as the value.

    python3 data/estimates/augment_right_items.py [--archive archive-players.json]
"""

import argparse
import json
import os
import random

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "data", "estimates", "augment_right_items.json")
MIN_GAMES = 300      # holder games on a champion
MAX_BUILT = 0.5      # "mostly miss": games-weighted share of builders under this
TOP = 3
BOOT = 2000


def read(path):
    with open(os.path.join(ROOT, path)) as f:
        return json.load(f)


def base_id(i):
    return i % 10000 if i >= 100000 else i


def item_sets():
    """Augment id -> follow-up item ids."""
    sets = {}
    for aid, a in read("data/estimates/augment_items.json")["augments"].items():
        if not a.get("check", {}).get("listed"):
            continue
        rows = sorted((r for r in a["items"] if not r.get("projected")), key=lambda r: -(r["boost"] - r["se"]))[:TOP]
        sets[int(aid)] = {base_id(r["id"]) for r in rows}
    for p in read("web/src/data/augment-items.json")["pairs"]:
        sets.setdefault(p["augment"], set()).add(p["item"])
    return sets


def champion_rows(aug, items, au, he, it):
    out = []
    for c, m in au.items():
        if str(aug) not in m or c not in he or c not in it:
            continue
        n, w = m[str(aug)]
        if n < MIN_GAMES:
            continue
        hn, hw = he[c]
        total = it[c]["all"][0] or 1
        s = min(1.0, sum(it[c]["items"].get(str(i), [0])[0] for i in items) / total)
        out.append((s, w / n - hw / hn, n))
    return out


def weighted(rows):
    g = sum(n for _, _, n in rows)
    gs = sum(n * s for s, _, n in rows)
    if not g or not gs:
        return None
    every = sum(n * e for _, e, n in rows) / g
    right = sum(n * s * e for s, e, n in rows) / gs
    return every, right, gs / g


def archive_check(path, aug, items, k=2):
    """Within the owner's archive: holders who built an item in their first k legendaries vs not, against their
    champion, minus the same split for players of those champions without the augment (winners finish more items)."""
    if not path or not os.path.exists(path):
        return None
    sim_items = read("simulator/data/items.json")["items"]
    legend = {v["id"] for v in sim_items.values() if v.get("slot") == "legendary"}
    rows = [r for r in json.load(open(path)) if "items_in_order" in r]
    cw = {}
    for r in rows:
        n, w = cw.get(r["champion_id"], (0, 0))
        cw[r["champion_id"]] = (n + 1, w + r["win"])

    def resid(r):
        n, w = cw[r["champion_id"]]
        return r["win"] - (w - r["win"] + 15) / (n - 1 + 30)

    def early(r):
        return [i for i in r["items_in_order"] if i in legend][:k]

    champs = {r["champion_id"] for r in rows if aug in r["augments"]}
    H = [r for r in rows if aug in r["augments"] and len(early(r)) >= k]
    N = [r for r in rows if aug not in r["augments"] and r["champion_id"] in champs and len(early(r)) >= k]

    def gap(group):
        a = [resid(r) for r in group if set(early(r)) & items]
        b = [resid(r) for r in group if not set(early(r)) & items]
        return None if len(a) < 3 or len(b) < 3 else sum(a) / len(a) - sum(b) / len(b)

    def did(H, N):
        x, y = gap(H), gap(N)
        return None if x is None or y is None else x - y

    d = did(H, N)
    if d is None:
        return None
    rnd = random.Random(1)
    bs = sorted(v for v in (did([rnd.choice(H) for _ in H], [rnd.choice(N) for _ in N]) for _ in range(500)) if v is not None)
    return {"holders": len(H), "gap": round(d, 4), "ci": [round(bs[int(0.025 * len(bs))], 4), round(bs[int(0.975 * len(bs))], 4)]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--archive", default=os.environ.get("DEEPARAM_ARCHIVE_PLAYERS", ""))
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    patch = read("data/aramhex/patches/index.json")["latest"]
    P = f"data/aramhex/patches/{patch}/"
    au, he, it = read(P + "augments.json"), read(P + "heroes.json"), read(P + "items.json")
    out = {}
    for aug, items in sorted(item_sets().items()):
        rows = champion_rows(aug, items, au, he, it)
        if len(rows) < 8:
            continue
        w = weighted(rows)
        if not w:
            continue
        every, right, built = w
        rnd = random.Random(aug)
        boots = []
        for _ in range(BOOT):
            b = weighted([rnd.choice(rows) for _ in rows])
            if b:
                boots.append(b[1] - b[0])
        boots.sort()
        lo, hi = boots[int(0.025 * len(boots))], boots[int(0.975 * len(boots))]
        out[str(aug)] = {
            "items": sorted(items),
            "champions": len(rows),
            "games": sum(n for _, _, n in rows),
            "built": round(built, 3),
            "edge": round(every, 4),
            "delta": round(right - every, 4),
            "delta_ci": [round(lo, 4), round(hi, 4)],
            "show": built < MAX_BUILT and lo > 0,
            "archive": archive_check(args.archive, aug, items),
        }
    doc = {"patch": patch,
           "about": "Projected: each augment's win-rate edge on the champions who usually build its follow-up items, "
                    "minus its edge overall (delta, win-rate fraction); see data/estimates/augment_right_items.py.",
           "augments": out}
    with open(args.out, "w") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")
    shown = [k for k, v in out.items() if v["show"]]
    print(f"wrote {args.out}: {len(out)} augments, {len(shown)} shown", flush=True)


if __name__ == "__main__":
    main()
