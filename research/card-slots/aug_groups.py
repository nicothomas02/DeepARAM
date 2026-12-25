"""Does a card swap's lead hold inside each augment group? (card swaps' augment screens, 2026-12-24)

recheck_swaps.py drops a replacement when an augment drives its buyers (14%+ of them hold one augment at 4x the usual
rate) or 40%+ of the role's buyers hold an augment that leads to it. Both measures come from the owner archive, pooled
over every champion of the same measured style (AD, AP, Tank), so a champion whose own players win more with the
replacement whatever augment they hold still lost the swap: Briar's Overlord's Bloodmail for Endless Hunger (lead
+2.2 +- 0.23, augment-free +3.0) was dropped because Steel Your Heart drives Bloodmail buys across AD champions.

This asks the champion's own games: for each augment that 2%+ of its games hold (up to 40, most held first), the win
rate of players who finished the replacement against those who finished the card item, both with that augment (the
Mayhem station's champion item table with an augment filter, data/cn/augment_items.items(), every item with 300+
games, however small its pick share). Groups need 300+ games on each side. The 2% is of the champion's games (the
station's champion list): a game holds several augments, so the augment rows add up to about 4x the games. Latest patch
and the one before it in data/cn/history/patches.csv (16.1 follows 15.24).

A champion whose lists didn't all come back keeps its earlier rows for these patches, or has none: a partial set of
groups could flip the 80% agreement either way (Codex review of #1536).

    python3 research/card-slots/aug_groups.py [cid:card item:replacement ...]

With no triples: every swap whose last re-check (recheck-log.json) named an augment or kept it on these groups (fill.yml
runs this before the weekly re-check). A swap that hits an augment screen for the first time is measured by the
re-check itself (recheck_swaps.py calls refresh()). Writes research/card-slots/aug-groups.json:
    {"date", "patches": [latest, previous], "fields": ["groups", "ahead", "lead"],
     "pairs": {"cid:card item:replacement": {patch: [groups, groups the replacement leads, games-weighted lead in pts]}}}
recheck_swaps.py reads it (AUG_GROUPS_*). Pick shares stay public; these win rates are research data only.
"""
import csv, datetime, functools, json, os, sys
from concurrent.futures import ThreadPoolExecutor

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "cn"))
from augment_items import items, merged  # noqa: E402
from augment_perf import augment_rows, champion_rows  # noqa: E402

OUT = os.path.join(R, "research", "card-slots", "aug-groups.json")
GROUP_SHARE, GROUP_MAX, GROUP_GAMES = 0.02, 40, 300
b = lambda i: int(i) % 10000


class Incomplete(Exception):
    """A champion's champion row, augment rows or one of its augment item lists didn't come back."""


def patches_now():
    """[latest patch, the one before] from data/cn/history/patches.csv, its own order (16.1 follows 15.24)."""
    with open(os.path.join(R, "data", "cn", "history", "patches.csv"), encoding="utf-8") as f:
        rows = [r[0] for r in csv.reader(f) if r][1:]
    return [rows[-1], rows[-2]]


@functools.lru_cache(maxsize=None)
def champion_games(version):
    return champion_rows(version)[1]


def groups(version, cid, pairs):
    """{(f, l): [groups, ahead, lead]} for one champion on one patch; Incomplete when any list is missing."""
    games = (champion_games(version).get(int(cid)) or (0,))[0]
    _, ar = augment_rows(version, cid)
    if not games or not ar: raise Incomplete(f"{cid} on {version}: no champion games or augment rows")
    asks = [r[0] for r in sorted(ar, key=lambda r: -r[1]) if r[1] >= GROUP_SHARE * games][:GROUP_MAX]

    def one(a):
        try:
            date, rows = items(version, cid, a, min_share=0)
            return merged(rows) if date else None  # no date: the backend sent no list at all
        except Exception: return None
    with ThreadPoolExecutor(6) as ex: lists = list(ex.map(one, asks))
    if any(x is None for x in lists): raise Incomplete(f"{cid} on {version}: {sum(x is None for x in lists)} of {len(asks)} augment lists missing")
    out = {}
    for f, l in pairs:
        n = ahead = 0; lead = weight = 0.0
        for rows in lists:
            by = {b(r[0]): r for r in rows}
            x, y = by.get(b(l)), by.get(b(f))
            if not x or not y or min(x[2], y[2]) < GROUP_GAMES: continue
            d, w = 100 * (x[3] - y[3]), min(x[2], y[2])
            n += 1; ahead += d > 0; lead += d * w; weight += w
        out[(f, l)] = [n, ahead, round(lead / weight, 2) if weight else None]
    return out


def refresh(pairs, by_champ, patches):
    """Measures each champion's pairs on both patches into pairs ({"cid:f:l": {patch: row}}). A champion with a missing
    list on either patch keeps what it had; returns the champions left as they were."""
    left = []
    for c, ps in sorted(by_champ.items()):
        try: got = {p: groups(p, c, ps) for p in patches}
        except Exception as e:
            print(f"{c}: kept as it was ({e})", flush=True); left.append(c); continue
        for p, rows in got.items():
            for (f, l), v in rows.items(): pairs.setdefault(f"{c}:{f}:{l}", {})[p] = v
        print(c, {f"{f}->{l}": pairs[f"{c}:{f}:{l}"] for f, l in ps}, flush=True)
    return left


def load(patches):
    """aug-groups.json's pairs when they are for these patches, else none."""
    old = json.load(open(OUT)) if os.path.exists(OUT) else {}
    return {k: v for k, v in (old.get("pairs") or {}).items()} if old.get("patches") == patches else {}


def save(pairs, patches):
    head = json.dumps(dict(date=datetime.date.today().isoformat(), patches=patches, fields=["groups", "ahead", "lead"]))[:-1]
    rows = ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(pairs.items()))
    with open(OUT, "w") as fh: fh.write(f"{head}, \"pairs\": {{\n{rows}\n}}}}\n")


def default_triples():
    log = json.load(open(os.path.join(R, "research", "card-slots", "recheck-log.json")))["swaps"]
    return sorted({(str(r["id"]), b(r["card_id"]), b(r["swap_id"])) for r in log if "augment" in r["why"] or r.get("aug_groups")})


def main(argv):
    triples = [(c, b(f), b(l)) for c, f, l in (x.split(":") for x in argv)] or default_triples()
    patches = patches_now()
    by_champ = {}
    for c, f, l in triples: by_champ.setdefault(c, []).append((f, l))
    pairs = load(patches)
    left = refresh(pairs, by_champ, patches)
    save(pairs, patches)
    if left: print(f"::warning::aug_groups.py: {len(left)} champions not refreshed ({', '.join(left)})")


if __name__ == "__main__":
    main(sys.argv[1:])
