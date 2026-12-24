"""Does a card swap's lead hold inside each augment group? (card swaps' augment screens, 2026-12-24)

recheck_swaps.py drops a replacement when an augment drives its buyers (14%+ of them hold one augment at 4x the usual
rate) or 40%+ of the role's buyers hold an augment that leads to it. Both measures come from the owner archive, pooled
over every champion of the same measured style (AD, AP, Tank), so a champion whose own players win more with the
replacement whatever augment they hold still lost the swap: Briar's Overlord's Bloodmail for Endless Hunger (lead
+2.2 +- 0.23, augment-free +3.0) was dropped because Steel Your Heart drives Bloodmail buys across AD champions.

This asks the champion's own games: for each augment that 2%+ of its games hold (up to 40), the win rate of players
who finished the replacement against those who finished the card item, both with that augment (the Mayhem station's
champion item table with an augment filter, data/cn/augment_items.items()). Groups need 300+ games on each side.
Latest patch and the one before.

    python3 research/card-slots/aug_groups.py [cid:card item:replacement ...]

With no triples: every swap whose last re-check (recheck-log.json) named an augment or kept it on these groups (fill.yml
runs this before the weekly re-check). Writes research/card-slots/aug-groups.json:
    {"date", "patches": [latest, previous], "fields": ["groups", "ahead", "lead"],
     "pairs": {"cid:card item:replacement": {patch: [groups, groups the replacement leads, games-weighted lead in pts]}}}
recheck_swaps.py reads it (AUG_GROUPS_*). Pick shares stay public; these win rates are research data only.
"""
import datetime, json, os, sys
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "cn"))
from augment_items import items, merged  # noqa: E402
from augment_perf import augment_rows, live_version  # noqa: E402

OUT = os.path.join(R, "research", "card-slots", "aug-groups.json")
GROUP_SHARE, GROUP_MAX, GROUP_GAMES = 0.02, 40, 300
b = lambda i: int(i) % 10000


def previous(v):
    major, minor = v.split(".")
    return f"{major}.{int(minor) - 1}"


def groups(version, cid, pairs):
    """{(f, l): [groups, ahead, lead]} for one champion on one patch."""
    _, ar = augment_rows(version, cid)
    total = sum(r[1] for r in ar)
    asks = [r[0] for r in ar if total and r[1] >= GROUP_SHARE * total][:GROUP_MAX]

    def one(a):
        try: return merged(items(version, cid, a)[1])
        except Exception: return None
    with ThreadPoolExecutor(6) as ex: lists = list(ex.map(one, asks))
    out = {}
    for f, l in pairs:
        n = ahead = 0; lead = weight = 0.0
        for rows in lists:
            by = {b(r[0]): r for r in rows or []}
            x, y = by.get(b(l)), by.get(b(f))
            if not x or not y or min(x[2], y[2]) < GROUP_GAMES: continue
            d, w = 100 * (x[3] - y[3]), min(x[2], y[2])
            n += 1; ahead += d > 0; lead += d * w; weight += w
        out[(f, l)] = [n, ahead, round(lead / weight, 2) if weight else None]
    return out


def default_triples():
    log = json.load(open(os.path.join(R, "research", "card-slots", "recheck-log.json")))["swaps"]
    return sorted({(str(r["id"]), b(r["card_id"]), b(r["swap_id"])) for r in log if "augment" in r["why"] or r.get("aug_groups")})


def main(argv):
    triples = [(c, b(f), b(l)) for c, f, l in (x.split(":") for x in argv)] or default_triples()
    latest = live_version(); patches = [latest, previous(latest)]
    by_champ = {}
    for c, f, l in triples: by_champ.setdefault(c, []).append((f, l))
    old = json.load(open(OUT)) if os.path.exists(OUT) else {}
    pairs = {k: v for k, v in (old.get("pairs") or {}).items() if old.get("patches") == patches}
    for c, ps in sorted(by_champ.items()):
        for p in patches:
            for (f, l), v in groups(p, c, ps).items():
                pairs.setdefault(f"{c}:{f}:{l}", {})[p] = v
        print(c, {f"{f}->{l}": pairs[f"{c}:{f}:{l}"] for f, l in ps}, flush=True)
    head = json.dumps(dict(date=datetime.date.today().isoformat(), patches=patches, fields=["groups", "ahead", "lead"]))[:-1]
    rows = ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(pairs.items()))
    with open(OUT, "w") as fh: fh.write(f"{head}, \"pairs\": {{\n{rows}\n}}}}\n")


if __name__ == "__main__":
    main(sys.argv[1:])
