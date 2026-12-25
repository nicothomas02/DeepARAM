"""Items built by players who held an augment, per champion (augment-conditional builds).

Same backend as fetch_cn.py (the Mayhem station's champion item table, `hex_station_hero_equip_perf`, which takes an
augment filter): for one champion and one augment, each finished item's share of those games, games and win rate.
The same table with no augment (augmentid=255) is the champion's baseline. One call per champion and augment, so only
each champion's common augments are asked (at least ASK_SHARE of its games or ASK_GAMES games, from augment_perf/<version>.json).

    python3 data/cn/augment_items.py                  # the live patch
    python3 data/cn/augment_items.py --version 16.23  # an earlier patch

Writes augment_items/<version>.json with only what the site shows (shifted: items holders build clearly more):

    {"version", "fetched", "date", "fields": ["item", "share", "usual"],
     "champions": {champion_id: {augment_id: [[item, share with the augment, usual share], ...]}}}

Items under MIN_SHARE of the games or MIN_GAMES games are dropped as fetched. --raw saves every list (with win rates,
research only); --from-raw rebuilds from such a save. Public pages show pick shares only; item win rates with an
augment are augment information (Riot's policy, web/src/lib/augment-policy.ts).
"""
import argparse
import datetime
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from augment_perf import live_version, odp, records  # noqa: E402
from augment_item_points import base_id, finished_items  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "augment_items")
ASK_SHARE = 0.03
ASK_GAMES = 100_000  # or this many games: Protein Shake on Senna is 2.8% of her games but 154k games
MIN_SHARE = 0.02
MIN_GAMES = 300
RAW_FIELDS = ["item", "share", "games", "win_rate"]
FIELDS = ["item", "share", "usual"]
SHIFT_POINTS = 0.05  # web/src/lib/augment-real-items.ts
SHOWN = 4


def items(version, champion_id, augment_id=255, min_share=MIN_SHARE):
    """id_winrate_pickrate_games_wins_sampletag, percents; hide_low_sample=0 or augment-filtered lists come back empty.
    min_share=0 keeps every item with MIN_GAMES games (card-slots/aug_groups.py compares two items however rare)."""
    _, payload = odp("hex_station_hero_equip_perf", {
        "version_id": version, "championid": champion_id, "augmentid": augment_id, "item_type": 0,
        "hide_low_sample": 0, "sort_metric": 1, "sort_order": 2,
    })
    date, recs = records(payload, "datadetails")
    rows = []
    for s in recs:
        item, wr, share, games = int(s[0]), float(s[1]) / 100, float(s[2]) / 100, int(s[3])
        if share >= min_share and games >= MIN_GAMES:
            rows.append([item, round(share, 4), games, round(wr, 4)])
    rows.sort(key=lambda r: -r[1])
    return date, rows


def fresh(version, days):
    """True when OUT/<version>.json was fetched fewer than `days` days ago (thousands of calls: not every day)."""
    try:
        with open(os.path.join(OUT, f"{version}.json"), encoding="utf-8") as f:
            fetched = json.load(f).get("fetched", "")
        return days > 0 and (datetime.date.today() - datetime.date.fromisoformat(fetched)).days < days
    except (OSError, ValueError):
        return False


def shifted(base, rows):
    """Items an augment's holders build clearly more than the champion's players overall: at least SHIFT_POINTS more of
    their games, MIN_GAMES games, the SHOWN biggest shifts, as [item, share with the augment, usual share]."""
    usual = {item: share for item, share, *_ in base}
    more = [[item, share, usual.get(item, 0.0)] for item, share, games, _ in rows
            if games >= MIN_GAMES and share - usual.get(item, 0.0) >= SHIFT_POINTS]
    return sorted(more, key=lambda r: r[2] - r[1])[:SHOWN]


HOLDER_STYLE = os.path.join(HERE, "..", "..", "web", "src", "data", "holder-style.json")
ARCHETYPES = os.path.join(HERE, "..", "estimates", "build_archetypes.json")
CHAMPION_IDS = os.path.join(HERE, "..", "..", "web", "src", "data", "champion-ids.json")
HOLDER_MIN = 0.003  # a style's win change from holding the augment under this (both ways) is left out


def merged(rows):
    """A list's rows by the engine's item id: a Mayhem copy (126697) and the plain item (6697) added up as one,
    [item, share, games, win rate]."""
    out = {}
    for i, sh, g, wr in rows:
        o = out.setdefault(base_id(i), [base_id(i), 0.0, 0, 0.0])
        o[3] = (o[3] * o[2] + wr * g) / (o[2] + g) if o[2] + g else 0.0
        o[1] += sh
        o[2] += g
    return list(out.values())


def holder_styles(raw):
    """How holding an augment changes each of a champion's build styles (the engine's holderStyle rule): for every
    champion with two or more styles (build_archetypes.json) and every augment fetched, each style's core items' win rate
    among holders minus without the augment (games-weighted over the core items both lists hold, at least two of three),
    centred over the champion's styles so the augment's own lift drops out, and the share of holders who build the core
    (mean over its items). Kai'Sa with Ethereal Weapon: AP core +1.4 pts and 61% of holders, on-hit core -1.4 and 5%.
    Correlational, like every build table; the engine adds these to the styles' own win rates."""
    with open(ARCHETYPES, encoding="utf-8") as f:
        arch = json.load(f)["champions"]
    with open(CHAMPION_IDS, encoding="utf-8") as f:
        alias = {str(v): a for a, v in json.load(f).items()}
    out = {"version": raw["version"], "date": raw["date"],
           "fields": "styles: {style: [win rate, games]}; augments: {augment: {style: [win change, holder share]}}", "champions": {}}
    for cid, c in raw["champions"].items():
        styles = arch.get(cid) or []
        if len(styles) < 2 or not c.get("base"):
            continue
        base = {r[0]: r for r in merged(c["base"])}

        def core(rows, items):
            items = [base_id(i) for i in items]  # archetype cores can name Mayhem ids (Rengar's Hubris 126697)
            got = [rows[i] for i in items if i in rows]
            if len(got) < 2:
                return None
            games = sum(r[2] for r in got)
            return sum(r[1] for r in got) / len(items), sum(r[3] * r[2] for r in got) / games

        augs = {}
        for a, rows in c["augments"].items():
            held = {r[0]: r for r in merged(rows)}
            got = {}
            for s in styles:
                b, h = core(base, s["core"]), core(held, s["core"])
                if b and h:
                    got[s["style"]] = (h[1] - b[1], h[0])
            if len(got) < 2:
                continue
            mean = sum(v[0] for v in got.values()) / len(got)
            if max(abs(v[0] - mean) for v in got.values()) < HOLDER_MIN:
                continue
            augs[a] = {st: [round(v[0] - mean, 4), round(v[1], 3)] for st, v in got.items()}
        if augs and cid in alias:
            out["champions"][alias[cid]] = {"styles": {s["style"]: [s["win_rate"], s["games"]] for s in styles}, "augments": augs}
    with open(HOLDER_STYLE, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    return sum(len(c) for c in out["champions"].values())


HOLDER_ITEMS = os.path.join(HERE, "..", "..", "web", "src", "data", "holder-items.json")
ADOPT_SHARE, ADOPT_PULL, ADOPT_WIN = 0.30, 0.15, -0.005
HOLDER_KEEP = 0.05  # holders building a path item that wins more than the adopted one keep it from this share up


def holder_items(raw):
    """Items a champion's holders of an augment adopt (the engine's holderItems rule): finished items at least
    ADOPT_SHARE of holders build, ADOPT_PULL more than the champion's players without it, winning at least as often as
    the holders' average finished item less half a point (Senna with Protein Shake: Jak'Sho 51% vs 3%, 57.7%). Each as
    [item, holder share, usual share, holder win rate, the finished items that stay when it joins the path]."""
    with open(CHAMPION_IDS, encoding="utf-8") as f:
        alias = {str(v): a for a, v in json.load(f).items()}
    finished = finished_items()
    out = {"version": raw["version"], "date": raw["date"],
           "fields": "[item, holder share, usual share, holder win rate, [finished items that stay: the other adopted ones, those holders "
                     "build less than ADOPT_PULL under it, and those built by HOLDER_KEEP+ of holders that win more]]", "champions": {}}
    for cid, c in raw["champions"].items():
        if cid not in alias or not c.get("base"):
            continue
        base = {r[0]: r for r in merged(c["base"]) if r[0] in finished}
        augs = {}
        for a, rows in c["augments"].items():
            fin = [r for r in merged(rows) if r[0] in finished]
            if not fin:
                continue
            avg = sum(r[3] * r[2] for r in fin) / sum(r[2] for r in fin)
            add = [r for r in fin if r[1] >= ADOPT_SHARE and r[1] - base.get(r[0], [0, 0])[1] >= ADOPT_PULL and r[3] - avg >= ADOPT_WIN]
            if not add:
                continue
            # every other path item can make room for it (the engine's rule): one holders build ADOPT_PULL less, or that
            # wins no more among them, or too few of them build to tell
            stays = lambda r, x: x[0] != r[0] and (x[0] in {y[0] for y in add} or x[1] > r[1] - ADOPT_PULL or (x[1] >= HOLDER_KEEP and round(x[3], 3) > round(r[3], 3)))
            augs[a] = [[r[0], round(r[1], 3), round(base.get(r[0], [0, 0])[1], 3), round(r[3], 3), sorted(x[0] for x in fin if stays(r, x))]
                       for r in sorted(add, key=lambda r: -r[1])]
        if augs:
            out["champions"][alias[cid]] = augs
    with open(HOLDER_ITEMS, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    return sum(len(c) for c in out["champions"].values())



HOLDER_OPENS = os.path.join(HERE, "..", "..", "web", "src", "data", "holder-opens.json")
AUGMENT_OPENS = os.path.join(HERE, "..", "..", "web", "src", "data", "augment-opens.json")
OPEN_PULL, OPEN_DROP = HOLDER_KEEP, 0.01


# a turned form -> the item you buy (build-engine.ts TRANSFORMED_FROM): holders' lists name the bought item
TRANSFORMED_FROM = {3040: 3003, 3042: 3004, 3121: 3119, 2530: 2526, 3160: 3154}


def holder_opens(raw):
    """What the champion's holders of an augment say about each item the simulator has it open (augment-opens.json, the
    engine's opensRealGate): 1 = they back it (built OPEN_PULL more than by the champion's players without the augment,
    and among holders winning no more than half a point under the item it replaces, where both have 300+ games); -1 = they
    contradict it (built no more than OPEN_DROP over usual, or winning a point under the item it replaces); left out =
    no list for the pair, or in between (the champion's real lead decides then)."""
    with open(CHAMPION_IDS, encoding="utf-8") as f:
        cid = {a.lower(): str(v) for a, v in json.load(f).items()}
    with open(AUGMENT_OPENS, encoding="utf-8") as f:
        opens = json.load(f)["augments"]
    out = {"version": raw["version"], "date": raw["date"], "fields": "augments: {augment: {champion: 1 backs | -1 contradicts}}", "augments": {}}
    for a, cs in opens.items():
        for c, o in cs.items():
            ch = raw["champions"].get(cid.get(c.lower(), ""), {})
            rows = next((ch.get("augments", {}).get(k) for k in (a, str(int(a) + 1000), str(int(a) - 1000)) if ch.get("augments", {}).get(k)), None)
            if not rows or not ch.get("base"):
                continue
            h = {r[0]: r for r in merged(rows)}
            b = {r[0]: r for r in merged(ch["base"])}
            it, vs = (TRANSFORMED_FROM.get(base_id(o[x]), base_id(o[x])) for x in ("item", "vs"))
            share = h[it][1] if it in h else 0.0
            usual = b[it][1] if it in b else 0.0
            win = h[it][3] if it in h and h[it][2] >= 300 else None
            win_vs = h[vs][3] if vs in h and h[vs][2] >= 300 else None
            both = win is not None and win_vs is not None
            if share - usual >= OPEN_PULL and (not both or win - win_vs >= ADOPT_WIN):
                v = 1
            elif share - usual <= OPEN_DROP or (both and win - win_vs < -OPEN_DROP):
                v = -1
            else:
                continue
            out["augments"].setdefault(a, {})[c] = v
    with open(HOLDER_OPENS, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    return sum(len(c) for c in out["augments"].values())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    ap.add_argument("--every", type=int, default=0, help="skip when this patch's file was fetched fewer than EVERY days ago")
    ap.add_argument("--raw", default=None, help="also save every list fetched (research; ~6 MB) to this path")
    ap.add_argument("--ask-games", type=int, default=ASK_GAMES, help="ask for augments with this many games of the champion's too (for augment_item_points.py: 50000, about 12,000 calls)")
    ap.add_argument("--from-raw", default=None, help="rebuild the file from a --raw save instead of fetching")
    args = ap.parse_args()
    version = args.version or live_version()
    if fresh(version, args.every):
        print(f"{os.path.basename(__file__)} {version}: fetched under {args.every} days ago, skipped")
        return
    with open(os.path.join(HERE, "augment_perf", f"{version}.json"), encoding="utf-8") as f:
        perf = json.load(f)["champions"]
    asks = [(cid, 255) for cid in perf] + [
        (cid, a) for cid, c in perf.items() for a, games, *_ in c["augments"] if games / c["games"] >= ASK_SHARE or games >= args.ask_games
    ]
    if args.from_raw:
        with open(args.from_raw, encoding="utf-8") as f:
            raw = json.load(f)
    else:
        with ThreadPoolExecutor(6) as ex:
            got = list(ex.map(lambda x: items(version, x[0], x[1]), asks))
        raw = {"version": version, "date": max((d for d, _ in got), default=""), "fields": RAW_FIELDS, "champions": {}}
        for (cid, a), (_, rows) in zip(asks, got):
            c = raw["champions"].setdefault(cid, {"base": [], "augments": {}})
            if a == 255:
                c["base"] = rows
            elif rows:
                c["augments"][str(a)] = rows
        if args.raw:
            with open(args.raw, "w", encoding="utf-8") as f:
                json.dump(raw, f, separators=(",", ":"))
    out = {"version": version, "fetched": datetime.date.today().isoformat(), "date": raw["date"], "fields": FIELDS, "champions": {}}
    for cid, c in raw["champions"].items():
        kept = {a: more for a, rows in c["augments"].items() if (more := shifted(c["base"], rows))}
        if kept:
            out["champions"][cid] = kept
    print(f"holder items: {holder_items(raw)} champion-augment rows -> {os.path.relpath(HOLDER_ITEMS)}")
    print(f"holder styles: {holder_styles(raw)} champion-augment rows -> {os.path.relpath(HOLDER_STYLE)}")
    print(f"holder opens: {holder_opens(raw)} champion-augment openings -> {os.path.relpath(HOLDER_OPENS)}")
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{version}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = sum(len(c) for c in out["champions"].values())
    print(f"augment_items {version} ({out['date']}): {len(asks)} asks, {n} champion-augment lists kept -> {os.path.relpath(path)}")


if __name__ == "__main__":
    main()
