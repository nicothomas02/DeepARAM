#!/usr/bin/env python3
"""Lay AramHex's real game counts over the 101 feed's files in data/cn, data/stats and data/fill.

Nico, 2026-11-21: base the site's data on AramHex; 101 only fills what AramHex doesn't have. Run after the 101
steps (fetch_cn.py, builds.py, history.py, data/stats/games.py, data/fill/build_estimates.py) and after fetch.py.
It is idempotent: running it twice changes nothing.

What it replaces, for every patch AramHex has (the live one only when AramHex already has it; before that, a new patch's
first days carry AramHex's latest patch over: carry_patch, Nico 2026-12-10):
  data/cn/history/by_patch.csv + .json   champion win rate and pick rate (101 keeps its rank, damage share, KP, time dead)
  data/stats/games.json                   real matches per patch (estimated: false)
And on the live patch:
  data/cn/champions.json                  champion win rate and pick rate
  data/cn/augments.json                   each augment's win rate and pick rate over all champions
  data/cn/builds/<id>.json                augments (real games + wins), boots, single items, 3-item cores (when the
                                          cores are this patch's own); 101 keeps skill orders, starting items,
                                          six-item builds and teammates. Tables AramHex carried over from an earlier
                                          patch come from that patch with its own counts (core_patch, items_patch)
  data/fill/spells_games.json             real summoner spell pairs (estimated: false)
Each replaced file gets "aramhex" in its source notes. Standard library only.

Usage: python3 data/aramhex/merge.py [--check]   (--check: report what would change, write nothing)
"""

import argparse
import datetime as dt
import csv
import io
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as ah  # noqa: E402

ROOT = ah.ROOT
CN = os.path.join(ROOT, "data", "cn")
HIST = os.path.join(CN, "history")
BUILDS = os.path.join(CN, "builds")
GAMES = os.path.join(ROOT, "data", "stats", "games.json")
SPELLS = os.path.join(ROOT, "data", "fill", "spells_games.json")

# Rows below these game counts stay out of the lists (noise; the site shrinks small samples anyway).
MIN_AUG_GAMES = 100
MIN_ITEM_GAMES = 100
MIN_SPELL_GAMES = 100
ITEM_LIST = os.path.join(ROOT, "web", "public", "assets", "cd", "latest", "plugins", "rcp-be-lol-game-data", "global",
                         "default", "v1", "items.json")
# A start is marked as an augment's when the champion's first-screen picks of augments explain at least this share of
# its games (a majority; flagged to Nico 2026-11-24 as a chosen threshold).
AUGMENT_START_SHARE = 0.5
# Archive players a start needs before the share of its buyers its augments explain counts, and how many of a start's
# buyers must have taken an augment first before it counts as a cause at all: Enchanting Butterflies marked Soraka's
# Faerie Charm + Forbidden Idol on one player (chosen lines).
START_BUYERS = 10
START_HITS = 5
# The Pentakill headliner's own screen (HEAVY Q, POWER W, THRASH E, DOOM R; wiki ARAM: Mayhem): never offered on a
# regular augment screen, so kept out of the augment lists. The Pentakill tab reads them from the patch files.
PENTAKILL_PICKS = {"3170", "3171", "3172", "3173"}
RARITY = {"silver": "silver", "gold": "gold", "prismatic": "prismatic"}

changed = []


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, obj, check, compact=False, ascii=False):
    text = json.dumps(obj, ensure_ascii=ascii, separators=(",", ":") if compact else None, indent=None if compact else 1)
    if not text.endswith("\n"):
        text += "\n"
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else None
    if old is not None and old.rstrip("\n") == text.rstrip("\n"):
        return
    changed.append(os.path.relpath(path, ROOT))
    if not check:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)


def rate(g, w):
    return round(w / g, 4) if g else 0.0


# ---------------------------------------------------------------- champion history (every patch AramHex has)

def merge_history(check, skip=()):
    path = os.path.join(HIST, "by_patch.csv")
    with open(path, encoding="utf-8", newline="") as f:
        text = f.read()
    rows = list(csv.DictReader(io.StringIO(text)))
    cols = list(rows[0]) if rows else []
    done = set()
    for patch in {r["patch"] for r in rows}:
        real = ah.champion_rates(patch) if patch not in skip else None
        if not real:
            continue
        done.add(patch)
        mine = [r for r in rows if r["patch"] == patch]
        for r in mine:
            got = real.get(r["champion_id"])
            if got:
                r["win_rate"], r["pick_rate"] = str(round(got[0], 4)), str(round(got[1], 4))
        # "rank" stays 101's own ranking (not a win-rate order); the site ranks with its own tier formula.
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=cols, lineterminator="\r\n" if "\r\n" in text else "\n")
    w.writeheader()
    w.writerows(rows)
    if out.getvalue() != text:
        changed.append(os.path.relpath(path, ROOT))
        if not check:
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(out.getvalue())

    jpath = os.path.join(HIST, "by_patch.json")
    site = read_json(jpath)
    for patch, champs in site["champions"].items():
        if patch in skip:
            continue
        real = ah.champion_rates(patch)
        days = next((p["days"] for p in site["patches"] if p["patch"] == patch), None)
        for c in champs:
            got = real.get(str(c["id"]))
            if got:
                c["win_rate"], c["pick_rate"] = round(got[0], 4), round(got[1], 4)
                if days:
                    c["weight"] = round(c["pick_rate"] * days, 5)
    site["sources"] = {"win_rate, pick_rate": f"{ah.SOURCE} for patches {', '.join(sorted(done, key=vkey))}; 101 otherwise",
                       "avg_*": "101.qq.com"}
    write_json(jpath, site, check, compact=True)
    return done


def stale_days(live):
    """Days between the end of AramHex's live-patch snapshot and 101's latest day (0 when unknown).

    AramHex sometimes publishes only a patch's first day (16.23: Nov 19-20) while 101 keeps adding days. On 16.23 the
    two agree on the same day (per-champion sd 0.25 pts, mostly noise) and drift apart as 101 adds days (0.71 pts by
    Nov 23), and later days predict the rest of a patch better (research/pooling/launch-backtest-2026-11-25.md). So
    when the snapshot is STALE_DAYS or more behind, champion win and pick rates stay on 101's current numbers; augments,
    items, builds and spells stay on AramHex (101 has no full tables for them)."""
    try:
        snap = ah.load(live, "meta").get("snapshot_at", "")[:10]
        cn = read_json(os.path.join(CN, "champions.json"))["meta"].get("champion_stat_date", "")
        a = dt.date.fromisoformat(snap)
        b = dt.date(int(cn[:4]), int(cn[4:6]), int(cn[6:8]))
    except Exception:
        return 0
    # The snapshot ends at 08:00 Beijing time, so its last full day is the day before.
    return max(0, (b - (a - dt.timedelta(1))).days)


STALE_DAYS = 2


def carry_patch(live):
    """AramHex's latest patch before the live one, with its champion tables (None when it has none)."""
    if not live:
        return None
    earlier = [p for p in ah.patches() if vkey(p) < vkey(live) and ah.has(p, "heroes")]
    return max(earlier, key=vkey) if earlier else None


def vkey(p):
    return [int(x) for x in p.split(".")]


# ---------------------------------------------------------------- matches per patch

def merge_games(check, patches):
    if not os.path.exists(GAMES):
        return
    g = read_json(GAMES)
    for p in patches:
        n = ah.matches(p)
        if n and p in g["patches"]:
            e = g["patches"][p]
            e.update({"matches": int(n), "per_day": round(n / max(e.get("days") or 1, 1)), "estimated": False, "source": "aramhex"})
    g["about"] = ("Matches behind each patch's stats: real counts from AramHex where it has the patch (source: aramhex), "
                  "else estimated from 101's day-to-day win-rate noise (data/stats/games.py). A champion's games = "
                  "pick_rate x matches; an item's or a teammate pair's = its share x the champion's games.")
    write_json(GAMES, g, check)


# ---------------------------------------------------------------- live patch: champions, augments, builds, spells

def merge_live_champions(check, live):
    real = ah.champion_rates(live)
    path = os.path.join(CN, "champions.json")
    d = read_json(path)
    for c in d["champions"]:
        got = real.get(str(c["champion_id"]))
        if got:
            c["win_rate"], c["pick_rate"] = round(got[0], 4), round(got[1], 4)
    d["meta"]["aramhex"] = {"patch": live, "fields": ["win_rate", "pick_rate"], "source": ah.SOURCE}
    write_json(path, d, check)
    # The same numbers in champions.csv (101 keeps its rank and the other columns).
    cpath = os.path.join(CN, "champions.csv")
    if os.path.exists(cpath):
        with open(cpath, encoding="utf-8-sig", newline="") as f:
            text = f.read()
        bom = open(cpath, "rb").read(3) == b"\xef\xbb\xbf"
        rows = list(csv.DictReader(io.StringIO(text)))
        by = {str(c["champion_id"]): c for c in d["champions"]}
        for r in rows:
            c = by.get(r["champion_id"])
            if c:
                r["win_rate"], r["pick_rate"] = str(c["win_rate"]), str(c["pick_rate"])
        out = io.StringIO()
        w = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\r\n" if "\r\n" in text else "\n")
        w.writeheader()
        w.writerows(rows)
        if out.getvalue() != text:
            changed.append(os.path.relpath(cpath, ROOT))
            if not check:
                with open(cpath, "w", encoding="utf-8-sig" if bom else "utf-8", newline="") as f:
                    f.write(out.getvalue())


def augment_totals(patch):
    """{augment id (str): [games, wins]} over every champion for one AramHex patch."""
    tot = {}
    for v in (ah.load(patch, "augments") or {}).values():
        for a, (g, w) in v.items():
            t = tot.setdefault(a, [0, 0])
            t[0] += g
            t[1] += w
    return tot


def pooled_augment_totals(live, tot):
    """Each augment's win rate over every champion with earlier patches pooled in where nothing changed: the "{live}+"
    method the champion pages' augments use (common.pool with drift, augments the Mayhem notes changed drifting
    faster), so the Augments list and augment pages don't drop to a new patch's first days alone (Nico 2026-12-11:
    "Want most things to use patch+ system"). Patches whose augment table AramHex carried over are skipped."""
    hist = [tot]
    for p in ah.earlier(live, n=len(ah.patches())):
        if "augments" in ah.carried(p) or not ah.has(p, "augments"):
            continue
        hist.append(augment_totals(p))
        if len(hist) > ah.POOL_DEPTH:
            break
    return ah.pool(hist, drift=ah.POOL_DRIFT, changed=ah.changed_by_age(live))


def merge_live_augments(check, live):
    n = ah.matches(live)
    tot = augment_totals(live)
    pooled = pooled_augment_totals(live, tot)
    path = os.path.join(CN, "augments.json")
    d = read_json(path)
    for r in d["augments"]:
        t = tot.get(str(r["augment_id"]))
        if t and t[0] >= MIN_AUG_GAMES:
            r["win_rate"] = rate(t[0], t[1])
            # Games with the augment per match (all ten players), the scale the 101 table used.
            r["pick_rate"] = round(t[0] / n, 4)
            r["games"] = t[0]
        r.pop("pooled", None)
        pw, pg, pn = pooled.get(str(r["augment_id"]), (None, 0, 1))
        if t and t[0] >= MIN_AUG_GAMES and pn > 1:
            r["pooled"] = {"win_rate": pw, "games": pg, "patches": pn}
    for key in ("win_rate", "pick_rate"):
        order = sorted(d["augments"], key=lambda r: -r[key])
        for i, r in enumerate(order, 1):
            r["win_rank" if key == "win_rate" else "pick_rank"] = i
    d["meta"]["aramhex"] = {"patch": live, "fields": ["win_rate", "pick_rate", "games"], "source": ah.SOURCE}
    write_json(path, d, check)


# Drift (sample-size) weights for single items and cores (Nico 2026-12-11: "Can the single patch things move to
# multipatch?"): the live patch's weight grows with its games, an earlier patch counts as at most a prior worth
# 1/drift^2. Backtest (research/pooling/items-drift-bt-2026-12-11.py, saved 16.20-16.23 snapshots, next patch's lead
# per 3-row offer, live patch thinned to 100/25/10/3%): single items with drift 0.01 +0.002/+0.012/+0.007/+0.039 pts vs
# the live patch alone (the fixed decay weights tested 2026-11-24 lost 0.011 at 10%); cores with drift 0.02
# +0.000/+0.000/+0.000/+0.037 (0.01 lost 0.003 at 10%, decay 0.060).
ITEM_DRIFT = 0.01
CORE_DRIFT = 0.02


def core_key(ids):
    return ",".join(map(str, ids))


def row(ids, g, w, denom, pooled=None):
    r = {"items": ids, "pick_rate": round(g / denom, 4), "win_rate": rate(g, w), "games": g}
    p = (pooled or {}).get(str(ids[0]) if len(ids) == 1 else core_key(ids))
    if p and p[2] > 1:
        r["pooled"] = {"win_rate": p[0], "games": p[1], "patches": p[2]}
    return r


def pooled_table(live, name, cid, key=None, drift=None):
    """common.pool for one champion's rows in one table, with the earlier patches that have the table. A patch whose
    table AramHex carried over from an earlier one is that patch's games again, not more games: it is skipped, and the
    pool starts from the table's own patch (pooling 16.24's copy of 16.23's boots with 16.23 counted 16.23 twice)."""
    src = ah.own_patch(live, name)
    hist = []
    for p in ([src] + ah.earlier(src, n=len(ah.patches()))) if src else []:
        if name in ah.carried(p):
            continue
        t = (ah.load(p, name) or {}).get(cid)
        if t is None:
            break
        hist.append(t["items"] if key == "items" else {core_key(ids): [g, w] for ids, g, w in t} if key == "cores" else t)
        if len(hist) > ah.POOL_DEPTH:
            break
    if not hist:
        return {}
    # Rows the patch touched fade faster (common.changed_for: changed items, the champion's interaction pairs); a core
    # is touched when any of its items is. Spells have no touches.
    changed = None
    if key in ("items", "cores"):
        changed = [touched_keys(hist[0], ch, key == "cores") for ch in ah.changed_for(src, cid, "items")]
    return ah.pool(hist, drift=drift, changed=changed)


def touched_keys(rows, changed, multi, sep=","):
    """The row keys a changed set touches: the key itself, or for multi-item keys ("3032,123430,6333") any item in it."""
    if not changed:
        return set()
    if not multi:
        return {k for k in rows if k in changed}
    return {k for k in rows if any(i in changed for i in k.replace("+", sep).split(sep))}


class StartHistory(list):
    """start_history's tables, plus each table's patch and its rows' item lists and pick rates (`rows`: per table,
    {cid: {key: (ids, pick rate)}}), for the starts that left 101's top list (pool_starts)."""
    def __init__(self):
        super().__init__()
        self.patches, self.rows = [], []


def start_history(live):
    """Each earlier patch's starting items per champion from the saved 101 snapshots (data/cn/history/builds), as
    {cid: {key: [games, wins]}} with games = the champion's AramHex games that patch x the start's pick rate."""
    out = StartHistory()
    for p in ah.earlier(live):
        path = os.path.join(HIST, "builds", p + ".json")
        heroes = ah.load(p, "heroes") or {}
        if not os.path.exists(path) or not heroes:
            break
        t, meta = {}, {}
        for cid, c in read_json(path).get("champions", {}).items():
            g_all = (heroes.get(cid) or [0])[0]
            rows = {}
            for ids, pick, wr in (c.get("items") or {}).get("starting") or []:
                g = int(round(g_all * pick))
                if g > 0 and wr is not None:
                    rows[start_key(ids)] = [g, int(round(g * wr))]
                    meta.setdefault(cid, {})[start_key(ids)] = (ids, pick)
            t[cid] = rows
        out.append(t)
        out.patches.append(p)
        out.rows.append(meta)
    return out


def start_key(ids):
    return "+".join(map(str, sorted(ids)))


def augment_starts():
    path = os.path.join(ROOT, "data", "estimates", "augment_starts.json")
    return read_json(path) if os.path.exists(path) else {}


# Start rows are matched without potions and wards, which the feeds and the archive list unevenly.
SKIP_STARTS = None


def start_set(ids):
    global SKIP_STARTS
    if SKIP_STARTS is None:
        SKIP_STARTS = {r["id"] for r in read_json(ITEM_LIST) if {"Consumable", "Trinket"} & set(r.get("categories") or [])} \
            if os.path.exists(ITEM_LIST) else set()
    return tuple(sorted(i for i in ids if i not in SKIP_STARTS))


def wilson_low(k, n, z=1.96):
    if not n:
        return 0.0
    p = k / n
    return (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)


def augment_start_drops():
    path = os.path.join(ROOT, "data", "estimates", "start_switch_check.json")
    if not os.path.exists(path):
        return set()
    with open(path, encoding="utf-8") as f:
        return {int(a) for a, v in json.load(f).get("augments", {}).items() if v.get("verdict") == "drop"}


def mark_augment_starts(rows, augs, est):
    """Estimates how many of each starting row's games come from the champion's first-screen picks of an augment that
    makes players buy that start (data/estimates/augment_starts.py: Upgrade Stormsurge -> Hextech Alternator, Ethereal
    Weapon -> Sheen, Wooglet's Witchcap -> Needlessly Large Rod...). For each augment the champion takes, its
    first-screen pickers (games x first_share) times how much more often first-pickers start that exact set than the
    same champions' other players start with all of its items (the archive's and the feeds' start sets differ in small
    parts, Upgrade Stormsurge's Amplifying Tome + Hextech Alternator against Ahri's Hextech Alternator), counted only where the archive shows a real rise (95% lower bound above the rest's rate). A row
    whose games are mostly explained that way is marked (augment: the main one, augment_share: the share); the site
    keeps marked rows off the card's default start (Nico 2026-11-24: the default start mustn't come from an augment
    rush, including ones like Ethereal Weapon or BEES!).

    That estimate misses a start few archive players share: Cloth Armor + Chain Vest is Armored Impact's (10 of its 15
    buyers took it first, and over 35 champions its win-rate lead follows the augment's at r = 0.98,
    research/starts-2026-12-24), yet Thresh's row came out at a third. So a row is also marked when its augments explain
    at least half of all the start's buyers in the archive (START_BUYERS or more), as long as the champion's first-screen
    picks of them could fill half the row."""
    for r in rows:
        r.pop("augment", None)
        r.pop("augment_share", None)
    if not est:
        return {}
    groups = {}
    for r in rows:
        k = start_set(r["items"])
        if k and r.get("games"):
            groups.setdefault(k, []).append(r)
    # A start listed with an earlier patch's numbers is an augment's just the same (Rammus's Chain Vest). Where the live
    # patch lists the same items too, the live row's games decide for both.
    current = {k for k, rs in groups.items() if any(not r.get("earlier") for r in rs)}
    # rises[aid][k]: (share of first-pickers starting with all of k's items above the same champions' other players,
    # first-pickers with it); only rises whose 95% lower bound clears the others' rate.
    rises = {}
    for aid, a in (est.get("augments") or {}).items():
        if int(aid) not in augs:
            continue
        n = a["first_pickers"]
        for k in groups:
            hit = sum(h for s, h, _ in a["starts"] if set(k) <= set(s))
            rest = sum(x for s, _, x in a["starts"] if set(k) <= set(s)) / n
            if wilson_low(hit, n) > rest:
                rises.setdefault(int(aid), {})[k] = (hit / n - rest, hit)
    for k, rs in groups.items():
        g = sum(r["games"] for r in rs if k not in current or not r.get("earlier"))
        extra = {aid: augs[aid]["games"] * est["augments"][str(aid)]["first_share"] * ks[k][0] for aid, ks in rises.items() if k in ks and ks[k][1] >= START_HITS}
        share = sum(extra.values()) / g
        n = sum(c for s, c in est.get("buyers") or [] if set(k) <= set(s))
        firsts = sum(augs[aid]["games"] * est["augments"][str(aid)]["first_share"] for aid in extra)
        if n >= START_BUYERS and firsts / g >= AUGMENT_START_SHARE:
            share = max(share, sum(rises[aid][k][0] * est["augments"][str(aid)]["first_pickers"] for aid in extra) / n)
        if extra and share >= AUGMENT_START_SHARE:
            for r in rs:
                r["augment"] = max(extra, key=extra.get)
                r["augment_share"] = round(min(1.0, share), 2)
    # The start each augment leads to when taken first (the apps switch to it): the champion's start with the biggest
    # rise, when players who take that augment first start it more often than any other start (its first-pickers'
    # most common start, counted in the archive) and the rise at least matches how often the champion's players start
    # it overall (the augment at least doubles it: Upgrade Stormsurge and Alternator on Ahri, not Eureka and Lost
    # Chapter, which her players start anyway; a chosen line, flagged to Nico 2026-11-24).
    # Switches re-tested as the archive grows (data/estimates/start_switch_check.py, Nico approved 2026-11-25): an
    # augment whose followers win clearly less than those who kept the usual start is dropped (wins only since
    # 2026-11-27: minute-8 damage and gold showed no link to which starts win, research/calibration).
    out = {}
    dropped = augment_start_drops()
    for aid, ks in rises.items():
        ks = {k: v for k, v in ks.items() if k in current}
        if aid in dropped or not ks:
            continue
        k = max(ks, key=lambda x: ks[x][0])
        starts = est["augments"][str(aid)]["starts"]
        other = max([h for s, h, _ in starts if not set(k) <= set(s)], default=0)
        if ks[k][1] >= other and ks[k][0] >= sum(r["pick_rate"] for r in groups[k] if not r.get("earlier")):
            out[str(aid)] = max((r for r in groups[k] if not r.get("earlier")), key=lambda r: r["games"])["items"]
    return out


def pool_starts(rows, g_all, cid, hist, patch=None):
    """Starting items with real games (g_all x pick rate) and, where earlier patches agree, pooled like the other
    lists (common.pool), so a rarely bought start with a steady lead keeps it under the bound rule (Nico 2026-11-24:
    unify the rule while keeping rare starters; analysis/scoring/starters_pool.py)."""
    rows[:] = [r for r in rows if not r.get("earlier")]
    live_rows = {}
    for r in rows:
        g = int(round(g_all * r["pick_rate"]))
        if g > 0 and r.get("win_rate") is not None:
            r["games"] = g
            live_rows[start_key(r["items"])] = [g, int(round(g * r["win_rate"]))]
        r.pop("pooled", None)
    if not live_rows:
        return
    # Starts touching a changed item or the champion's interaction pairs fade faster (common.changed_for).
    changed = [touched_keys(live_rows, ch, True) for ch in ah.changed_for(patch, cid, "items")] if patch else None
    pooled = ah.pool([live_rows] + [h.get(cid) or {} for h in hist], changed=changed)
    for r in rows:
        p = pooled.get(start_key(r["items"]))
        if p and p[2] > 1:
            r["pooled"] = {"win_rate": p[0], "games": p[1], "patches": p[2]}
    # Starts that left 101's top list (it lists about five per champion and patch; Nico 2026-12-11, Zeri: "bf sword is
    # only basic item with data for her. Can we add more?"): the newest earlier patch's row, its lead over that
    # patch's listed starts moved onto this patch's, marked `earlier` (the page lists them, never as the default).
    mean = lambda t: sum(w for _, w in t.values()) / max(1, sum(g for g, _ in t.values()))
    now = mean(live_rows)
    for age, t in enumerate(hist):
        old = t.get(cid) or {}
        meta = (getattr(hist, "rows", None) or [{}] * len(hist))[age].get(cid, {})
        for k, (g, w) in old.items():
            if k in live_rows or k not in meta or any(start_key(r["items"]) == k for r in rows):
                continue
            ids, pick = meta[k]
            rows.append({"items": ids, "pick_rate": pick, "win_rate": round(now + w / g - mean(old), 4), "games": g,
                         "earlier": hist.patches[age]})


def merge_builds(check, live, carry=False):
    heroes = ah.load(live, "heroes") or {}
    A = ah.load(live, "augments") or {}
    info = ah.load(live, "augment_info") or {}
    # Items and boots held at game end: the newest patch with its own (16.24 seq 26 carries 16.23's), with that patch's
    # own counts and pick rates, marked items_patch like core_patch. Read as the live patch's, they listed whole-patch
    # 16.23 games against one day of 16.24 champion games (Yasuo's Yun Tal 3.6M vs 557k).
    items_patch = ah.own_patch(live, "items")
    items = (ah.load(items_patch, "items") or {}) if items_patch else {}
    boots_patch = ah.own_patch(live, "boots")
    boots = (ah.load(boots_patch, "boots") or {}) if boots_patch else {}
    cores = ah.load(live, "cores") or {}
    own_cores = "cores" not in ah.carried(live)
    # A patch whose cores AramHex carried over from an earlier one (16.23 reuses 16.22's) takes that patch's own
    # cores with that patch's own counts: real first-three-legendary orders, newer than the 101 cores the card fell back
    # to (16.20-16.21 orders, or cores rebuilt from six-item builds). Cross-check 2026-11-28
    # (research/path-crosscheck/core_source.py): graded on ARAMKit 16.23's most played cores, the card's core trailed
    # an AramHex 16.22 pick by 1.35 pts [0.85, 1.9] where they differ (48 champions) and was outside 16.23's top five
    # cores for 51 champions (45 with AramHex's).
    core_patch = live
    if not own_cores:
        core_patch = next((p for p in ah.earlier(live, n=len(ah.patches()))
                           if ah.load(p, "cores") and "cores" not in ah.carried(p)), None)
        cores = (ah.load(core_patch, "cores") or {}) if core_patch else {}
        own_cores = bool(cores)
    core_items = (ah.load(core_patch, "items") or {}) if core_patch else {}
    # Augments pooled with earlier patches where nothing changed (common.pool); the site ranks on these by default.
    aug_hist = [ah.load(p, "augments") or {} for p in ah.earlier(live)]
    starts_hist = start_history(live)
    a_starts = augment_starts()
    boot_ids = {int(i) for v in boots.values() for i in v["items"]}
    n = 0
    for name in sorted(os.listdir(BUILDS)):
        if not name[:-5].isdigit():
            continue
        cid = name[:-5]
        if cid not in heroes:
            continue
        path = os.path.join(BUILDS, name)
        b = read_json(path)
        src = dict(b.get("sources") or {})
        g_all = heroes[cid][0]
        # Augments: every augment this champion took, with real games and wins. 101's letter grade stays where it
        # gave one (the site ranks by DeepScore once rows carry games).
        grades = {r["id"]: r.get("grade") for r in (b.get("augments") or {}).get("all", [])}
        rows = []
        # Augments the patch changed fade faster, and so do this champion's touched pairs (Yuumi + Fey Magic's fix).
        pooled = ah.pool([A.get(cid) or {}] + [h.get(cid) or {} for h in aug_hist], drift=ah.POOL_DRIFT,
                         changed=ah.changed_for(live, cid, "augments"))
        for a, (g, w) in (A.get(cid) or {}).items():
            if g < MIN_AUG_GAMES or a in PENTAKILL_PICKS:
                continue
            r = {"id": int(a), "pick_rate": round(g / g_all, 4), "win_rate": rate(g, w), "games": g}
            r["grade"] = grades.get(int(a)) or ""
            pw, pg, pn = pooled.get(a, (None, 0, 1))
            if pn > 1:
                r["pooled"] = {"win_rate": pw, "games": pg, "patches": pn}
            rows.append((info.get(a), r))
        if rows and carry:
            # Carry-over days: augments new on the live patch (AramHex has never seen them, 16.24: King Me, Surge Field)
            # keep 101's game-less rows after the carried ones, in 101's rarity. The site gives them a Projected
            # DeepScore (card-score.ts projectedLead) and ranks the real rows on games alone (#1197).
            old = b.get("augments") or {}
            tier = {r["id"]: k for k in RARITY for r in old.get(k, [])}
            known = {int(a) for a in info} | {int(a) for v in A.values() for a in v}
            have = {r["id"] for _, r in rows}
            new = [r for r in old.get("all", []) if "games" not in r and r["id"] not in have and r["id"] not in known]
            rows += [(tier.get(r["id"]), r) for r in new]
        if rows:
            rows.sort(key=lambda x: -x[1].get("games", -1))
            augs = {"all": [r for _, r in rows]}
            for k in RARITY:
                augs[k] = [r for t, r in rows if t == k]
            b["augments"] = augs
            src["augments"] = "aramhex"
        it = b.setdefault("items", {})
        if it.get("starting"):
            pool_starts(it["starting"], g_all, cid, starts_hist, live)
            by_aug = mark_augment_starts(it["starting"], {r["id"]: r for r in (b.get("augments") or {}).get("all", []) if "games" in r}, a_starts)
            it.pop("augment_starts", None)
            if by_aug:
                b["augment_starts"] = by_aug
            else:
                b.pop("augment_starts", None)
        bt = boots.get(cid)
        if bt and bt["items"]:
            den = bt["all"][0]
            # Boots pooled with earlier patches where nothing changed, like augments (Nico 2026-11-24: "Can we do this
            # with historical patches?"). Backtest on the saved per-patch 101 snapshots 16.20-16.23
            # (analysis/scoring/items_pool.py): same picks on a full patch (+0.004 pts per 3-row offer), better on a
            # patch's first days (10% of games: +0.10 pts per offer, rank correlation +0.08). Single items are NOT
            # pooled: there pooling picked worse (-0.008 full, -0.036 at 10%).
            bp = pooled_table(live, "boots", cid, key="items", drift=ah.POOL_DRIFT)
            it["boots"] = sorted((row([int(i)], g, w, den, bp) for i, (g, w) in bt["items"].items() if g >= MIN_ITEM_GAMES),
                                 key=lambda r: -r["games"])
            src["items.boots"] = "aramhex"
        ti = items.get(cid)
        if ti and ti["items"]:
            den = ti["all"][0]
            ip = pooled_table(live, "items", cid, key="items", drift=ITEM_DRIFT)
            it["other"] = sorted((row([int(i)], g, w, den, ip) for i, (g, w) in ti["items"].items()
                                  if g >= MIN_ITEM_GAMES and int(i) not in boot_ids), key=lambda r: -r["games"])
            src["items.other"] = "aramhex"
        tc = cores.get(cid)
        ci = core_items.get(cid)
        if own_cores and tc and ti and ci:
            den = ci["all"][0]
            # The feed's own core list stays for what needs every core players build, not three: the build styles
            # and their shares (data/estimates/build_archetypes.py) and the patch snapshots (data/cn/builds_history.py).
            # Also when AramHex's cores are the live patch's own: dropping it there (2026-12-02) left 45 champions'
            # build styles at 29 (AP and crit Ezreal became one style).
            if "core_feed" not in it and src.get("items.core") != "aramhex":
                it["core_feed"] = it.get("core") or []
            if core_patch != live:
                b["core_patch"] = core_patch
            else:
                b.pop("core_patch", None)
            cp = pooled_table(core_patch, "cores", cid, key="cores", drift=CORE_DRIFT)
            it["core"] = [dict(row(ids, g, w, den, cp), ordered=True) for ids, g, w in sorted(tc, key=lambda c: -c[1])]
            src["items.core"] = "aramhex"
        else:
            b.pop("core_patch", None)
        for k in ("items.core", "items.other"):
            if src.get(k) == "aramhex" and k in (b.get("derived") or []):
                b["derived"] = [x for x in b["derived"] if x != k]
        if ti and ti["items"] and items_patch != live:
            b["items_patch"] = items_patch
        else:
            b.pop("items_patch", None)
        b["sources"] = src
        b["aramhex_patch"] = live
        write_json(path, b, check, compact=True)
        n += 1
    return n


def merge_first_days(check, live):
    """A new patch's first days: 101 has opened the live patch but AramHex hasn't published it yet (it updates every
    2-4 days). The live builds stay on 101, but two things don't need the live patch's real counts and would
    otherwise vanish until AramHex catches up (patch-day rehearsal, 2026-11-28): starting items pooled with earlier
    patches (pool_starts), and the start each augment leads to when taken first (mark_augment_starts; the apps switch
    the start to it). A champion's games are estimated as the patch's matches (data/stats/games.json) x its 101 pick
    rate (on 16.23 that matched AramHex's real counts within about 3% at the median, 10-20% at the ends), an
    augment's as that x its pick rate on the champion, the way start_history turns earlier patches' pick rates into
    games. Nothing here touches win rates or the augment lists."""
    games = read_json(GAMES)["patches"].get(live, {}) if os.path.exists(GAMES) else {}
    matches = games.get("matches") or 0
    champs = read_json(os.path.join(ROOT, "data", "cn", "champions.json")).get("champions", [])
    pick = {str(c["champion_id"]): c.get("pick_rate") or 0 for c in champs}
    if not matches or not pick:
        return 0
    starts_hist = start_history(live)
    a_starts = augment_starts()
    n = 0
    for name in sorted(os.listdir(BUILDS)):
        if not name[:-5].isdigit():
            continue
        cid = name[:-5]
        g_all = int(round(matches * pick.get(cid, 0)))
        if not g_all:
            continue
        path = os.path.join(BUILDS, name)
        b = read_json(path)
        it = b.get("items") or {}
        if not it.get("starting"):
            continue
        pool_starts(it["starting"], g_all, cid, starts_hist, live)
        augs = {r["id"]: {"games": int(round(g_all * (r.get("pick_rate") or 0)))} for r in (b.get("augments") or {}).get("all", [])}
        by_aug = mark_augment_starts(it["starting"], augs, a_starts)
        it.pop("augment_starts", None)
        if by_aug:
            b["augment_starts"] = by_aug
        else:
            b.pop("augment_starts", None)
        write_json(path, b, check, compact=True)
        n += 1
    return n


def merge_spells(check, live):
    sp = ah.load(live, "spells")
    heroes = ah.load(live, "heroes") or {}
    if not sp:
        return
    g = read_json(GAMES)["patches"].get(live, {}) if os.path.exists(GAMES) else {}
    out = {"patch": live, "estimated": False, "source": "aramhex", "total_games": ah.matches(live),
           "daily_games": g.get("per_day"), "champions": {}}
    for cid, pairs in sp.items():
        g_all = heroes.get(cid, [0])[0]
        if not g_all:
            continue
        ps = pooled_table(live, "spells", cid)
        rows = []
        for k, (g, w) in pairs.items():
            if g < MIN_SPELL_GAMES:
                continue
            r = {"ids": sorted(int(x) for x in k.split("+")), "games": g, "pick_rate": round(g / g_all, 4), "win_rate": rate(g, w)}
            pw, pg, pn = ps.get(k, (None, 0, 1))
            if pn > 1:
                r["pooled"] = {"win_rate": pw, "games": pg, "patches": pn}
            rows.append(r)
        rows.sort(key=lambda r: -r["games"])
        if rows:
            out["champions"][cid] = {"games": g_all, "spells": rows}
    if os.path.exists(SPELLS):
        old = read_json(SPELLS)
        out["built"] = old.get("built")
    write_json(SPELLS, out, check)


def mark_detail_date(check, live, stale):
    """champions.json meta.detail_date: the last day of games behind augments, items, builds and spells when it is
    STALE_DAYS or more before the champion numbers' day, so the site can say so; removed otherwise."""
    path = os.path.join(CN, "champions.json")
    d = read_json(path)
    if stale >= STALE_DAYS:
        snap = dt.date.fromisoformat(ah.load(live, "meta")["snapshot_at"][:10]) - dt.timedelta(1)
        d["meta"]["detail_date"] = snap.strftime("%Y%m%d")
        d["meta"]["aramhex"] = {"patch": live, "fields": [], "source": ah.SOURCE,
                                "note": f"snapshot {stale} days behind; champion rates from 101"}
    else:
        d["meta"].pop("detail_date", None)
    write_json(path, d, check)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if not ah.patches():
        print("no AramHex data (run data/aramhex/fetch.py first)")
        return 0
    live = ah.live_patch()
    stale = stale_days(live) if live and ah.has(live, "heroes") else 0
    keep101 = stale >= STALE_DAYS
    done = merge_history(a.check, skip={live} if keep101 else set())
    # The live patch's match count stays AramHex's real one even when its snapshot is stale: the augment, item, boots
    # and core tables below still come from that snapshot, so their games are shares of its matches. Leaving games.py's
    # typical rate there (16.24 on 2026-12-24: 59.6M vs AramHex's 64.5M) put fewer games on a champion than on its own
    # boots and items (Yasuo: Berserker's 3.18M at 42% pick = 7.5M games vs 6.9M). AramHex's count covers fewer days
    # than 101's champion rates, so it is a lower bound for them: intervals come out a little wide, never too narrow.
    merge_games(a.check, done | ({live} if live and ah.matches(live) else set()))
    if live and ah.has(live, "heroes"):
        if keep101:
            print(f"live patch {live}: AramHex snapshot is {stale} days behind 101, champion win/pick rates stay on 101")
        else:
            merge_live_champions(a.check, live)
        mark_detail_date(a.check, live, stale)
        merge_live_augments(a.check, live)
        nb = merge_builds(a.check, live)
        merge_spells(a.check, live)
        print(f"live patch {live}: AramHex builds for {nb} champions")
    elif (prev := carry_patch(live)):
        # A new patch's first days, before AramHex publishes it: the snapshot is a whole patch behind, so it is handled
        # like a stale one (champion win and pick rates stay on 101's current numbers) and the augment, item, boots,
        # core and spell tables carry over from AramHex's latest patch, marked by aramhex_patch. Keeping 101's
        # first-day tables instead cut the lists to 101's top rows (16.24 day one: Malphite's items 97 -> 9) and moved
        # 33 build tests (2026-12-10). Augments new on the live patch (16.24: King Me, Surge Field) keep 101's game-less
        # rows (merge_builds carry), which the site scores as Projected.
        print(f"live patch {live}: AramHex doesn't have it yet, its tables carry over from {prev} "
              f"(champion win/pick rates stay on 101)")
        merge_live_augments(a.check, prev)
        nb = merge_builds(a.check, prev, carry=True)
        merge_spells(a.check, prev)
        print(f"live patch {live}: AramHex {prev} builds for {nb} champions")
    else:
        nf = merge_first_days(a.check, live)
        print(f"live patch {live}: AramHex doesn't have it yet, the live tables stay on 101 "
              f"(starts pooled and augment starts kept for {nf} champions)")
    print(f"patches with AramHex champion rates: {', '.join(sorted(done, key=vkey))}")
    print(("would change" if a.check else "changed") + f" {len(changed)} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
