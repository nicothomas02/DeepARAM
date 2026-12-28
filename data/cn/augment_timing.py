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
# augmentRound (engine): rebuilt by hand with --engine-only (engine data changes go through the engine queue). What taking a card at this round adds to its usual lift. Rounds under ENGINE_GAMES don't count
# (web/src/lib/augment-timing.ts ROUND_MIN_GAMES); Pentakill's marker and Empowers aren't picks (their rounds differ).
ENGINE_OUT = os.path.join(HERE, "..", "..", "web", "src", "data", "augment-round-lift.json")
ENGINE_GAMES = 20_000
NOT_PICKS = {3170, 3171, 3172, 3173, 3176}
# A round counts as one of the augment's own when it is taken there at least this share as often as at its most common
# round. The table's round is the pick's place in the player's augment list, and Pentakill's two cards fill the first two
# places: a Pentakill player's first real pick is listed as the 3rd. In 371 recorded games (16.22-16.24) 79% of the picks
# outside an augment's own rounds were Pentakill players', so those rows describe the headliner or another odd game, not
# the card at that pick (the three Breads, normally offered at picks 3 and 4, all read +7 to +8 at pick 2). Every patch
# has an empty gap from 11% to 22%; 15% sits in it. web/src/lib/augment-timing.ts USUAL_SHARE is the same cut.
USUAL_SHARE = 0.15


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


def usual(rows):
    """The rows of the augment's own rounds (USUAL_SHARE), with enough games."""
    top = max((g for _, g, *_ in rows), default=0)
    return [r for r in rows if r[1] >= ENGINE_GAMES and r[1] >= USUAL_SHARE * top]


def round_points(rows):
    """[points at round 1..4]: the round's lift minus the augment's lift over its own rounds (games-weighted), in win-rate
    points to a hundredth. A round outside them takes the nearest own round's points: hiding an augment's first or last
    round, that misses its real points by 0.8 on average, 0 misses by 1.4 (three patches). None under two own rounds."""
    own = usual(rows)
    if len(own) < 2:
        return None
    flat = sum(g * lift for _, g, _, lift in own) / sum(g for _, g, *_ in own)
    at = {r: round(100 * (lift - flat), 2) + 0.0 for r, _, _, lift in own}
    return [at[min(at, key=lambda r: abs(r - k))] for k in (1, 2, 3, 4)]


def engine_rounds(out):
    """augment-round-lift.json: {augment: round_points} for every augment with two rounds of its own."""
    rounds = {a: p for a, rows in out["augments"].items() if int(a) not in NOT_PICKS and (p := round_points(rows))}
    with open(ENGINE_OUT, "w", encoding="utf-8") as f:
        json.dump({"about": "augmentRound: win-rate points a card's lift at augment pick 1-4 sits above (or below) its lift over all its usual "
                            "picks, all champions together (data/cn/augment_timing.py); a pick it is rarely taken at has its nearest usual pick's",
                   "version": out["version"], "date": out["date"], "augments": rounds}, f, separators=(",", ":"))
        f.write("\n")
    print(f"augment-round-lift.json {out['version']}: {len(rounds)} augments")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    ap.add_argument("--engine-only", action="store_true", help="rebuild web/src/data/augment-round-lift.json from the saved file")
    args = ap.parse_args()
    version = args.version or live_version()
    if args.engine_only:
        with open(os.path.join(OUT, f"{version}.json"), encoding="utf-8") as f:
            engine_rounds(json.load(f))
        return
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
