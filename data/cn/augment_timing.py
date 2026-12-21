"""Each augment's results by the pick it was taken at (1st to 4th augment), all champions together, one file per patch.

Same backend as fetch_cn.py (the Mayhem station's augment pick timing table):

    python3 data/cn/augment_timing.py                  # the live patch (history/patches.csv's last row)
    python3 data/cn/augment_timing.py --version 16.23  # an earlier patch

Writes augment_timing/<version>.json:

    {"version", "date", "fields": ["round", "games", "win_rate", "lift"],
     "augments": {augment_id: [[round, games, win_rate, lift], ...]}}

round is the augment pick (1 to 4), games how often it was taken there, lift its win rate over the average pick at
that round (fractions). Rounds under MIN_GAMES games are left out. Pick shares by round are public on the site; the
win rates and lifts are the signed-in owner's only (Riot's policy, web/src/lib/augment-policy.ts).
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from augment_perf import live_version, odp, records  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "augment_timing")
MIN_GAMES = 100
FIELDS = ["round", "games", "win_rate", "lift"]


def augment_ids(version):
    """Every augment the station ranks on this patch (rank_id_rarity_...), all rarities."""
    ids = set()
    for rarity in (0, 1, 2, 3):
        _, payload = odp("hex_station_augment_rank", {"version_id": version, "rarity": rarity, "sort_metric": 1, "sort_order": 2})
        ids.update(int(s[1]) for s in records(payload, "datadetails")[1] if len(s) > 1 and s[1].isdigit())
    return sorted(i for i in ids if i > 0)


def timing(version, augment_id):
    """stage_recommend_winrate_lift_tier_games_pickrate_sampletag, percents."""
    _, payload = odp("hex_station_augment_pick_timing", {"version_id": version, "augmentid": augment_id})
    date, recs = records(payload, "datadetails")
    rows = []
    for s in recs:
        r, games = int(s[0]), int(s[5])
        if 1 <= r <= 4 and games >= MIN_GAMES:
            rows.append([r, games, round(float(s[2]) / 100, 4), round(float(s[3]) / 100, 4)])
    return date, rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    args = ap.parse_args()
    version = args.version or live_version()
    ids = augment_ids(version)
    if not ids:
        sys.exit(f"augment_timing: no augments for {version}")
    with ThreadPoolExecutor(6) as ex:
        got = list(ex.map(lambda a: timing(version, a), ids))
    out = {"version": version, "date": max((d for d, _ in got), default=""), "fields": FIELDS, "augments": {}}
    for a, (_, rows) in zip(ids, got):
        if rows:
            out["augments"][str(a)] = rows
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{version}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"augment_timing {version} ({out['date']}): {len(out['augments'])} augments -> {os.path.relpath(path)}")


if __name__ == "__main__":
    main()
