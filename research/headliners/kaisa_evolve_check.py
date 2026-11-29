#!/usr/bin/env python3
"""Do stats that aren't items (stat anvils, stat augments) count toward Kai'Sa's evolutions? (archive check)

Timelines log each evolution as SKILL_LEVEL_UP with levelUpType EVOLVE. For every Kai'Sa in the owner's lobbies:
rebuild her inventory from purchase / sell / destroy / undo events, and at each evolution compare
  items_only = item stats (+ stat growth for Q and E; Rabadon's +30% on item AP)
  real       = the minute frame's championStats (everything she had, anvils and augments included)
with the wiki thresholds (Q 100 bonus AD, W 100 AP, E 100% bonus attack speed). An evolution while items_only is
clearly short means non-item stats counted. Also: minute frames where real >= threshold + margin, items_only < threshold
and the ability has not evolved yet mean they don't.

    python3 research/headliners/kaisa_evolve_check.py /path/to/DeepARAM-PC/archive
"""
import collections, gzip, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DD = json.load(open(os.path.join(HERE, "..", "..", "web", "public", "assets", "dd", "16.23.1", "data", "en_US", "item.json")))["data"]
ANVILS = {220000, 220008, 220009, 6032}
RABADON = {3089, 223089}
BASE_AD, AD_LVL, BASE_AS, AS_LVL = 59.0, 2.6, 0.644, 0.018
SLOT = {1: "Q", 2: "W", 3: "E"}


def growth(per, lvl):
    return per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))


def item_stats(inv):
    ad = ap = asp = 0.0
    for i in inv:
        s = DD.get(str(i), {}).get("stats", {})
        ad += s.get("FlatPhysicalDamageMod", 0); ap += s.get("FlatMagicDamageMod", 0); asp += s.get("PercentAttackSpeedMod", 0)
    if any(i in RABADON for i in inv):
        ap *= 1.3
    return ad, ap, asp


def main(archive):
    evolves, against = [], []
    for f in sorted(os.listdir(os.path.join(archive, "games"))):
        g = json.load(gzip.open(os.path.join(archive, "games", f))); g = g.get("info", g)
        for p in g["participants"]:
            if p["championId"] != 145:
                continue
            pid = p["participantId"]
            augs = [p["stats"].get(f"playerAugment{i}") for i in range(1, 7)]
            t = json.load(gzip.open(os.path.join(archive, "timelines", f))); t = t.get("info", t)
            inv, hist, lvl, anv, evolved = [], [], 3, 0, set()
            frames = t["frames"]
            for fi, fr in enumerate(frames):
                for e in fr["events"]:
                    if e.get("participantId") != pid:
                        continue
                    ty = e["type"]
                    if ty == "LEVEL_UP":
                        lvl = e["level"]
                    elif ty == "ITEM_PURCHASED":
                        inv.append(e["itemId"]); hist.append(("buy", e["itemId"]))
                        anv += e["itemId"] in ANVILS
                    elif ty in ("ITEM_SOLD", "ITEM_DESTROYED"):
                        if e["itemId"] in inv:
                            inv.remove(e["itemId"])
                    elif ty == "ITEM_UNDO":
                        if e.get("beforeId") in inv:
                            inv.remove(e["beforeId"])
                        if e.get("afterId"):
                            inv.append(e["afterId"])
                    elif ty == "SKILL_LEVEL_UP" and e.get("levelUpType") == "EVOLVE":
                        s = SLOT.get(e["skillSlot"])
                        if not s:
                            continue
                        ad, ap, asp = item_stats(inv)
                        items_only = {"Q": ad + growth(AD_LVL, lvl), "W": ap, "E": (asp + growth(AS_LVL, lvl)) * 100}[s]
                        nxt = frames[min(fi + 1, len(frames) - 1)]["participantFrames"][str(pid)]["championStats"]
                        real = {"Q": nxt["attackDamage"] - BASE_AD, "W": nxt["abilityPower"],
                                "E": (nxt["attackSpeed"] / 100 / BASE_AS - 1) * 100}[s]
                        evolves.append({"game": f, "slot": s, "level": lvl, "items_only": round(items_only, 1), "real_next_frame": round(real, 1),
                                        "anvils_bought": anv, "augments": [a for a in augs if a]})
                        evolved.add(s)
                # minute frame check: real well past the line, items short, not evolved
                pf = fr["participantFrames"].get(str(pid))
                if not pf:
                    continue
                cs = pf["championStats"]
                ad, ap, asp = item_stats(inv)
                L = pf.get("level", lvl)
                for s, io, rl in (("W", ap, cs["abilityPower"]),
                                  ("Q", ad + growth(AD_LVL, L), cs["attackDamage"] - BASE_AD),
                                  ("E", (asp + growth(AS_LVL, L)) * 100, (cs["attackSpeed"] / 100 / BASE_AS - 1) * 100)):
                    if s not in evolved and io < 95 and rl >= 115:
                        against.append({"game": f, "minute": fi, "slot": s, "items_only": round(io, 1), "real": round(rl, 1), "anvils_bought": anv})
    short = [e for e in evolves if e["items_only"] < 90]
    for sl in "QWE":
        ev = [e for e in evolves if e["slot"] == sl]
        sh = [e for e in ev if e["items_only"] < 90]
        ag = {a["game"] for a in against if a["slot"] == sl}
        print(f"{sl}: {len(ev)} evolutions, {len(sh)} with items (+growth) < 90 (non-item stats counted); "
              f"{len(ag)} Kai'Sa games with non-item stats >= 115 but no evolution (they didn't)")
    by = collections.Counter(e["slot"] for e in evolves)
    print(f"{len(evolves)} evolutions ({dict(by)}); {len(short)} with items alone clearly short (<90):")
    for e in short[:25]:
        print("  ", e)
    print(f"{len(against)} minute frames with real stats >= 115 but items < 95 and no evolution yet (first 15):")
    seen = set()
    for a in against:
        k = (a["game"], a["slot"])
        if k not in seen:
            seen.add(k); print("  ", a)
        if len(seen) >= 15:
            break
    # Public repo: aggregates only (no game ids or per-game rows).
    summary = {}
    for sl in ("Q", "W", "E"):
        ev = [e for e in evolves if e["slot"] == sl]
        summary[sl] = {
            "evolutions": len(ev),
            "items_only_below_90": sum(1 for e in ev if e["items_only"] < 90),
            "items_only_below_90_with_anvils": sum(1 for e in ev if e["items_only"] < 90 and e["anvils_bought"]),
            "games_non_item_115_no_evolve": len({a["game"] for a in against if a["slot"] == sl}),
        }
    json.dump(summary, open(os.path.join(HERE, "kaisa_evolve_check.json"), "w"), indent=1)


if __name__ == "__main__":
    main(sys.argv[1])
