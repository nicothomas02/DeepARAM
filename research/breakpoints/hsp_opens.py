"""Enchanting Butterflies opens heal and shield power items ahead of utility items that carry none (Nico 2026-12-07,
Yuumi game: his Mikael's Blessing over the app's 6th item Shurelya's Battlesong; card "With Enchanting Butterflies,
should heal and shield power items go ahead of Shurelya's?" -> "Yes, marked Projected").

Each Butterflies volley deals 275-550 (by level) + 55% AP + 5.5% bonus health + 16.5 per 1% heal and shield power
(League wiki, Enchanting Butterflies). Heal and shield power is the term that grows the volley most per item, and the
utility items Shurelya's Battlesong, Echoes of Helia and Imperial Mandate carry none.

For every champion whose Mayhem pool has Enchanting Butterflies and whose app path (plan_paths.ts: no augment, nothing
bought) lists one of those three, the LAST one on the path (the latest decision, so the champion's core stays) gets an
entry in web/src/data/augment-opens.json under 3163: item = the champion's most-built heal and shield power item that
the path doesn't list (AramHex games on the live patch), alts = the others in the same order. Redemption stays out: real
Butterflies holders build it less (augment-item-shift.json, lift -4.5 pts, z -1.6), and a simulator-or-formula pull that
real holders lean against is held (Nico 2026-12-04). Holders build every other heal and shield power item more
(Mikael's +4.5, Ardent +8.7, Flowing Water +8.6, Circlet +9.3, Dawncore +6.6).

gain = how much bigger one level-18 volley gets with the item in the utility item's place, in % of the path's volley
(flat 550, path AP and bonus health from simulator/data/items.json, heal and shield power from HSP below). Formula,
not simulator fights (the simulator's level-18 five-enemy fights end in about 4 s, so volleys rarely fire there).
Entries carry projected (the card says "Projected:") and nico (final_check.py keeps them: Nico's call).
    cd web && npx vite-node --config vitest.config.ts ../research/breakpoints/plan_paths.ts /tmp/paths.json
    python3 research/breakpoints/hsp_opens.py /tmp/paths.json [--write]
Estimated (formula).
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUG_ID, AUG = 3163, "enchanting_butterflies"
# heal and shield power per item (League wiki, patch 25.x item pages; Dawncore's First Light at about 800% base mana
# regeneration, Whispering Circlet's Harmony at its 300 mana)
HSP = {3222: 12, 3107: 10, 3504: 10, 6616: 10, 6621: 16, 2526: 8}
NO_HSP = {2065, 6620, 4005}  # Shurelya's Battlesong, Echoes of Helia, Imperial Mandate
HELD = {3107}  # real holders lean against (see above)
FLAT, AP, BHP, PER_HSP = 550, 0.55, 0.055, 16.5

key = lambda n: re.sub("[^a-z]", "", n.lower())
base = lambda i: i % 100000 % 10000 if i >= 100000 else i
pools = json.load(open(os.path.join(ROOT, "simulator/data/augment_pools.json")))["pools"]
ids = json.load(open(os.path.join(ROOT, "web/src/data/champion-ids.json")))
games = json.load(open(os.path.join(ROOT, "data/aramhex/patches/16.23/items.json")))
items = json.load(open(os.path.join(ROOT, "simulator/data/items.json")))["items"]
stats = {base(v["id"]): v.get("stats") or {} for v in (items.values() if isinstance(items, dict) else items)}


def volley(path):
    ap = sum(stats.get(i, {}).get("ap", 0) for i in path)
    hp = sum(stats.get(i, {}).get("hp", 0) for i in path)
    return FLAT + AP * ap + BHP * hp + PER_HSP * sum(HSP.get(i, 0) for i in path)


def main():
    paths = json.load(open(sys.argv[1]))
    out = {}
    for champ, path in sorted(paths.items()):
        cid = ids.get(champ)
        if cid is None or AUG not in pools.get(str(cid), []):
            continue
        path = [base(i) for i in path]
        utility = [j for j, i in enumerate(path) if i in NO_HSP]
        if not utility:
            continue
        at = utility[-1]
        built = (games.get(str(cid)) or {}).get("items", {})
        cands = sorted((i for i in HSP if i not in path and i not in HELD and str(i) in built), key=lambda i: -built[str(i)][0])
        if not cands:
            continue
        before = volley(path)
        after = volley(path[:at] + [cands[0]] + path[at + 1:])
        out[key(champ)] = {"slot": at + 1, "item": cands[0], "vs": path[at], "gain": round(100 * (after - before) / before, 1),
                           "alts": cands[1:], "projected": True, "nico": True}
    print(json.dumps(out, indent=1))
    if "--write" in sys.argv:
        f = os.path.join(ROOT, "web/src/data/augment-opens.json")
        data = json.load(open(f))
        data["augments"][str(AUG_ID)] = out
        json.dump(data, open(f, "w"), indent=0, sort_keys=True)


if __name__ == "__main__":
    main()
