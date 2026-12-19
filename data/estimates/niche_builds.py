#!/usr/bin/env python3
"""Niche builds per champion (niche_builds.json): a style that few players build on a champion (not one of its
build_archetypes.json styles) but whose items clearly win more on it, e.g. enchanter Orianna (Moonstone Renewer,
Ardent Censer, Staff of Flowing Water). Nico asked 2026-11-24 for niche builds alongside the usual ones.

A style is a niche build for a champion when at least 2 of its legendary items (by their main style) each have
>= MIN_GAMES games on the champion (AramHex 16.22 + 16.23 item stats) and a win rate above the champion's average by
more than 1.96 standard errors. Tank is left out: defensive items are bought against particular enemies, and counter
items are judged by what they do, not their win rate (house rule). Win rates are correlational, so a niche build is
marked estimated: it can be strong partly because of the augments its players take.

Triggers (the apps switch to the niche build when you take one): augments in the champion's Mayhem pool after which
players build that style clearly more than the same champion's players without it (archive, all lobbies: z >= 4, strict because about 2,000 augment x style pairs are tested with
>= MIN_HOLDERS holders, a leave-one-out expected rate per champion). Augments that pull 4+ styles at once (they hand
out random items) are skipped.

Played styles (Nico 2026-12-05, "AP Zeri isn't shown as a tab ... even if play rate and/or win rate are very low, should
still have tab to show it's a thing"): a style that isn't one of the champion's archetypes (nor kin to one, as lethality
is to AD) is also listed when real players build it, however it does: at least 2 of its legendary items each have
>= PLAYED_MIN_GAMES games on the champion (AramHex), and at least MIN_PLAYERS archive players built
mostly that style (3+ of their legendaries, the style they built most), and at most one of its 3 most bought items is
in an archetype's core (crit Zed's Collector and Lord Dominik's are his lethality core). Counter items alone (tank items on a marksman)
don't make a style: few players build 3 of them. These are marked `played` (their items needn't win more); the page
shows their share and DeepScore so a weak style reads as weak. They are page tabs only: the apps leave them out
(lib/quick-build.ts, lib/augment-picks.ts). 2026-12-06 (Nico: "Under-played styles can still be shown even if extremely
low, just not recommended as default"): the bar for showing one is noise only, PLAYED_MIN_GAMES (200) games per item and
no share of the champion's games (it was MIN_GAMES, 1,000, and MIN_PICK, 0.5%); a played style never holds the card
(champion-page.ts bestArch) and the page marks it few games. `--played-only`: refresh only the played entries, keeping
the file's other entries as they are.

Usage: python3 data/estimates/niche_builds.py [archive-players.json]
  The archive is the PC app's games (DEEPARAM_ARCHIVE, *.json.gz) or, when that's missing, its anonymous export
  archive-players.json (argument or DEEPARAM_ARCHIVE_PLAYERS).
"""

import glob
import gzip
import json
import math
import os
import sys
from collections import Counter, defaultdict

import common as cm
from build_archetypes import BOOTS_FLOOR, KIN, buy_shares, fits, item_styles

OUT = os.path.join(cm.HERE, "niche_builds.json")
PATCHES = cm.aramhex_patches(2)
MIN_GAMES = 1000
Z_ITEM = 1.96
MAX_SHARE = 0.05
MIN_HOLDERS = 20
Z_TRIGGER = 4.0
SKIP = {"tank"}
MIN_PICK = 0.005  # the played bar before 2026-12-06, kept for the record
PLAYED_MIN_GAMES = 200
MIN_PLAYERS = 2
ARCHIVE = os.environ.get("DEEPARAM_ARCHIVE", os.path.expanduser("~/deeparam-pc/archive/games"))
PLAYERS = os.environ.get("DEEPARAM_ARCHIVE_PLAYERS", "/mnt/project-files/aramhex/archive-players.json")


def legendary_ids():
    dd = sorted(glob.glob(os.path.join(cm.REPO, "web", "public", "assets", "dd", "*", "data", "en_US", "item.json")))[-1]
    data = cm.load(dd)["data"]
    return {int(k) for k, v in data.items() if v.get("gold", {}).get("total", 0) >= 2200}


def base(i):
    return i % 10000 if i > 100000 else i


def limit_groups():
    """web/src/data/item-limits.json: groups of items a player can hold only so many of (one Last Whisper item)."""
    path = os.path.join(cm.REPO, "web", "src", "data", "item-limits.json")
    return [({base(int(i)) for i in g["items"]}, g["max"]) for g in cm.load(path)] if os.path.exists(path) else []


# Tear items in their stacking form: the game only blocks a second one while the first still stacks, so a finished
# build can hold two different ones (web/src/lib/item-limits.ts TEARS, Nico 2026-11-27).
TEARS = {3003, 3004, 3119, 2526}


def clashes(a, b, groups):
    """Two different items that can't be owned together (web/src/lib/item-limits.ts clashes; every group holds 1)."""
    a, b = base(a), base(b)
    if a == b or (a in TEARS and b in TEARS):
        return False
    return any(a in items and b in items for items, _ in groups)


def within_limits(order, groups):
    """order without the items that clash with one before them (crit Hecarim's Lord Dominik's Regards and Mortal
    Reminder, 2026-12-19: a player can't hold both, so a build can't list both)."""
    kept = []
    for i in order:
        if not any(clashes(i, k, groups) for k in kept):
            kept.append(i)
    return kept


def main_style(i, styles):
    st = styles.get(i) or styles.get(base(i)) or []
    return st[0] if st else None


def item_stats():
    items = defaultdict(lambda: defaultdict(lambda: [0, 0]))
    games = defaultdict(lambda: [0, 0])
    for p in PATCHES:
        path = os.path.join(cm.REPO, "data", "aramhex", "patches", p, "items.json")
        if not os.path.exists(path):
            continue
        for ch, v in cm.load(path).items():
            games[ch][0] += v["all"][0]
            games[ch][1] += v["all"][1]
            for iid, (g, w) in v["items"].items():
                items[ch][base(int(iid))][0] += g
                items[ch][base(int(iid))][1] += w
    return items, games


def pools():
    out = defaultdict(set)
    for p in PATCHES:
        path = os.path.join(cm.REPO, "data", "aramhex", "patches", p, "augments.json")
        if os.path.exists(path):
            for ch, a in cm.load(path).items():
                out[ch].update(int(x) for x, (g, _) in a.items() if g >= 200)
    return out


def archive_rows(legend):
    """[(champion id, augments, legendary items)] per archive player: the PC app's games, else its export."""
    rows = []
    for f in sorted(glob.glob(os.path.join(ARCHIVE, "*.json.gz"))):
        with gzip.open(f) as fh:
            g = json.load(fh)
        for p in g.get("participants", []):
            s = p["stats"]
            augs = {s.get(f"playerAugment{i}", 0) for i in range(1, 7)} - {0}
            its = [base(s.get(f"item{i}", 0)) for i in range(7)]
            rows.append((p["championId"], augs, [i for i in its if i in legend]))
    if not rows and os.path.exists(PLAYERS):
        for p in cm.load(PLAYERS):
            its = [base(int(i)) for i in p.get("items_in_order") or []]
            rows.append((int(p["champion_id"]), set(p.get("augments") or []), [i for i in its if i in legend]))
    return rows


def mostly(rows, styles):
    """{champion id: Counter(style: players who built mostly it)}: 3+ legendaries of the style they built most."""
    out = defaultdict(Counter)
    for c, _, its in rows:
        v = Counter(main_style(i, styles) for i in its)
        v.pop(None, None)
        if v:
            x, k = v.most_common(1)[0]
            if k >= 3:
                out[str(c)][x] += 1
    return out


def style_pulls(styles, archive):
    """{augment: {style: z}} from the archive: holders building the style vs the same champions' other players."""
    rows = [(c, augs, {main_style(i, styles) for i in its} - {None}) for c, augs, its in archive]
    n, have = Counter(), defaultdict(Counter)
    for c, _, st in rows:
        n[c] += 1
        for x in st:
            have[c][x] += 1
    holders = defaultdict(list)
    for c, augs, st in rows:
        for a in augs:
            holders[a].append((c, st))
    out = {}
    for a, rows_a in holders.items():
        if len(rows_a) < MIN_HOLDERS:
            continue
        zs = {}
        for x in {x for _, st in rows_a for x in st}:
            obs = sum(1 for _, st in rows_a if x in st)
            ps = [(have[c][x] - (x in st)) / max(1, n[c] - 1) for c, st in rows_a]
            var = sum(q * (1 - q) for q in ps)
            if var > 0:
                zs[x] = (obs - sum(ps)) / math.sqrt(var)
        strong = {x: z for x, z in zs.items() if z >= Z_TRIGGER}
        if 0 < len(strong) < 4:
            out[a] = {x: (round(z, 1), len(rows_a)) for x, z in strong.items()}
    return out, len(rows)


def main():
    styles = item_styles()
    legend = legendary_ids()
    LIMITS = limit_groups()
    arch = cm.load(os.path.join(cm.HERE, "build_archetypes.json"))["champions"]
    items, games = item_stats()
    pool = pools()
    archive = archive_rows(legend)
    if len(sys.argv) > 1 and not archive:
        sys.exit(f"no archive players in {ARCHIVE} or {sys.argv[1]}")
    pulls, players = style_pulls(styles, archive)
    built = mostly(archive, styles)
    feed = cm.builds()
    champions = {}
    for ch, its in items.items():
        total, wins = games[ch]
        if not total:
            continue
        avg = wins / total
        known = {a["style"] for a in arch.get(ch, [])}
        kin = set().union(*(KIN[k] for k in known)) if known else set()
        cores = [set(a["core"]) for a in arch.get(ch, [])]
        mainb = (arch.get(ch) or [{}])[0]
        b = (feed.get(ch) or {}).get("items") or {}
        buys = buy_shares(feed.get(ch) or {}, styles, legend)

        def pick(key, x, floor=0.0):
            # the champion's most bought starter/boots that fit the style (as build_archetypes), else the main build's
            rows_ = sorted(b.get(key) or [], key=lambda r: -r["pick_rate"])
            top = rows_[0]["pick_rate"] if rows_ else 0
            return next((r["items"] for r in rows_ if fits(r["items"], x, styles, kin=True) and r["pick_rate"] >= floor * top),
                        mainb.get(key if key == "boots" else "starters", []))
        by = defaultdict(list)
        for i, (g, w) in its.items():
            if i not in legend or g < PLAYED_MIN_GAMES:
                continue
            x = main_style(i, styles)
            if not x or x in known:
                continue
            lift = w / g - avg
            se = math.sqrt(avg * (1 - avg) / g)
            by[x].append({"id": i, "games": g, "win_rate": round(w / g, 4), "lift": round(lift, 4), "z": round(lift / se, 2)})
        for x, rows_all in by.items():
            # niche builds rate items with MIN_GAMES games; played styles only need PLAYED_MIN_GAMES
            rows = [r for r in rows_all if r["games"] >= MIN_GAMES]
            good = sorted([r for r in rows if r["z"] > Z_ITEM], key=lambda r: -(r["lift"] - Z_ITEM * math.sqrt(avg * (1 - avg) / r["games"])))
            # the gate keeps its old measure (most played item's games / champion games), so the same builds qualify;
            # the share written out is the style's share of the champion's legendary buys (buy_shares, each buy split
            # across its item's styles), as the usual and played builds, so the page's tab shares add up (2026-12-11)
            gate = max((r["games"] for r in rows), default=0) / total
            share = buys.get(x, gate)
            played = sorted(rows_all, key=lambda r: -r["games"])
            wins_more = len(good) >= 2 and gate < MAX_SHARE and x not in SKIP
            # played: real players build it, whatever its win rate (Nico 2026-12-05, AP Zeri)
            is_played = not wins_more and x not in kin and len(played) >= 2 and built[ch][x] >= MIN_PLAYERS
            if not wins_more and not is_played:
                continue
            if is_played and any(len(c & {r["id"] for r in played[:3]}) >= 2 for c in cores):
                continue  # already a shown build: crit Zed's Collector + Lord Dominik's sit in his lethality core
            if is_played:
                rows = rows_all
                # its share of the champion's legendary buys, as the page's usual builds: its most bought item's share
                # can be the main build's (Dusk and Dawn, 83% of Xin Zhao's games, is in his on-hit core)
                good, share = played, buys.get(x, 0)
            # Its own items first: those that win more (or that its players build), then the champion's other items of
            # this style, most played first (rated ones, then rare ones); only then the main build's items, this style's
            # before its kin's. Before 2026-12-05 the rest came straight from the main build, so crit Katarina (Yun Tal,
            # Kraken) ended in her fighter build's Maw of Malmortius and all of a champion's niche tabs shared one ending.
            mains = mainb.get("core", []) + mainb.get("later", [])
            own = [r["id"] for r in good] + [r["id"] for r in sorted(rows, key=lambda r: -r["games"]) if r not in good]
            # then this style's items its players buy too rarely to rate (under MIN_GAMES), most played first
            rare = [i for i, (g, _) in sorted(its.items(), key=lambda kv: -kv[1][0])
                    if i in legend and g > 0 and main_style(i, styles) == x]
            order = own + rare + [i for i in mains if fits([i], x, styles)] + [i for i in mains if fits([i], x, styles, kin=True)]
            order = within_limits(list(dict.fromkeys(order)), LIMITS)
            core = order[:3]
            for i in mainb.get("core", []):
                if len(core) < 3 and i not in core and within_limits(core + [i], LIMITS) == core + [i]:
                    core.append(i)  # a style with fewer than three items of its own leans on the main core
            later = [i for i in order if i not in core]
            g_all = sum(r["games"] for r in good)
            wr = sum(r["win_rate"] * r["games"] for r in good) / g_all
            trig = sorted(((pulls[a][x][0], a) for a in pool.get(ch, set()) if x in pulls.get(a, {})), reverse=True)
            champions.setdefault(ch, []).append({
                "style": x, "niche": True, "share": round(share, 4), "games": max(r["games"] for r in good),
                "win_rate": round(wr, 4), "lift": round(wr - avg, 4), "starters": pick("starting", x),
                "boots": pick("boots", x, BOOTS_FLOOR), "core": core, "later": later[:5], "items": good[:5],
                "triggers": [a for _, a in trig[:6]], "trigger_z": {str(a): z for z, a in trig[:6]}, "estimated": True,
                **({"played": True, "players": built[ch][x]} if is_played else {}),
            })
    for v in champions.values():
        v.sort(key=lambda a: -a["lift"])
    out = {"patches": PATCHES, "method": {"min_games": MIN_GAMES, "z_item": Z_ITEM, "max_share": MAX_SHARE, "skip": sorted(SKIP),
           "played": {"min_games": PLAYED_MIN_GAMES, "min_players": MIN_PLAYERS}, "trigger": {"z": Z_TRIGGER, "min_holders": MIN_HOLDERS, "archive_players": players}}, "champions": champions}
    if "--played-only" in sys.argv:
        # keep every entry the file has; add the played styles it doesn't list yet
        old = cm.load(OUT)
        kept = old["champions"]
        added = 0
        for ch, v in champions.items():
            have = {a["style"] for a in kept.get(ch, [])}
            new = [a for a in v if a.get("played") and a["style"] not in have]
            if new:
                kept.setdefault(ch, []).extend(new)
                added += len(new)
        out["champions"] = kept
        print(f"{added} played styles added")
        champions = kept
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    n = sum(len(v) for v in champions.values())
    m = sum(1 for v in champions.values() for a in v if a.get("played"))
    print(f"{n} niche builds ({m} played styles) on {len(champions)} champions -> {os.path.relpath(OUT, cm.REPO)}")


if __name__ == "__main__":
    main()
