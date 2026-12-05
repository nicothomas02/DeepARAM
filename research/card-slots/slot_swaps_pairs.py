"""Card slot swaps, step 1 of 3 (Nico 2026-12-04): real-data candidates.

A "later" option, or any other Legendary item the champion's players build with the same damage type (Nico
2026-12-04: Ahri's card never weighed Lich Bane, +0.9 pt over her average, short of the options list's 1 pt), is a
candidate for a card item's slot (5th/6th items, and the core's items but its boots), with
1,000+ games and 0.5%+ pick among the champion's own players, in one of two tiers:
- "clear": its players win clearly more with it than with that card item: lead 1+ pt and 3+ standard errors (both
  rows' sampling error).
- "even": its players win at least as often (lead 0+ pt) but not clearly more. Nico 2026-12-04: "balance play rate
  with win rate, so if collector is popular but not good show alternatives like Yun tal first": a popular card item
  is on the card for its play rate, so an alternative that real games rate as high only needs the simulator to say
  it's better; step 3 asks the simulator for a bigger lead in this tier.
Real data alone flags 143 champions (an item's win rate leans on when it's bought), so step 2 checks each candidate
in the simulator (slot_swaps_sim.py), and step 3 (slot_swaps_data.py) keeps those both agree on.

    cards.json: [{id, core, full, later}] item ids per champion from /data/overlay.json (the app feed), dumped with
    card-slot-swaps.json emptied so the card is the one before swaps
    python research/card-slots/slot_swaps_pairs.py cards.json pairs.json damage-types.json
"""
import json, math, sys

cards = json.load(open(sys.argv[1]))
# boots keep their slot (the boots tier is chosen on its own); the site's boot list from damage-types.json
BOOTS = {1001, 1111, 2422, 3005, 3006, 3008, 3009, 3010, 3013, 3020, 3047, 3111, 3117, 3158, 3168, 3170, 3171, 3173, 3174, 3175, 3176}
ids = json.load(open("web/src/data/champion-ids.json"))
KINDS = {int(k) % 10000: set(v) for k, v in json.load(open(sys.argv[3]))["items"].items()}
LEGENDARY = {int(k) % 10000 for k, g in json.load(open("web/src/data/item-groups.json")).items() if g.get("e") == 5}
SLOTS = json.load(open("data/estimates/item_slots.json"))


def dtype(i):
    return KINDS.get(i % 10000, set()) & {"ap", "ad"}


def mean_slot(champ_id, i):
    """Mean legendary slot (0 = first) the champion's players buy it in; all champions' when it has none."""
    xs = SLOTS["champions"].get(str(champ_id), {}).get(str(i % 10000)) or SLOTS["all"].get(str(i % 10000)) or []
    return sum(k * x for k, x in enumerate(xs)) / sum(xs) if sum(xs) else 9


out = []
for c in cards:
    try:
        d = json.load(open(f"data/cn/builds/{ids[c['id']]}.json"))
    except Exception:
        continue
    rows = {r["items"][0] % 10000: r for r in d["items"].get("other") or [] if r.get("games")}
    # A core item gives way only to a core the champion's players really build: the swapped core (boots aside) is one
    # of its real 3-item cores (Xayah: Yun Tal + Infinity Edge + Lord Dominik's next to The Collector's), or players buy
    # the new item at the same point (mean legendary slot at most one later: Ahri's Lich Bane 2.1 for Shadowflame 1.9,
    # not for Luden's Echo 0.2). The level-15 simulator can't see when an item is bought, so a late item never takes an
    # early slot from it alone.
    cores = [{i % 10000 for i in r["items"] if i % 10000 not in BOOTS} for r in d["items"].get("core") or []]
    for f in [i for i in c["core"] if i % 10000 not in BOOTS] + c["full"]:
        rf = rows.get(f % 10000)
        if not rf:
            continue
        pool = list(c["later"]) + [i for i, r in rows.items() if i in LEGENDARY and i not in BOOTS and dtype(i) == dtype(f)
                                   and all(i != x % 10000 for x in c["later"])]
        for l in pool:
            rl = rows.get(l % 10000)
            if not rl or any(l % 10000 == x % 10000 for x in c["full"] + c["core"]) or rl["games"] < 1000 or rl["pick_rate"] < 0.005:
                continue
            if f in c["core"] and {i % 10000 for i in c["core"] if i % 10000 not in BOOTS and i != f} | {l % 10000} not in cores \
                    and mean_slot(ids[c["id"]], l) > mean_slot(ids[c["id"]], f) + 1:
                continue
            diff = rl["win_rate"] - rf["win_rate"]
            se = math.sqrt(rl["win_rate"] * (1 - rl["win_rate"]) / rl["games"] + rf["win_rate"] * (1 - rf["win_rate"]) / rf["games"])
            tier = "clear" if diff >= 0.01 and diff / se >= 3 else "even" if diff >= 0 else None
            if tier:
                out.append(dict(champ=c["id"], core=c["core"], full=c["full"], f=f, l=l, tier=tier, diff=round(diff * 100, 2), z=round(diff / se, 1)))
json.dump(out, open(sys.argv[2], "w"))
print(len(out), "candidates")
