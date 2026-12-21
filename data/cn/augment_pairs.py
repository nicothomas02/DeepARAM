"""Augment pairs per champion: how players who held both augments did against what the two alone predict.

Same backend as fetch_cn.py (the Mayhem station's augment pair table, `hex_augments_relative`): for one champion and
one augment, every other augment held with it, with games, win rate, the expected win rate from the two augments'
own results, and lift = win rate - expected (the pair's synergy). One call per champion and augment, so only each
champion's common augments are asked (at least ASK_SHARE of its games, from augment_perf/<version>.json); a pair
needs one of them, which covers nearly every pair with enough games to say anything.

    python3 data/cn/augment_pairs.py                  # the live patch
    python3 data/cn/augment_pairs.py --version 16.23  # an earlier patch

Writes augment_pairs/<version>.json with only the pairs that say something (keep_pairs: proven or clashing):

    {"version", "fetched", "date", "fields": ["a", "b", "games", "win_rate", "expected", "lift"],
     "champions": {champion_id: [[a, b, games, win_rate, expected, lift], ...]}}   (a < b, fractions)

`expected` and `lift` are recomputed here (keep_pairs). --raw saves every pair fetched for research; --from-raw
rebuilds from such a save. Augment win rates are the signed-in owner's only on the site (Riot's policy,
web/src/lib/augment-policy.ts); public pages get the pair and its verdict, never its numbers (web/src/lib/real-pairs.ts).
"""
import argparse
import datetime
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from augment_perf import live_version, odp, records  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "augment_pairs")
ASK_SHARE = 0.03
MIN_GAMES = 300
PAIR_MIN_GAMES = 1000  # web/src/lib/real-pairs.ts
KEEP_SHARE = 0.02
PAIR_POINTS = 0.01  # web/src/lib/real-pairs.ts
FIELDS = ["a", "b", "games", "win_rate", "expected", "lift"]


def partners(version, champion_id, augment_id):
    """rank_id_games_winrate_expected_lift, percents."""
    _, payload = odp("hex_augments_relative", {
        "version_id": version, "championid": champion_id, "relation_type": 255, "sort_metric": 1, "sort_order": 2,
        "augmentid": augment_id,
    })
    date, recs = records(payload, "data_details")
    rows = []
    for s in recs:
        b, games = int(s[1]), int(s[2])
        if b > 0 and games >= MIN_GAMES:
            rows.append((b, games, round(float(s[3]) / 100, 4), round(float(s[4]) / 100, 4), round(float(s[5]) / 100, 4)))
    return date, rows


def fresh(version, days):
    """True when OUT/<version>.json was fetched fewer than `days` days ago (thousands of calls: not every day)."""
    try:
        with open(os.path.join(OUT, f"{version}.json"), encoding="utf-8") as f:
            fetched = json.load(f).get("fetched", "")
        return days > 0 and (datetime.date.today() - datetime.date.fromisoformat(fetched)).days < days
    except (OSError, ValueError):
        return False


def logit(p):
    return math.log(p / (1 - p))


def keep_pairs(champion, rows):
    """The pairs worth shipping for one champion, with their lift against the two augments added up.

    The backend's own expected win rate is close to the plain average of the two augments' win rates, so two augments
    that are each good look like a synergy just by adding up (lift sd 3.3 pts on 16.24). Expected here adds the two
    augments' own effects on the logit scale over the champion's win rate (no interaction), the same independence
    model as the Duos tab (lift sd 1.35 pts). Kept: PAIR_MIN_GAMES games, both augments at least KEEP_SHARE of the
    champion's games, and a 95% range of the lift wholly PAIR_POINTS or more away from zero (proven or clashing).
    """
    base = champion["win_rate"]
    own = {a: (games / champion["games"], lift) for a, games, lift, *_ in champion["augments"]}
    out = []
    for a, b, games, wr, *_ in rows:
        if games < PAIR_MIN_GAMES or a not in own or b not in own or min(own[a][0], own[b][0]) < KEEP_SHARE:
            continue
        wa, wb = base + own[a][1], base + own[b][1]
        if not (0 < wa < 1 and 0 < wb < 1 and 0 < wr < 1):
            continue
        expected = 1 / (1 + math.exp(-(logit(wa) + logit(wb) - logit(base))))
        lift = wr - expected
        half = 1.96 * math.sqrt(wr * (1 - wr) / games)
        if lift - half >= PAIR_POINTS or lift + half <= -PAIR_POINTS:
            out.append([a, b, games, wr, round(expected, 4), round(lift, 4)])
    return sorted(out, key=lambda r: -r[2])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    ap.add_argument("--every", type=int, default=0, help="skip when this patch's file was fetched fewer than EVERY days ago")
    ap.add_argument("--raw", default=None, help="also save every pair fetched (research; ~25 MB) to this path")
    ap.add_argument("--from-raw", default=None, help="rebuild the file from a --raw save instead of fetching")
    args = ap.parse_args()
    version = args.version or live_version()
    if fresh(version, args.every):
        print(f"{os.path.basename(__file__)} {version}: fetched under {args.every} days ago, skipped")
        return
    with open(os.path.join(HERE, "augment_perf", f"{version}.json"), encoding="utf-8") as f:
        perf = json.load(f)["champions"]
    asks = [(cid, a) for cid, c in perf.items() for a, games, *_ in c["augments"] if games / c["games"] >= ASK_SHARE]
    if args.from_raw:
        with open(args.from_raw, encoding="utf-8") as f:
            raw = json.load(f)
        date, every = raw["date"], raw["champions"]
    else:
        with ThreadPoolExecutor(6) as ex:
            got = list(ex.map(lambda x: partners(version, x[0], x[1]), asks))
        pairs, date = {}, ""
        for (cid, a), (d, rows) in zip(asks, got):
            date = max(date, d)
            bucket = pairs.setdefault(cid, {})
            for b, games, wr, exp, lift in rows:
                key = (min(a, b), max(a, b))
                if key not in bucket:  # the same pair from either side: keep the first
                    bucket[key] = [key[0], key[1], games, wr, exp, lift]
        every = {cid: sorted(v.values(), key=lambda r: -r[2]) for cid, v in sorted(pairs.items(), key=lambda x: int(x[0])) if v}
        if args.raw:
            with open(args.raw, "w", encoding="utf-8") as f:
                json.dump({"version": version, "date": date, "fields": FIELDS, "champions": every}, f, separators=(",", ":"))
    kept = {cid: keep_pairs(perf[cid], rows) for cid, rows in every.items() if cid in perf}
    out = {"version": version, "fetched": datetime.date.today().isoformat(), "date": date, "fields": FIELDS,
           "champions": {cid: rows for cid, rows in kept.items() if rows}}
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{version}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = sum(len(v) for v in out["champions"].values())
    print(f"augment_pairs {version} ({date}): {len(asks)} asks, {sum(map(len, every.values()))} pairs fetched, {n} kept -> {os.path.relpath(path)}")


if __name__ == "__main__":
    main()
