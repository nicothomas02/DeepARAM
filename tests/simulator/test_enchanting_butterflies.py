"""Enchanting Butterflies (3163). Client text: "After collecting 7 Butterflies, damaging an enemy champion fires all of
them". They are kept between fights, so a fight starts with what was left over (0-6, even odds assumed). Starting
every fight at 0, an enchanter rarely gathered 7 in one 5v5 fight and the augment was worth about 0 on 9 of 10
enchanters (real lift over the champion's average augment: +2 to +7)."""
from __future__ import annotations

ARGS = ["--allies", "Ezreal,Garen,Lux,Darius", "--team5", "--trials", "1000", "--seed", "1", "--json"]


def test_butterflies_fire_in_a_5v5(run_json):
    base = run_json("mayhem_sim", ["--champ", "Milio", *ARGS])["members"][0]
    items, augs = base["build"]["items"], [a for a in base["build"]["augments"] if a != "enchanting_butterflies"][:3]

    def item_share(extra):
        out = run_json("mayhem_sim", ["--champ", "Milio", "--items", ",".join(items), "--augs", ",".join(augs + extra), *ARGS])
        return out["members"][0]["summary"]["share_by_source"]["Items and augments"]

    without, with_bf = item_share([]), item_share(["enchanting_butterflies"])
    assert with_bf > without + 0.05, (with_bf, without)
