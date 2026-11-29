#!/usr/bin/env python3
"""Tier list rows by build (tier_splits.json): champions whose builds win so differently that one row would let the
weaker build drag the stronger one down (Nico 2026-11-28: "separate AP and AD Ashe if one brings the other down"; he
picked "own row per build"). The Tier List (web/src/lib/tiers.ts champStats) gives each of them one row per build.

A build is one of the champion page's build tabs (build_archetypes.json, not niche). Its share and lead come from the
champion's legendary items held at game end (AramHex champion x item table): each item counts toward the styles it
belongs to (build_archetypes.item_styles, split evenly), a style that isn't one of the champion's builds counts toward
its build of the same kind (AP / AD / tank, like the champion page's buy share), and a build's lead is its items' win
rate minus all of the champion's legendary items' (absolute rates run high because finished items mean longer games;
the lead within one champion is what's used). Estimated: a hybrid player counts toward both builds.

A champion is listed when at least two builds hold MIN_SHARE of its buys and the best one's lead over the worst one
holds in every independent sample (the previous patch's top bracket and the rest of its players when AramHex has
bracket items, else the previous patch as a whole, plus the live patch) and the champion page's core win rates
(build_archetypes.json) agree on which is better. The Tier List then splits it only when the builds' DeepScores
differ by MIN_GAP or more (web/src/lib/tiers.ts SPLIT_GAP), scored on the champion list's own scale.

Research behind the rule: /mnt/project-files/research/tier-list-build-split/report-2026-11-28.md (16.22 high vs rest:
gap correlation 0.92, 16.22 -> 16.23: 0.99; looser rules split Alistar, Miss Fortune, Shaco and Gnar, where the
sources disagree on which build is better).

Usage: python3 data/estimates/tier_splits.py
"""

import json
import os
import sys
from collections import defaultdict

import common as cm
import build_archetypes as ba

OUT = os.path.join(cm.HERE, "tier_splits.json")
PATCHES = os.path.join(cm.REPO, "data", "aramhex", "patches")
MIN_SHARE = 0.15
KIND = lambda s: "ap" if s in ("ap", "enchanter") else "tank" if s == "tank" else "ad"


def legendary_ids():
    sim = cm.load(os.path.join(cm.REPO, "simulator", "data", "items.json"))["items"]
    groups = cm.load(os.path.join(cm.REPO, "web", "src", "data", "item-groups.json"))
    out = {int(v["id"]) for v in sim.values() if v.get("slot") == "legendary" and v.get("id")}
    out |= {int(k) for k, v in groups.items() if v.get("e") == 5 and "Boots" not in (v.get("g") or [])}
    return out


def load_items(folder):
    path = os.path.join(folder, "items.json")
    return cm.load(path) if os.path.exists(path) else None


def minus(a, b):
    """Item table a without the games in b (the rest of a patch's players after its top bracket)."""
    out = {}
    for c, v in a.items():
        sub = (b.get(c) or {}).get("items", {})
        out[c] = {"items": {k: [g - sub.get(k, [0, 0])[0], w - sub.get(k, [0, 0])[1]] for k, (g, w) in v["items"].items()}}
    return out


def style_buys(items, styles, legendary):
    """{champion id: {style: [buys, wins]}} over legendary items."""
    base = lambda i: i % 10000 if i >= 100000 else i
    out = {}
    for cid, v in items.items():
        st = defaultdict(lambda: [0.0, 0.0])
        for iid, (g, w) in v.get("items", {}).items():
            i = int(iid)
            if i not in legendary and base(i) not in legendary:
                continue
            ss = styles.get(i) or styles.get(base(i)) or []
            for s in ss:
                st[s][0] += g / len(ss)
                st[s][1] += w / len(ss)
        out[cid] = dict(st)
    return out


def leads(buys, shown):
    """{build: (share, lead)} for the champion's builds, from its style buys; None without buys."""
    n, w = defaultdict(float), defaultdict(float)
    for s, (g, wi) in buys.items():
        to = s if s in shown else next(iter(sorted((y for y in shown if KIND(y) == KIND(s)), key=lambda y: -buys.get(y, [0])[0])), None)
        if to:
            n[to] += g
            w[to] += wi
    tn, tw = sum(n.values()), sum(w.values())
    if not tn:
        return None
    return {b: (n[b] / tn, (w[b] / n[b] - tw / tn) if n[b] else 0.0) for b in shown}


def samples(live):
    """The live patch's item table plus independent earlier samples: (name, items) pairs, live first."""
    have = sorted((p for p in os.listdir(PATCHES) if load_items(os.path.join(PATCHES, p))), key=lambda p: [int(x) for x in p.split(".")])
    if live not in have:
        return []
    out = [(live, load_items(os.path.join(PATCHES, live)))]
    before = [p for p in have if [int(x) for x in p.split(".")] < [int(x) for x in live.split(".")]]
    if before:
        prev = before[-1]
        whole = load_items(os.path.join(PATCHES, prev))
        high = load_items(os.path.join(PATCHES, prev, "bands", "high"))
        out += [(f"{prev} top bracket", high), (f"{prev} rest", minus(whole, high))] if high else [(prev, whole)]
    return out


def main():
    live = cm.live_patch()
    arch = cm.load(os.path.join(cm.HERE, "build_archetypes.json"))["champions"]
    styles, legendary = ba.item_styles(), legendary_ids()
    got = samples(live)
    if not got:
        print(f"No AramHex item table for {live}: tier splits not refreshed", file=sys.stderr)
        return
    buys = [(name, style_buys(items, styles, legendary)) for name, items in got]
    champions = {}
    for cid, builds in arch.items():
        shown = [a["style"] for a in builds if not a.get("niche")]
        if len(shown) < 2:
            continue
        now = leads(buys[0][1].get(cid) or {}, shown)
        if not now:
            continue
        kept = sorted((b for b in shown if now[b][0] >= MIN_SHARE), key=lambda b: -now[b][1])
        if len(kept) < 2:
            continue
        hi, lo = kept[0], kept[-1]
        # The same order in every earlier sample.
        held = all((l := leads(b.get(cid) or {}, shown)) and l[hi][1] > l[lo][1] for _, b in buys[1:])
        cores = {a["style"]: a["win_rate"] for a in builds}
        if not held or len(buys) < 2 or cores.get(hi, 1) <= cores.get(lo, 0):
            continue
        champions[cid] = [{"style": b, "share": round(now[b][0], 4), "lead": round(now[b][1], 4)} for b in kept]
    out = {"patch": live, "samples": [n for n, _ in got],
           "method": {"min_share": MIN_SHARE, "from": "AramHex legendary items held at game end, estimated"},
           "champions": champions}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(champions)} champions with build rows ({', '.join(out['samples'])}) -> {os.path.relpath(OUT, cm.REPO)}", file=sys.stderr)


if __name__ == "__main__":
    main()
