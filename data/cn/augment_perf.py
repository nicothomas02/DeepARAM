"""Per-champion augment results from the same backend as fetch_cn.py (the Mayhem station's champion augment table).

For every champion, each augment's games, win rate with it, lift over the champion's own win rate and the backend's
95% range for that lift ("reliable" = low end, "upper" = high end). The backend publishes whole-patch numbers per
game version, so one file per patch:

    python3 data/cn/augment_perf.py                  # the live patch (history/patches.csv's last row)
    python3 data/cn/augment_perf.py --version 16.23  # an earlier patch (the backend keeps a few)

Writes augment_perf/<version>.json:

    {"version", "date" (the backend's newest day, YYYYMMDD), "fields",
     "champions": {champion_id: {"games", "win_rate", "augments": [[augment_id, games, lift, low, high], ...]}}}

Rates are fractions (0.0312 = 3.12 pts). The win rate with an augment is the champion's win_rate + lift.
Rows under MIN_GAMES games are left out: their range is too wide to say anything and they'd bloat the file.

Augment win rates are owner-only on the site (Riot's policy, web/src/lib/augment-policy.ts): the web side reads this
file at build time only; the public pages get the bait/sleeper flags (web/src/lib/augment-flags.ts), never the numbers.
"""
import argparse
import csv
import http.client
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_cn import odp as odp_once  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "augment_perf")
MIN_GAMES = 100
FIELDS = ["augment_id", "games", "lift", "low", "high"]


def odp(endpoint, params, tries=4):
    """fetch_cn.odp with retries: the backend now and then times out a handshake or cuts a reply short."""
    for i in range(tries):
        try:
            return odp_once(endpoint, params)
        except (OSError, http.client.HTTPException):
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))


def live_version():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "history", "patches.csv"), encoding="utf-8") as f:
        return list(csv.reader(f))[-1][0]


def records(payload, key):
    if not isinstance(payload, dict):
        return "", []
    text = payload.get(key) or payload.get("datadetails") or payload.get("data_details") or ""
    return str(payload.get("dtstatdate", "")), [r.split("_") for r in text.split("#") if r]


def champion_rows(version):
    """champion id -> (games, win rate) from the station's champion list (rank_id_tier_winrate_wins_pickrate_...)."""
    _, payload = odp("hex_station_hero_rank", {"version_id": version, "sort_metric": 1, "sort_order": 2})
    date, recs = records(payload, "datadetails")
    out = {}
    for s in recs:
        wr, wins = float(s[3]) / 100, int(s[4])
        if wr > 0:
            out[int(s[1])] = (round(wins / wr), wr)
    return date, out


def augment_rows(version, champion_id, stage=255):
    """rank_id_rarity_gainType_games_winrate_lift_reliable_upper_tier, percents."""
    _, payload = odp("hex_hero_augment_performance", {
        "version_id": version, "championid": champion_id, "city_id": 255, "stage": stage, "rarity": 255,
        "gain_filter": 255, "sort_metric": 1, "sort_order": 2,
    })
    date, recs = records(payload, "data_details")
    rows = []
    for s in recs:
        aid, games = int(s[1]), int(s[4])
        if aid <= 0 or games < MIN_GAMES:  # id 0: the backend's own "no augment" row
            continue
        rows.append([aid, games, round(float(s[6]) / 100, 5), round(float(s[7]) / 100, 5), round(float(s[8]) / 100, 5)])
    rows.sort(key=lambda r: -r[1])
    return date, rows


def carry_missing(out, last):
    """Champions the backend left out this time (it now and then answers with no rows) keep the last copy of
    the same patch, so one bad answer doesn't drop them. Adds them to out, returns their ids."""
    if last.get("version") != out["version"]:
        return []
    lost = [c for c in last["champions"] if c not in out["champions"]]
    for c in lost:
        out["champions"][c] = last["champions"][c]
    out["champions"] = dict(sorted(out["champions"].items(), key=lambda kv: int(kv[0])))
    return lost


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    args = ap.parse_args()
    version = args.version or live_version()
    date, champs = champion_rows(version)
    if not champs:
        sys.exit(f"augment_perf: no champion rows for {version}")
    with ThreadPoolExecutor(6) as ex:
        got = dict(zip(champs, ex.map(lambda c: augment_rows(version, c), champs)))
    out = {"version": version, "date": date, "fields": FIELDS, "champions": {}}
    for cid in sorted(champs):
        d, rows = got[cid]
        if rows:
            games, wr = champs[cid]
            out["champions"][str(cid)] = {"games": games, "win_rate": round(wr, 4), "augments": rows}
        date = max(date, d)
    out["date"] = date
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{version}.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            kept = carry_missing(out, json.load(f))
        if kept:
            print(f"augment_perf: no rows this time for champions {', '.join(kept)}; kept their last copy")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = sum(len(c["augments"]) for c in out["champions"].values())
    print(f"augment_perf {version} ({date}): {len(out['champions'])} champions, {n} rows -> {os.path.relpath(path)}")


if __name__ == "__main__":
    main()
