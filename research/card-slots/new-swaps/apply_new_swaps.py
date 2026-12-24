"""Adds the new card slot swaps (research/card-slots/new-swaps/new-swaps.json, Nico 2026-12-24 card "Add the 79 new card
item swaps that pass your rules?": "Add all 79") to web/src/data/card-slot-swaps.json, the way slot_swaps_rare.py writes
them (card item id -> replacement id, only where the card item has no swap yet).

The list comes from narrow.py in this folder: every card item tested against every legendary the champion's own players
buy in 1%+ of its games through recheck_swaps.py's gates (hidden-issues round5 addcheck.py, 330 candidates), then
the generator's own gates (slot_swaps_rare.py: one slot per replacement, role/limit against the card with its swaps,
damage type, crit fit, support-only, unstacked card items), then who/when on the owner archive without the owner's
own rows (the champion's own buy slot, the augment and enemy screens keyed by measured style); plus one hand-over
(Master Yi Essence Reaver for BotRK). 78 + 1 on 67 champions; README.md has the counts and the archive before/after.
After this, research/card-slots/recheck_swaps.py re-checks them with every other swap (weekly in fill.yml).

    python3 research/card-slots/new-swaps/apply_new_swaps.py
"""
import json, os
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
P = os.path.join(R, "web", "src", "data", "card-slot-swaps.json")
cur = json.load(open(P))
new = json.load(open(os.path.join(os.path.dirname(__file__), "new-swaps.json")))["champions"]
added = 0
for cid, m in new.items():
    have = cur["champions"].setdefault(cid, {})
    for f, l in m.items():
        if f in have: continue
        have[f] = l; added += 1
NOTE = (" Since 2026-12-24 (Nico's card 'Add the 79 new card item swaps that pass your rules?', research/card-slots/new-swaps/):"
        " every card item against every legendary its champion's players buy in 1%+ of games, through the same real-data gates,"
        " the generator's own gates and a who/when check on the owner archive without his own rows.")
about = cur["about"]
if " Since 2026-12-24" not in about:
    i = about.find(" Re-checked weekly since")
    cur["about"] = (about[:i] + NOTE + about[i:]) if i >= 0 else about + NOTE
with open(P, "w") as fh: json.dump(cur, fh, indent=0)
print(f"added {added}; now {sum(len(m) for m in cur['champions'].values())} slots on {len(cur['champions'])} champions")
