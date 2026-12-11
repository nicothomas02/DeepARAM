"""Card slot swaps, step 4 (Nico 2026-12-11 card "Swap when real + sim agree"): rarer same-slot items that clearly win.

Adds to web/src/data/card-slot-swaps.json, for card items that have no swap yet, the best replacement from
research/rare-items (rare-items-all-judged.json): 1,000+ games and 0.5%+ of the champion's games; real games clearly
ahead of the card item bought within one slot of it (item-real-lead, selection offsets included: gap > 1 pt + 2 SE);
the shared calibration's simulator prediction for the card build with the swap +0.5 pts or more; and its buyers not
augment-led (under 40% of the same role's archive buyers hold an augment that makes players build it 2x+ more).
Drops existing swaps whose replacement is augment-led the same way (the card is augment-free: those items win
because of Ethereal Weapon, Ultra Hydra, Upgrade Immolate, Draw Your Sword...). As step 3: items whose stacks the
simulator undercounts are never swapped out, a support-only item never takes a damage card's slot, a crit item
never follows a card without crit or on-hit items (the card's critFits), a replacement deals the card's main damage
type or none (defensive items), and one slot per
replacement item, best simulator gain first.

    python3 research/card-slots/slot_swaps_rare.py research/rare-items/rare-items-all-judged.json research/rare-items/aug-led.json
"""
import json, re, sys
judged = json.load(open(sys.argv[1])); led = json.load(open(sys.argv[2]))
IDS = json.load(open("web/src/data/champion-ids.json"))
SIMC = {c["id"].lower(): c for c in json.load(open("simulator/data/champions.json"))["champions"]}
ROLE_OF = {c["champion_id"]: c.get("role") for c in SIMC.values()}
SIM_ITEMS = {v["id"] % 10000: v for v in json.load(open("simulator/data/items.json"))["items"].values() if v.get("id")}
roles = lambda i: set((SIM_ITEMS.get(i % 10000) or {}).get("roles") or [])
EFFECTS = json.load(open("simulator/data/item_effects.json"))["items"]
UNSTACKED = {int(k) % 10000 for k, v in EFFECTS.items() if isinstance(v, dict) and re.search(r"stacks aren't counted|earlier fights aren't", v.get("note", ""))}
import glob
DD = json.load(open(sorted(glob.glob("web/public/assets/dd/*/data/en_US/item.json"))[-1]))["data"]
def dmg(i):
    st = DD.get(str(i % 10000), {}).get("stats", {})
    return {k for k, f in (("ap", "FlatMagicDamageMod"), ("ad", "FlatPhysicalDamageMod")) if f in st}
path = "web/src/data/card-slot-swaps.json"
cur = json.load(open(path))
aug_led = lambda role, i: ((led.get(f"{role}:{i}") or {}).get("led_share") or 0) >= 0.4
dropped = []
for c, m in list(cur["champions"].items()):
    for f, l in list(m.items()):
        if aug_led(ROLE_OF.get(int(c)), l):
            dropped.append((c, int(f), l)); del m[f]
    if not m: del cur["champions"][c]
added = []
for alias, v in judged.items():
    cid = str(IDS.get(next((k for k in IDS if k.lower() == alias), alias), ""))
    role = (SIMC.get(alias) or {}).get("role")
    if not cid or not role: continue
    card = v["card_ids"]
    kinds = [k for i in card for k in dmg(i)]
    card_kind = {max(set(kinds), key=kinds.count)} if kinds else set()
    attack = any(roles(i) & {"crit", "onhit", "ap_onhit"} for i in card)
    support_card = sum(roles(i) == {"support"} for i in card) * 2 > len(card)
    have = cur["champions"].get(cid, {})
    best = {}
    for r in v["rare"]:
        if not (r["clear"] and r["sim"] is not None and r["sim"] >= 0.5 and not aug_led(role, r["id"])): continue
        f = r["rep_id"]
        if str(f) in have or f in UNSTACKED or (not support_card and roles(r["id"]) == {"support"}): continue
        if "crit" in roles(r["id"]) and not attack: continue  # the card's crit rule (champion-page critFits)
        # the card's damage type stays: a replacement deals the card's damage type or none (a defensive item); Riftmaker
        # doesn't take a tank card's Jak'Sho, Rod of Ages doesn't take Kog'Maw's Kraken Slayer
        if dmg(r["id"]) and not (dmg(r["id"]) & card_kind): continue
        if f not in best or r["sim"] > best[f]["sim"]: best[f] = r
    used = set(have.values())
    for f, r in sorted(best.items(), key=lambda x: -x[1]["sim"]):
        if r["id"] in used: continue
        used.add(r["id"]); cur["champions"].setdefault(cid, {})[str(f)] = r["id"]; added.append((alias, r))
cur["about"] = cur["about"].split(" Since 2026-12-11")[0] + (" Since 2026-12-11 (Nico's card 'Swap when real + sim agree', research/card-slots/slot_swaps_rare.py): also rarer items (0.5%+ of games) whose real lead over the card item in their buy slot clears 1 pt + 2 SE and that the calibrated simulator puts +0.5 pts or more ahead; replacements whose buyers are augment-led (40%+ of the role's buyers hold an augment that drives the item) are left out, old ones included.")
json.dump(cur, open(path, "w"), indent=0)
print(f"added {len(added)}, dropped {len(dropped)} augment-led; now {sum(len(m) for m in cur['champions'].values())} slots on {len(cur['champions'])} champions")
json.dump(dict(added=[(a, r["replaces"], r["item"], r["gap"], r["sim"]) for a, r in added], dropped=dropped), open("/tmp/slot-swaps-rare-log.json", "w"), indent=1)
