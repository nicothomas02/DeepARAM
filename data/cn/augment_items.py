"""Items built by players who held an augment, per champion (augment-conditional builds).

Same backend as fetch_cn.py (the Mayhem station's champion item table, `hex_station_hero_equip_perf`, which takes an
augment filter): for one champion and one augment, each finished item's share of those games, games and win rate.
The same table with no augment (augmentid=255) is the champion's baseline. One call per champion and augment, so only
each champion's common augments are asked (at least ASK_SHARE of its games, from augment_perf/<version>.json).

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

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "augment_items")
ASK_SHARE = 0.03
MIN_SHARE = 0.02
MIN_GAMES = 300
RAW_FIELDS = ["item", "share", "games", "win_rate"]
FIELDS = ["item", "share", "usual"]
SHIFT_POINTS = 0.05  # web/src/lib/augment-real-items.ts
SHOWN = 4


def items(version, champion_id, augment_id=255):
    """id_winrate_pickrate_games_wins_sampletag, percents; hide_low_sample=0 or augment-filtered lists come back empty."""
    _, payload = odp("hex_station_hero_equip_perf", {
        "version_id": version, "championid": champion_id, "augmentid": augment_id, "item_type": 0,
        "hide_low_sample": 0, "sort_metric": 1, "sort_order": 2,
    })
    date, recs = records(payload, "datadetails")
    rows = []
    for s in recs:
        item, wr, share, games = int(s[0]), float(s[1]) / 100, float(s[2]) / 100, int(s[3])
        if share >= MIN_SHARE and games >= MIN_GAMES:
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    ap.add_argument("--every", type=int, default=0, help="skip when this patch's file was fetched fewer than EVERY days ago")
    ap.add_argument("--raw", default=None, help="also save every list fetched (research; ~6 MB) to this path")
    ap.add_argument("--from-raw", default=None, help="rebuild the file from a --raw save instead of fetching")
    args = ap.parse_args()
    version = args.version or live_version()
    if fresh(version, args.every):
        print(f"{os.path.basename(__file__)} {version}: fetched under {args.every} days ago, skipped")
        return
    with open(os.path.join(HERE, "augment_perf", f"{version}.json"), encoding="utf-8") as f:
        perf = json.load(f)["champions"]
    asks = [(cid, 255) for cid in perf] + [
        (cid, a) for cid, c in perf.items() for a, games, *_ in c["augments"] if games / c["games"] >= ASK_SHARE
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
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{version}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = sum(len(c) for c in out["champions"].values())
    print(f"augment_items {version} ({out['date']}): {len(asks)} asks, {n} champion-augment lists kept -> {os.path.relpath(path)}")


if __name__ == "__main__":
    main()
