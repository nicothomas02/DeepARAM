"""Card slot swaps, step 3 of 3: keep the swaps real data and the simulator agree on -> web/src/data/card-slot-swaps.json.

Simulator agrees: in the default fight mix, damage +1% or more ("clear" tier: real games clearly favour the swap) or +3% or
more ("even" tier: real games rate it at least as high, Nico 2026-12-04 "balance play rate with win rate"), and time
alive down at most 2% (in the "even" tier also against each full 5v5 team); and in full 5v5 fights,
no team below -2% damage (the mix is the headline, the scale the shared calibration reads; forcing every fight to 5v5
inflates multi-target items, so the three teams only guard against a clear loss). A replacement needs 2%+ of the champion's games (the card's play-rate floor). Per card slot a clear real lead first, then the biggest simulator gain; one slot per replacement item. Enchanter ally-buff items are left out (the
simulator doesn't count ally buffs yet). Items whose stacks the simulator undercounts (its item_effects note says so:
Mana Charge items, Hubris' statues from earlier fights) are never swapped out, since a level-15 fight shows them
unstacked. Champions whose role score is support (data/estimates/role_scores.json) are judged on heal and shield given
in place of damage, as the boots veto is.

    python research/card-slots/slot_swaps_data.py sim.jsonl [support-rerun.jsonl]
"""
import json, re, sys

ALLY = {3504, 2065, 3109, 3107, 3222, 6617, 6616, 6620, 3190, 4005, 6621}
R = [json.loads(l) for l in open(sys.argv[1])]
if len(sys.argv) > 2:  # rows rerun with the heal and shield metric replace the first run's
    rerun = {(r["champ"], r["f"], r["l"]): r for r in map(json.loads, open(sys.argv[2])) if "heal" in r}
    R = [rerun.get((r["champ"], r["f"], r["l"]), r) for r in R]
EFFECTS = json.load(open("simulator/data/item_effects.json"))["items"]
UNSTACKED = {int(k) % 10000 for k, v in EFFECTS.items() if isinstance(v, dict) and re.search(r"stacks aren't counted|earlier fights aren't", v.get("note", ""))}
ROLE = {k: v.get("score") for k, v in json.load(open("data/estimates/role_scores.json"))["champions"].items()}
IDS = json.load(open("web/src/data/champion-ids.json"))
# The card's own play-rate floor (Nico 2026-12-04, 2% "for now", web/src/lib/champion-page.ts RECOMMENDED_MIN_PICK): a
# replacement needs 2%+ of the champion's games, so a 1% pick with a large but noisy lead (Akali's Cryptbloom, +2.0 pts
# in 1%) doesn't take a card slot from a common item (Void Staff, +1.0 pts in 31%).
MIN_PICK = 0.02
# Nico 2026-12-05 ("Maybe move floor lower", Leona's Abyssal Mask at 1.0%, +2.6 +/- 1.1 over Sunfire): 1% to 2% picks
# qualify too when their real lead is beyond noise (lower bound above zero, z >= 1.96); the simulator gates still apply.
LOW_PICK = 0.02  # Nico 2026-12-11 card: 2% floor for every swap (min_pick_sweep.py); was 0.01 (2026-12-05)
def pick(champ, i):
    try:
        rows = json.load(open(f"data/cn/builds/{IDS[champ]}.json"))["items"].get("other") or []
    except Exception:
        return 0
    return next((r.get("pick_rate", 0) for r in rows if r["items"][0] % 10000 == i % 10000), 0)
# The card's own style decides the metric and what may come in (Nico 2026-12-05: "Ap Seraphine build has her going
# moonstone last"): a support-role champion is judged on heal and shield given only when its card is a support build
# (most of its legendaries are support items); an AP or AD card is judged on damage, and a support-only item never
# takes one of its slots (Seraphine's AP card had swapped Shadowflame for Moonstone on heal and shield given).
SIM_ITEMS = {v["id"]: v for v in json.load(open("simulator/data/items.json"))["items"].values()}
roles = lambda i: set((SIM_ITEMS.get(i % 10000) or SIM_ITEMS.get(i) or {}).get("roles") or [])
boots = lambda i: (SIM_ITEMS.get(i % 10000) or SIM_ITEMS.get(i) or {}).get("slot") == "boots"
def support_card(r):
    leg = [i for i in r["core"] + r["full"] if not boots(i)]
    return sum(roles(i) == {"support"} for i in leg) * 2 > len(leg)
for r in R:  # support card: the heal and shield given stands in for damage
    sup = ROLE.get(str(IDS[r["champ"]])) == "support" and support_card(r)
    if "heal" in r and sup:
        r["dmg"] = r["heal"]
    elif "dmg" in r and sup:
        r.pop("dmg")  # not rerun with the heal metric: no verdict
    elif not support_card(r) and roles(r["l"]) == {"support"}:
        r.pop("dmg", None)  # a support-only item doesn't take a damage card's slot
GAIN = {"clear": 1, "even": 3}  # mix damage % the simulator must add, by real-data tier
# the "even" tier rests on the simulator alone, so it must not lose time alive in any 5v5 team either (Shen's Jak'Sho
# for Titanic Hydra: +2% alive in the mix, -6% to -7% against every full team)
ok = [r for r in R if "dmg" in r and r["dmg"][0] >= GAIN[r.get("tier", "clear")] and r["alive"][0] >= -2 and min(r["dmg"][1:]) > -2
      and (r.get("tier", "clear") == "clear" or min(r["alive"][1:]) >= -2) and r["f"] % 10000 not in ALLY | UNSTACKED and (pick(r["champ"], r["l"]) >= MIN_PICK or (pick(r["champ"], r["l"]) >= LOW_PICK and r.get("z", 0) >= 1.96))]
best = {}
for r in ok:
    k = (r["champ"], r["f"])
    # a clear real lead first, then the bigger simulator gain (Nico 2026-12-04: the simulator is objective, real games
    # guide; the biggest real lead had put Akali's Cryptbloom, +10% simulated, over Void Staff, +15%)
    rank = lambda x: (x.get("tier", "clear") == "clear", x["dmg"][0])
    if k not in best or rank(r) > rank(best[k]):
        best[k] = r
seen, final = set(), []
for r in sorted(best.values(), key=lambda r: (r.get("tier", "clear") != "clear", -r["dmg"][0])):
    if (r["champ"], r["l"]) in seen:
        continue
    seen.add((r["champ"], r["l"]))
    final.append(r)
ids = IDS
path = "web/src/data/card-slot-swaps.json"
out = {"about": json.load(open(path))["about"], "champions": {}}
for r in sorted(final, key=lambda r: r["champ"]):
    out["champions"].setdefault(str(ids[r["champ"]]), {})[str(r["f"] % 10000)] = r["l"] % 10000
json.dump(out, open(path, "w"), indent=0)
print(len(final), "slots on", len(out["champions"]), "champions")
