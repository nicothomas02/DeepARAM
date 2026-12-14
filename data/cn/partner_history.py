"""Each patch's teammate-pair synergy, saved so the Duos list can check a pair's boost holds across patches
(Nico 2026-11-24: "Build duo checks").

Writes data/cn/history/partners/<patch>.json: {"patch", "date", "pairs": {"<low id>-<high id>": synergy}, "games":
{"<low id>-<high id>": games}}, where synergy is the pair's win rate minus the win rate its two champions' own rates
predict (web/src/lib/synergy.ts: their log-odds add up), in win-rate fractions, and games are the pair's estimated games
together that patch (the listing champion's pick rate x its share of games with the teammate x the patch's matches,
data/stats/games.json; as web/src/lib/duos.ts counts them). The games let the Duos list pool a pair's earlier patches
weighted by their samples, live patch first (lib/duos.ts, the "{live}+" method of data/aramhex/common.py pool). Both rates are 101's from the same day (best_partners in
data/cn/champions.json; the champion's own rate from data/cn/history/daily, because merge.py lays AramHex's
champion rates over champions.json and the two sources differ by ~0.7 points per champion).

Run after fetch_cn.py and history.py: it rewrites the live patch's file from today's snapshot; an ended patch's file
keeps its last snapshot. --backfill rebuilds ended patches from git history (the last champions.json committed on or
before each patch's last day).
"""
import argparse
import csv
import datetime as dt
import json
import math
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "history", "partners")
DAILY = os.path.join(HERE, "history", "daily")
GAMES = os.path.join(REPO, "data", "stats", "games.json")


def logit(p):
    p = min(0.99, max(0.01, p))
    return math.log(p / (1 - p))


def expected(a, b):
    return 1 / (1 + math.exp(-(logit(a) + logit(b))))


def daily_rates(date):
    """101's own champion win rates on a day (YYYY-MM-DD)."""
    path = os.path.join(DAILY, f"{date[:7]}.csv")
    if not os.path.exists(path):
        return {}
    with open(path, newline="") as f:
        return {int(r["champion_id"]): float(r["win_rate"]) for r in csv.DictReader(f) if r["date"] == date}


def matches(patch):
    """The patch's matches (data/stats/games.json), or None."""
    if not os.path.exists(GAMES):
        return None
    with open(GAMES) as f:
        return ((json.load(f).get("patches") or {}).get(patch) or {}).get("matches")


def pairs(champs, solo, n=None):
    """({key: synergy}, {key: games}); games only when the patch's matches `n` are known."""
    out, games = {}, {}
    for c in champs:
        a = c["champion_id"]
        for p in c.get("best_partners") or []:
            b = p["champion_id"]
            if a not in solo or b not in solo or p.get("win_rate") is None:
                continue
            key = "-".join(map(str, sorted((a, b))))
            if key in out:
                continue
            out[key] = round(p["win_rate"] - expected(solo[a], solo[b]), 4)
            if n and c.get("pick_rate") and p.get("pick_rate"):
                games[key] = int(round(c["pick_rate"] * p["pick_rate"] * n))
    return out, games


def snapshot(d, patch=None):
    raw = d["meta"].get("champion_stat_date") or ""
    date = f"{raw[:4]}-{raw[4:6]}-{raw[6:]}" if len(raw) == 8 else None
    solo = daily_rates(date) if date else {}
    return (date, *pairs(d["champions"], solo, matches(patch) if patch else None))


def write(patch, date, got, games=None):
    os.makedirs(OUT, exist_ok=True)
    body = {"patch": patch, "date": date, "pairs": got}
    if games:
        body["games"] = games
    with open(os.path.join(OUT, f"{patch}.json"), "w") as f:
        json.dump(body, f, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(f"{patch}: {len(got)} pairs, {len(games or {})} with games ({date})")


def patches():
    with open(os.path.join(HERE, "history", "patches.csv"), newline="") as f:
        return list(csv.DictReader(f))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backfill", action="store_true", help="rebuild ended patches from git history")
    a = ap.parse_args()
    ps = patches()
    if a.backfill:
        for p in ps[:-1]:
            # The newest committed snapshot whose stat day falls inside the patch's window: a day's numbers are often
            # committed the next morning, after the next patch opened (16.23's last day, Dec 9, landed on Dec 10).
            last = dt.date.fromisoformat(p["last_day"]) + dt.timedelta(days=3)
            shas = subprocess.run(["git", "log", "--format=%H", f"--until={last} 23:59:59", "--", "data/cn/champions.json"],
                                  cwd=REPO, capture_output=True, text=True).stdout.split()
            for sha in shas[:12]:
                d = json.loads(subprocess.run(["git", "show", f"{sha}:data/cn/champions.json"], cwd=REPO, capture_output=True, text=True).stdout)
                date, got, games = snapshot(d, p["patch"])
                # Only a snapshot from inside the patch's own window speaks for it.
                if got and date and p["window_start"] <= date <= p["last_day"]:
                    write(p["patch"], date, got, games)
                    break
    with open(os.path.join(HERE, "champions.json")) as f:
        date, got, games = snapshot(json.load(f), ps[-1]["patch"])
    if got:
        write(ps[-1]["patch"], date, got, games)


if __name__ == "__main__":
    main()
