"""Card slot swaps, step 4 (Nico 2026-12-11 card "Swap when real + sim agree"): rarer same-slot items that clearly win.

Adds to web/src/data/card-slot-swaps.json, for card items that have no swap yet, the best replacement from
research/rare-items (rare-items-all-judged.json): 1,000+ games and 2%+ of the champion's games (0.5% until Nico's 2026-12-11 card); real games clearly
ahead of the card item it replaces, bought earlier than it or at most one slot later (Nico 2026-12-23: an earlier
buy may replace a later card item; item-real-lead, selection offsets included: gap > 1 pt + 2 SE);
no simulator gate (Nico 2026-12-12: "Don't need simulator's ok since it can't match every variable yet"; it was +0.5 or
more, then above -1 pt under his 2026-12-11 card "Data first"; the simulator's number stays in the log as information);
and its buyers not
augment-led (under 40% of the same role's archive buyers hold an augment that makes players build it 2x+ more).
Drops existing swaps whose replacement is augment-led the same way (the card is augment-free: those items win
because of Ethereal Weapon, Ultra Hydra, Upgrade Immolate, Draw Your Sword...). As step 3: items whose stacks the
simulator undercounts are never swapped out, a support-only item never takes a damage card's slot, a crit item
never follows a card without crit or on-hit items (the card's critFits), a replacement deals the card's main damage
type or none (defensive items), and one slot per
replacement item, largest augment-free real gap first.

Since Nico's verdicts on the first list (2026-12-11): an item that only pays off in some games goes in game, not on the
card. research/rare-items/circumstances.py measures, from the owner archive (same-role players, against each
champion's own), who buys each item: an augment that drives it (held by 14%+ of buyers at 4x+ the usual rate, z 5+ (15% until Nico's 2026-12-12 call),
or the 40% augment-led share above) or an enemy team it answers (buyers face more enemy magic damage, z 3+ and +3
pts or more; more enemy marksmen or tanks, z 3+). Such an item is not added to a card (Nami's Sword of Blossoming
Dawn: Upgrade Sword of Blossoming Dawn and Ethereal Weapon; Banshee's Veil: enemy magic), and an old swap isn't dropped
when the card item it would bring back is one of these (Irelia's Wit's End, vs magic damage). No per-champion keeps (Nico:
his verdicts are observations to test with data and the simulator).

    python3 research/card-slots/slot_swaps_rare.py research/rare-items/rare-items-all-judged.json research/rare-items/aug-led.json research/rare-items/item-circumstances.json

Common items too (2%+ of games, same gates; research/card-slots/common/: rare.py with PICK_MIN=0.02 PICK_MAX=1.01 on the
page card with swaps emptied, aug_led.py and agree.py on that list, no simulator run):

    python3 research/card-slots/slot_swaps_rare.py research/card-slots/common/common-items-judged.json,research/rare-items/rare-items-all-judged.json research/card-slots/common/aug-led-common.json,research/rare-items/aug-led.json research/rare-items/item-circumstances.json

This script only adds from its candidate lists (made on AramHex 16.22+16.23 and the archive) and re-checks old swaps for
augment-led buyers. Every swap, old or new, goes through all of these gates on today's data every week in
research/card-slots/recheck_swaps.py (fill.yml; Nico's card 2026-12-23 "Re-check weekly"), which drops the ones that no
longer pass: run it after this script, since an addition from older lists may not pass today (2026-12-23: Blitzcrank's
Rod of Ages for Stormsurge, bought 1st vs 3rd and 1.97% of games).
"""
import json, re, sys
# 2%+ of the champion's games, or 1%+ with a clear augment-free lead (RARE_Z SEs and RARE_GAP pts)
RARE_PICK, RARE_Z, RARE_GAP = 1, 3, 2
# judged and led lists may be comma-separated: the common-item list (2%+, Nico's 2026-12-12 call to drop the simulator
# gate, research/card-slots/common/) first, then the rare list (0.5-8%). Each champion's candidates are pooled: the
# card is the last file's (the one the swaps apply to), a later file's row for the same card item and replacement wins
# (the rare list's verdicts stay), and rows for an item not on that card are left out, so the biggest augment-free lead
# takes a slot whichever list it came from
judged = {}
for f in sys.argv[1].split(","):
    for a, v in json.load(open(f)).items():
        new = {(r["rep_id"], r["id"]) for r in v["rare"]}
        judged[a] = dict(v, rare=v["rare"] + [r for r in judged.get(a, {}).get("rare", []) if (r["rep_id"], r["id"]) not in new])
for v in judged.values():
    v["rare"] = [r for r in v["rare"] if r["rep_id"] % 10000 in {i % 10000 for i in v["card_ids"]}]
led = {}
for f in sys.argv[2].split(","): led.update(json.load(open(f)))
CIRC = json.load(open(sys.argv[3]))
# Nico 2026-12-11: "keep default build as assuming no augments impacting build". Each gap is re-measured on augment-free
# games (data/estimates/augment_free.json, the card's own augment-free scoring: each item's augment-driven share of its
# players and the win-rate points they carry come out, its games shrink by that share) and must still clear 1 pt + 2 SE.
AF = json.load(open("data/estimates/augment_free.json"))["champions"]
def free_clear(cid, r):
    h = AF.get(str(cid), {}).get("hold", {})
    R = h.get(str(r["id"]), [0, 0]); C = h.get(str(r["rep_id"]), [0, 0])
    se = r["gap"] / r["z"] if r.get("z") else 9
    gap = r["gap"] - (R[1] - C[1]); se = se / max(0.3, 1 - max(R[0], C[0])) ** 0.5
    return gap - 1 - 2 * se >= 0, round(gap, 1)
# Nico 2026-12-11: his verdicts are observations to test, never per-champion rules, so there is no keep list: his
# Nami / Xayah / Irelia notes became the general augment and enemy-team screen below.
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
ROLE = json.load(open("web/src/data/role-pairs.json"))
PAIRS = {frozenset((a % 10000, b % 10000)) for a, b in ROLE["pairs"] + json.load(open("web/src/data/item-substitutes.json"))["pairs"]}
EXEMPT = {c: {frozenset((a % 10000, b % 10000)) for a, b in ps} for c, ps in ROLE["exempt"].items()}
def role_pair(alias, a, b):
    k = frozenset((a % 10000, b % 10000))
    return len(k) == 2 and k in PAIRS and k not in EXEMPT.get(alias, set())
LIMITS = [{i % 10000 for i in g["items"]} for g in json.load(open("web/src/data/item-limits.json")) if g.get("max", 1) == 1]
limit_clash = lambda a, b: a % 10000 != b % 10000 and any(a % 10000 in g and b % 10000 in g for g in LIMITS)
paired = []
path = "web/src/data/card-slot-swaps.json"
cur = json.load(open(path))
aug_led = lambda role, i: ((led.get(f"{role}:{i}") or {}).get("led_share") or 0) >= 0.4
# item-circumstances.json is keyed by the champion's measured build style (AP / AD / Tank: champion-styles.json, written
# beside it by circumstances.py), not Riot's class tag; looked up by tag, non-tanks only ever got the All pool (fixed
# 2026-12-24)
STYLE = json.load(open("research/rare-items/champion-styles.json"))
def circ(cid, i):
    return CIRC.get(f"{STYLE.get(str(int(cid)), '')}:{i % 10000}") or CIRC.get(f"All:{i % 10000}")
def aug_driven(cid, i):
    p = circ(cid, i)
    # Nico 2026-12-12 "Lower to 14%" (was 15%): Sona's Sword of Blossoming Dawn, Upgrade Sword of Blossoming Dawn held by
    # 30 of 204 archive buyers (14.7%), did -44 +- 20 pts in the #1293 archive before/after
    return bool(p) and any(obs >= 0.14 * p["n"] and lift >= 4 and z >= 5 for _, _, obs, _, lift, z in p["augs"])
def enemy_cond(cid, i):
    p = circ(cid, i)
    if not p: return None
    z = lambda k: p[k][0] / p[k][1] if p[k][1] else 0
    if z("emag") >= 3 and p["emag"][0] >= 0.03: return "vs magic damage"
    if z("emark") >= 3: return "vs marksmen"
    if z("etank") >= 3: return "vs tanks"
    return None
dropped = []; kept_old = []; conditional = []; not_free = []
for c, m in list(cur["champions"].items()):
    for f, l in list(m.items()):
        if aug_led(ROLE_OF.get(int(c)), l):
            if enemy_cond(c, int(f)): kept_old.append((c, int(f), l, enemy_cond(c, int(f)))); continue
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
        if not (r["clear"] and not aug_led(role, r["id"])): continue
        # Nico 2026-12-11 card "Raise the card swap minimum pick rate from 0.5% to 2%?" (min_pick_sweep.py: replacements
        # under 2% lost to the card item in archive games the swaps never saw)
        if r["pick"] < RARE_PICK: continue
        ok, r["free_gap"] = free_clear(cid, r)
        if not ok: not_free.append((alias, r["replaces"], r["item"], r["gap"], r["free_gap"])); continue
        # Nico 2026-12-11 ("If win rate is significantly higher for some low pr items around 1-2%, can they be used?"):
        # 1-2% items need a stricter bar: real lead 3+ SE and 2+ pts on augment-free games (owner archive: +3.6 +- 8.7
        # pts vs the card item, 2%+ swaps +1.7 +- 3.6; the whole 1-2% band without it -4.3 +- 7.8)
        if r["pick"] < 2 and not (r["z"] >= RARE_Z and r["free_gap"] >= RARE_GAP): continue
        f = r["rep_id"]
        why = ("augment" if aug_driven(cid, r["id"]) else None) or enemy_cond(cid, r["id"])
        if why: conditional.append((alias, r["replaces"], r["item"], why)); continue
        if str(f) in have or f in UNSTACKED or (not support_card and roles(r["id"]) == {"support"}): continue
        if "crit" in roles(r["id"]) and not attack: continue  # the card's crit rule (champion-page critFits)
        # the card's damage type stays: a replacement deals the card's damage type or none (a defensive item); Riftmaker
        # doesn't take a tank card's Jak'Sho, Rod of Ages doesn't take Kog'Maw's Kraken Slayer
        if dmg(r["id"]) and not (dmg(r["id"]) & card_kind): continue
        best.setdefault(f, []).append(r)
    used = set(have.values())
    # The card with its swaps so far (old and new): a replacement never shares a path with a role substitute of one of
    # its items (Nico 2026-12-10, the engine's rolePairs: role-pairs.json + item-substitutes.json, champion exemptions
    # kept) or an item of its game limit group (item-limits.json), else the engine drops it and its path leaves the card
    # (Gragas: Blackfire Torch for Shadowflame next to Luden's Echo). That slot then keeps its card item.
    swapped = {int(k): v for k, v in have.items()}
    for f, rs in sorted(best.items(), key=lambda x: -max(r["free_gap"] for r in x[1])):
        r = max(rs, key=lambda r: r["free_gap"])
        if r["id"] in used: continue
        on = [swapped.get(i % 10000, i % 10000) for i in card if i % 10000 != f]
        if any(role_pair(alias, r["id"], o) or limit_clash(r["id"], o) for o in on):
            paired.append((alias, r["replaces"], r["item"])); continue
        used.add(r["id"]); swapped[f] = r["id"] % 10000
        cur["champions"].setdefault(cid, {})[str(f)] = r["id"]; added.append((alias, r))
cur["about"] = cur["about"].split(" Since 2026-12-11")[0] + (" Since 2026-12-11 (Nico's card 'Swap when real + sim agree', research/card-slots/slot_swaps_rare.py): also rarer items whose real lead over the card item in their buy slot clears 1 pt + 2 SE; replacements whose buyers are augment-led (40%+ of the role's buyers hold an augment that drives the item) are left out, old ones included. Items that pay off only in some games (an augment drives them, or their buyers face a particular enemy team: research/rare-items/circumstances.py) stay in-game options, and every gap must also clear on augment-free games (augment_free.json: Nico, 'keep default build as assuming no augments impacting build'). Since 2026-12-11 (Nico's card 'Raise the card swap minimum pick rate from 0.5% to 2%?'): every replacement needs 2%+ of the champion's games; in owner-archive games the swaps never saw (Nico's own left out), replacements under 2% went 7-23, -25.2 +- 10.8 pts vs the card item, 2%+ swaps +2.9 +- 2.5 (research/card-slots/min_pick_sweep.py). Rarer items stay page options and in-game answers; since Nico's 2026-12-11 question on 1-2% items, a 1-2% replacement may swap when its real lead is 3+ standard errors and 2+ pts on augment-free games (owner archive +3.6 +- 8.7 pts vs the card item; the 1-2% band without that bar -4.3 +- 7.8). Since 2026-12-12 (Nico: 'Don't need simulator's ok since it can't match every variable yet'): real games alone decide a rarer swap, with no simulator gate (it was +0.5 or more, then above -1 pt); swaps the simulator alone had blocked did +1.7 +- 3.4 pts vs the card item in owner-archive games, shipped swaps +2.7 +- 2.5 (research/rare-items/high-score-left-out-2026-12-11.md)." + (" Common items (2%+ of games) go through the same real-data gates too (research/card-slots/common/)." if len(sys.argv[1].split(",")) > 1 else ""))
json.dump(cur, open(path, "w"), indent=0)
print(f"added {len(added)}, dropped {len(dropped)} augment-led; now {sum(len(m) for m in cur['champions'].values())} slots on {len(cur['champions'])} champions")
json.dump(dict(role_pair_or_limit=sorted(set(paired)), added=[(a, r["replaces"], r["item"], r["gap"], r["sim"], r.get("free_gap")) for a, r in added], not_augment_free=not_free, dropped=dropped, kept_old=kept_old,
               conditional=sorted(set(conditional))), open("/tmp/slot-swaps-rare-log.json", "w"), indent=1)
print(f"{len(not_free)} no longer clear on augment-free games: {not_free}")
print(f"kept {len(kept_old)} old swaps (card item answers an enemy); {len(set(conditional))} candidates left for in game")
