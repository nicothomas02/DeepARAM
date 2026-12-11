#!/usr/bin/env python3
"""Build archetypes per champion (build_archetypes.json): the distinct ways a champion is built (Ashe: AP or crit),
each with its own starters, core, boots, later items and augments. Read by the champion page's archetype switch and
by the overlay, so both show the same builds.

Styles are the site's (web/src/lib/augment-tiers.ts STYLES): crit, onhit, ap, lethality, fighter ("AD"), tank,
enchanter. Each legendary item gets styles from the Simulator's item roles (simulator/data/items.json), else from its
item class (web/src/data/item-groups.json). A core (the feed's 3-item cores, plus AramHex's top cores from its newest
patch with its own cores: tank Pantheon's Heartsteel + Warmog's + Overlord's, 2.7% of his games, wasn't in the feed)
takes the style most of its items share. An archetype is all the cores of one style, kept when the style holds at
least MIN_SHARE of the champion's legendary buys (the card's build share; the listed cores are each source's top few,
so their own share hid styles) and its cores have enough real games for a Wilson interval narrower than
+-MAX_HALF_WIDTH. Its win rate and lift come from those cores.

Starters, boots and later items are the champion's most picked ones whose style fits (else its most picked overall).
The feed has augments per champion only, not per build, so an archetype's augments are the champion's augments of each
rarity (most picked first) whose official build tags (data/official/augment-build-tags.json) fit the style, or that
have no tag naming a style the champion builds: marked `augments_estimated`. The card shows the three with the best
DeepScore. All of them count, not only the six most picked: replay 16.22 -> 16.23 on the 35 champions with two or
more builds, a simple shrunk-lift pick of three per rarity led the champion by +4.2 pts on the next patch from all
fitting augments vs +2.7 from the six most picked (315 picks each; correlational).

Usage: python3 data/estimates/build_archetypes.py
"""

import glob
import json
import math
import os
import sys
from collections import defaultdict

import common as cm

AH_PATCHES = os.path.join(cm.REPO, "data", "aramhex", "patches")

OUT = os.path.join(cm.HERE, "build_archetypes.json")
MIN_SHARE = 0.03
MAX_HALF_WIDTH = 0.03
LATER = 5
OWN_ITEM_MIN = 1000
OWN_ITEM_SHARE = 0.005

ROLE_STYLES = {"crit": ["crit"], "onhit": ["onhit"], "ap": ["ap"], "ap_onhit": ["ap", "onhit"], "ap_tank": ["ap", "tank"],
               "lethality": ["lethality"], "bruiser": ["fighter"], "ability_ad": ["fighter"], "ad": ["fighter"],
               "tank": ["tank"], "support": ["enchanter"]}
CLASS_STYLES = {"mage": "ap", "marksman": "crit", "assassin": "lethality", "fighter": "fighter", "tank": "tank",
                "support": "enchanter"}
TAG_STYLES = {"crit": "crit", "attack_speed": "onhit", "on_hit": "onhit", "ap": "ap", "ability_power": "ap",
              "pen": "lethality", "lethality": "lethality", "tank": "tank", "support": "enchanter", "fighter": "fighter"}
ORDER = ["crit", "onhit", "ap", "lethality", "fighter", "tank", "enchanter"]


def item_styles():
    sim = cm.load(os.path.join(cm.REPO, "simulator", "data", "items.json"))["items"]
    groups = cm.load(os.path.join(cm.REPO, "web", "src", "data", "item-groups.json"))
    out = {}
    for v in sim.values():
        styles = [s for r in v.get("roles") or [] for s in ROLE_STYLES.get(r, [])]
        if styles and v.get("id"):
            out[int(v["id"])] = list(dict.fromkeys(styles))
    for k, v in groups.items():
        i = int(k)
        base = i % 10000 if i >= 100000 else i  # Mayhem/ARAM copies (22xxxx, 32xxxx, 77xxxx) of a normal item
        if i not in out:
            out[i] = out.get(base) or [CLASS_STYLES[c] for c in v.get("c", []) if c in CLASS_STYLES]
    return out


def style_of(items, styles):
    votes = defaultdict(float)
    for i in items:
        st = styles.get(int(i)) or []
        for s in st:
            votes[s] += 1 / len(st)
    if not votes:
        return None
    return max(ORDER, key=lambda s: (votes.get(s, 0), -ORDER.index(s)))


# A style's boots need at least this share of the most bought boots' buys (Nico 2026-11-30, decision card).
BOOTS_FLOOR = 0.25

# Starters and boots serve more than one build: Berserker's Greaves fit crit as well as on-hit.
KIN = {"crit": {"crit", "onhit"}, "onhit": {"onhit", "crit"}, "lethality": {"lethality", "fighter"},
       "fighter": {"fighter", "lethality"}, "ap": {"ap"}, "tank": {"tank"}, "enchanter": {"enchanter", "ap"}}


def fits(items, style, styles, kin=False):
    ok = KIN[style] if kin else {style}
    return any(ok & set(styles.get(int(i)) or []) for i in items)


def wilson_half(p, n):
    if n <= 0:
        return 1.0
    z = 1.96
    return z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)


def aramhex_cores():
    """{champion id: [{items, pick_rate, win_rate, games}]}: AramHex's top 3-item cores from its newest patch whose
    cores are its own (a patch that carries them from an earlier one has no new games), as shares of the champion's
    AramHex games."""
    try:
        with open(os.path.join(AH_PATCHES, "index.json"), encoding="utf-8") as f:
            patches = json.load(f)["patches"]
    except (OSError, ValueError, KeyError):
        return {}
    for patch in reversed(patches):
        d = os.path.join(AH_PATCHES, patch)
        try:
            meta = cm.load(os.path.join(d, "meta.json"))
            if "cores" in (meta.get("carried_from_earlier_patch") or []):
                continue
            cores, items = cm.load(os.path.join(d, "cores.json")), cm.load(os.path.join(d, "items.json"))
        except (OSError, ValueError):
            continue
        out = {}
        for cid, rows in cores.items():
            den = ((items.get(cid) or {}).get("all") or [0])[0]
            if not den:
                continue
            # AramHex's cores are ordered: Sylas' Luden's + Shadowflame + Rabadon's is listed in two orders
            sets = {}
            for ids, g, w in rows:
                if g:
                    k = frozenset(int(i) for i in ids)
                    e = sets.setdefault(k, {"items": [int(i) for i in ids], "g": 0, "w": 0})
                    e["g"] += g
                    e["w"] += w
            out[cid] = [{"items": e["items"], "pick_rate": e["g"] / den, "win_rate": e["w"] / e["g"], "games": e["g"]}
                        for e in sets.values()]
        return out
    return {}


def candidate_cores(b, ah_rows, games):
    """The feed's cores and AramHex's, each with its real games; AramHex's row stands when both list the same items.
    The feed's own list is items.core_feed once the merge puts AramHex's cores in items.core."""
    items = b.get("items") or {}
    feed = items.get("core_feed") or items.get("core") or []
    rows = {frozenset(r["items"]): {**r, "games": r["pick_rate"] * games, "feed_pick": r["pick_rate"]} for r in feed}
    for r in ah_rows or []:
        k = frozenset(r["items"])
        rows[k] = {**r, "feed_pick": rows[k]["feed_pick"] if k in rows else 0}
    return list(rows.values())


def legendary_ids():
    dd = sorted(glob.glob(os.path.join(cm.REPO, "web", "public", "assets", "dd", "*", "data", "en_US", "item.json")))[-1]
    return {int(k) for k, v in cm.load(dd)["data"].items()
            if v.get("gold", {}).get("total", 0) >= 2200 and "Boots" not in (v.get("tags") or [])}


def buy_shares(b, styles, legend):
    """{style: share of the champion's styled legendary buys}, each buy split across its item's styles, as the champion
    page's build share (lib/champion-page.ts buyShare). Estimated: a buy share stands for a share of players."""
    n, t = defaultdict(float), 0.0
    for r in (b.get("items") or {}).get("other") or []:
        if len(r["items"]) != 1:
            continue
        i = int(r["items"][0])
        st = styles.get(i) or styles.get(i % 10000 if i >= 100000 else i) or []
        if not st or (i not in legend and (i % 10000 if i >= 100000 else i) not in legend):
            continue
        t += r["pick_rate"]
        for x in st:
            n[x] += r["pick_rate"] / len(st)
    return {k: v / t for k, v in n.items()} if t else {}


def champion(b, stats, matches, styles, aug_tags, min_share=MIN_SHARE, max_half=MAX_HALF_WIDTH, ah_rows=None,
             legend=None):
    items = b.get("items") or {}
    champ_wr = stats.get("win_rate") or 0.5
    games = (stats.get("pick_rate") or 0) * matches
    cores = candidate_cores(b, ah_rows, games)
    # A style's share is its share of the champion's legendary buys: the listed cores are each source's top few, so
    # their share put AramHex's top 3 (all AP on Miss Fortune) over the crit Miss Fortune 25% of her buys build toward.
    buys = buy_shares(b, styles, legend) if legend else {}
    groups = defaultdict(list)
    for row in cores:
        s = style_of(row["items"], styles)
        if s:
            groups[s].append(row)
    feed_total = sum(r["feed_pick"] for r in cores) or 1
    out = []
    for style, rows in groups.items():
        # the feed's own share (the rule before AramHex's cores joined) keeps every style it kept: Sylas' crit build is
        # 2% of his legendary buys and 19% of the feed's cores
        feed_share = sum(r["feed_pick"] for r in rows) / feed_total
        share = max(buys.get(style, 0), feed_share)
        wr = sum(r["pick_rate"] * r["win_rate"] for r in rows) / max(1e-9, sum(r["pick_rate"] for r in rows))
        # Real games of the style's own cores. The listed cores are a slice of the champion's games (median 14%), so
        # share x all games made a 0.5% core 8% of Pantheon's games: 174k "games" for 12k (champion review 2026-11-28).
        n = round(sum(r["games"] for r in rows))
        if share < min_share or wilson_half(wr, n) > max_half:
            continue
        core = max(rows, key=lambda r: r["pick_rate"])["items"]
        def pick(key, floor=0.0):
            rows = sorted(items.get(key) or [], key=lambda r: -r["pick_rate"])
            top = rows[0]["pick_rate"] if rows else 0
            # floor: the fitting pick must be bought at least this share as often as the most bought one, or the most
            # bought one stands (Nico 2026-11-30 chose 25% for boots: Jarvan IV's crit style showed Berserker's
            # Greaves at 0.5% of his boots).
            return next((r["items"] for r in rows if fits(r["items"], style, styles, kin=True) and r["pick_rate"] >= floor * top),
                        rows[0]["items"] if rows else [])
        # later items are the champion's own: OWN_ITEM_MIN games and OWN_ITEM_SHARE of its games, the site-wide bar
        # (lib/champion-page.ts; page review 2026-12-05: Kai'Sa's on-hit tab listed Spear of Shojin at 0.1%)
        later = [r["items"][0] for r in sorted(items.get("other") or [], key=lambda r: -r["pick_rate"])
                 if len(r["items"]) == 1 and r["items"][0] not in core and fits(r["items"], style, styles)
                 and r["pick_rate"] >= OWN_ITEM_SHARE and r.get("games", 0) >= OWN_ITEM_MIN][:LATER]
        out.append({"style": style, "share": round(share, 4), "games": n, "win_rate": round(wr, 4),
                     "lift": round(wr - champ_wr, 4), "starters": pick("starting"), "core": core,
                     "boots": pick("boots", BOOTS_FLOOR), "later": later, "augments_estimated": True})
    if not out and groups:
        # Too few games for any archetype on its own: the most played one stands for the champion, marked.
        style = max(groups, key=lambda k: sum(r["pick_rate"] for r in groups[k]))
        out = [a for a in champion(b, stats, matches, styles, aug_tags, 0, 1, ah_rows, legend) if a["style"] == style]
        for a in out:
            a["few_games"] = True
    present = {a["style"] for a in out}
    for a in out:
        a["augments"] = archetype_augments(b, a["style"], present, aug_tags)
    return sorted(out, key=lambda a: -a["share"])


def archetype_augments(b, style, present, aug_tags):
    """The champion's most picked augments of each rarity that fit the style. An augment's official build tags send it
    to the champion's builds of those styles; a tag naming a style the champion has no build of can't place it, so
    it doesn't count (Draw Your Sword is tagged attack speed, which reads as on-hit: with no on-hit build, crit
    Samira's card keeps it, her most picked prismatic)."""
    augs = {}
    for rarity in ("prismatic", "gold", "silver"):
        rows_ = sorted(b.get("augments", {}).get(rarity) or [], key=lambda a: -a["pick_rate"])
        ok = []
        for a in rows_:
            tagged = {TAG_STYLES.get(t) for t in aug_tags.get(str(a["id"])) or []} & present
            if not tagged or style in tagged:
                ok.append(a["id"])
        augs[rarity] = ok
    return augs


def carried_patch(patch):
    """AramHex's patch the build tables carry over from on a new patch's first days (data/aramhex/merge.py carry_patch,
    builds marked aramhex_patch), else None."""
    marks = [b.get("aramhex_patch") for b in cm.builds().values()]
    old = [m for m in marks if m and m != patch]
    return max(set(old), key=old.count) if marks and len(old) > len(marks) / 2 else None


def main():
    patch = cm.live_patch()
    # A new patch's first days, before AramHex has it: the item tables are its latest patch's, but the feed's cores
    # (items.core_feed) and champion counts are the new patch's day-one rows, so a rebuild mixes the two (16.24 day one:
    # Vi's crit build went from 27% to 90% of her buys on 101's few first-day cores and her escAPADe AP niche lost its
    # trigger; main red 2026-12-10). Like the build tables, the archetypes stay on the carried patch until AramHex
    # publishes the new one.
    prev = carried_patch(patch)
    if prev:
        try:
            kept = cm.load(OUT).get("patch")
        except (OSError, ValueError):
            kept = None
        if kept == prev:
            print(f"live patch {patch}: AramHex doesn't have it yet, archetypes stay on {prev}", file=sys.stderr)
            return
    games = cm.load(os.path.join(cm.REPO, "data", "stats", "games.json"))["patches"]
    matches = (games.get(patch) or list(games.values())[-1])["matches"]
    stats = cm.champion_stats()
    styles = item_styles()
    aug_tags = cm.load(os.path.join(cm.REPO, "data", "official", "augment-build-tags.json"))
    ah = aramhex_cores()
    legend = legendary_ids()
    champions = {}
    for cid, b in sorted(cm.builds().items(), key=lambda kv: int(kv[0])):
        rows = champion(b, stats.get(cid) or {}, matches, styles, aug_tags, ah_rows=ah.get(cid), legend=legend)
        if rows:
            champions[cid] = rows
    out = {"patch": patch, "styles": ORDER,
           "method": {"min_share": MIN_SHARE, "max_half_width": MAX_HALF_WIDTH, "later": LATER},
           "champions": champions}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    multi = sum(1 for v in champions.values() if len(v) > 1)
    print(f"{len(champions)} champions, {multi} with more than one archetype -> {os.path.relpath(OUT, cm.REPO)}",
          file=sys.stderr)


if __name__ == "__main__":
    main()
