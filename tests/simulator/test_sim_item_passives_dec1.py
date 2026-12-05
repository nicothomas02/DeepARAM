"""Item passives and ability buffs added 2026-12-01 ("fix the last ability leads and the missing item passives"):
the numbers come from the game files (item bin, spell values), and each changes the fight the way the game does."""
from __future__ import annotations

import json

import pytest

from sim_paths import SIM_DIR

ITEMS = {k: v for k, v in json.loads((SIM_DIR / "data" / "items.json").read_text())["items"].items()}
CHAMPS = {c["id"]: c for c in json.loads((SIM_DIR / "data" / "champions.json").read_text())["champions"]}


def effects(key):
    return ITEMS[key]["effects"]


def ability(champ, slot):
    return next(a for a in CHAMPS[champ]["abilities"] if a["slot"] == slot)


def test_item_numbers_come_from_the_bin():
    assert effects("randuins")["crit_taken_cut"] == pytest.approx(0.3)      # PercentCritDamageReduction
    assert effects("randuins")["active_slow"] == pytest.approx(0.7)         # SlowAmount
    assert effects("frozen_heart")["aura_as_slow"] == pytest.approx(0.2)    # ASPDSlow (negative in the bin)
    rod = effects("rod_of_ages")
    assert (rod["timed_every"], rod["timed_max"], rod["timed_ap"]) == (40, 10, 3)
    assert effects("bloodthirster")["overheal_shield_b18"] == pytest.approx(315)  # OvershieldCalc at 18
    assert effects("seryldas")["low_hp_slow_below"] == pytest.approx(0.5)   # SlowThreshold


def test_self_buffs_read_from_spell_values():
    assert ability("Tristana", "Q")["buff"] == {"duration": 7.0, "as": 1.2}
    assert ability("MasterYi", "R")["buff"]["as"] == pytest.approx(0.65)
    assert ability("Garen", "W")["buff"]["damage_reduction"] == pytest.approx(0.41, abs=0.05)
    assert ability("Jax", "E")["buff"]["dodge_attacks"] == 1
    assert ability("Malphite", "E")["debuff"]["attack_speed_cut"] == pytest.approx(0.5, abs=0.2)


def _summary(run_json, champ, items, extra=()):
    args = ["--champ", champ, "--items", items, "--trials", "300", "--seed", "11", "--json", *extra]
    return run_json("mayhem_sim", args)["builds"][0]["summary"]


def test_bloodthirster_turns_overheal_into_a_shield(run_json):
    with_bt = _summary(run_json, "Jinx", "berserkers,bloodthirster,infinity_edge")
    without = _summary(run_json, "Jinx", "berserkers,infinity_edge")
    assert with_bt["shielding"] > without["shielding"]

