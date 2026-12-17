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
Paths change with every data push, so a champion whose path holds none of the three today still gets an entry for the
last one its item lists hold (lists.json from plan_paths.ts): the engine applies an opening only where its vs item is on
the path (2026-12-17: Yuumi's 6th item went back to Shurelya's with no Yuumi entry, written 12-12 when her path held
none). Item counts come from the live patch (data/aramhex/patches/index.json "latest"; this read 16.23 until 12-17).
    cd web && npx vite-node --config vitest.config.ts ../research/breakpoints/plan_paths.ts /tmp/paths.json /tmp/lists.json
    python3 research/breakpoints/hsp_opens.py /tmp/paths.json /tmp/lists.json [--write]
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
LIVE = json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))["latest"]
games = json.load(open(os.path.join(ROOT, f"data/aramhex/patches/{LIVE}/items.json")))
items = json.load(open(os.path.join(ROOT, "simulator/data/items.json")))["items"]
stats = {base(v["id"]): v.get("stats") or {} for v in (items.values() if isinstance(items, dict) else items)}


def volley(path):
    ap = sum(stats.get(i, {}).get("ap", 0) for i in path)
    hp = sum(stats.get(i, {}).get("hp", 0) for i in path)
    return FLAT + AP * ap + BHP * hp + PER_HSP * sum(HSP.get(i, 0) for i in path)


def main():
    paths = json.load(open(sys.argv[1]))
    args = [a for a in sys.argv[2:] if not a.startswith("--")]
    lists = json.load(open(args[0])) if args else {}
    out, seen = {}, 0
    for champ, path in sorted(paths.items()):
        cid = ids.get(champ)
        if cid is None or AUG not in pools.get(str(cid), []):
            continue
        seen += 1
        path = [base(i) for i in path]
        utility = [j for j, i in enumerate(path) if i in NO_HSP]
        if utility:
            at, vs, slotted = utility[-1], path[utility[-1]], path
        else:
            # none on today's path: the last one the lists hold, scored in the path's last place
            listed = [base(i) for i in lists.get(champ, []) if base(i) in NO_HSP]
            if not listed:
                continue
            at, vs = len(path) - 1, listed[-1]
            slotted = path[:at] + [vs]
        built = (games.get(str(cid)) or {}).get("items", {})
        cands = sorted((i for i in HSP if i not in path and i not in HELD and str(i) in built), key=lambda i: -built[str(i)][0])
        if not cands:
            continue
        before = volley(slotted)
        after = volley(slotted[:at] + [cands[0]] + slotted[at + 1:])
        out[key(champ)] = {"slot": at + 1, "item": cands[0], "vs": vs, "gain": round(100 * (after - before) / before, 1),
                           "alts": cands[1:], "projected": True, "nico": True}
    # the pools switched from augment ids to names once; a format change must not quietly write no entries
    if not seen:
        sys.exit("no champion's pool holds " + AUG)
    print(json.dumps(out, indent=1))
    if "--write" in sys.argv:
        f = os.path.join(ROOT, "web/src/data/augment-opens.json")
        data = json.load(open(f))
        # an older entry this run doesn't rewrite stays (inert while its vs item is off the path, back in force if a
        # data push brings it back: Nami's Imperial Mandate)
        data["augments"][str(AUG_ID)] = {**data["augments"].get(str(AUG_ID), {}), **out}
        json.dump(data, open(f, "w"), indent=0, sort_keys=True)


if __name__ == "__main__":
    main()
