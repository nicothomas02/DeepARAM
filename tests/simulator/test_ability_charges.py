"""Abilities that store charges (the game's mMaxAmmo with a recharge longer than the cooldown): Bard's W, Teemo's R,
Caitlyn's W, Amumu's Q, Vi's E and others. Nico 2026-12-10: Bard's W "has multiple charges to allow multiple
strikes in succession". A fight starts with every charge stored; the next one is up after the spell's own cooldown,
and each spent charge comes back after the recharge time.
"""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"


def _ability(champ, slot):
    for c in json.loads((DATA / "champions.json").read_text())["champions"]:
        if c.get("id") == champ or c.get("name") == champ:
            for a in c["abilities"]:
                if a["slot"] == slot:
                    return a
    raise KeyError(champ)


def test_charges_come_from_the_spell_data():
    assert _ability("Bard", "W")["ammo"] == 2
    assert _ability("Teemo", "R")["ammo"] >= 3
    # Kits that already count their charges keep one (Corki's R missiles, Azir's soldiers)
    assert _ability("Azir", "W").get("ammo", 1) == 1


def test_kit_shows_charges(run_sim):
    assert "5 charges" in run_sim("mayhem_sim", ["--kit", "Teemo"], check=True).stdout


def test_stored_charges_raise_early_damage(run_json):
    # Teemo throws his stored shrooms in the fight: more R damage than one cast per recharge
    out = run_json("mayhem_sim", ["--champ", "Teemo", "--team5", "--allies", "Ezreal,Garen,Lux,Sona",
                                  "--team", "Annie,Darius,Malphite,Janna,Jinx", "--trials", "800", "--seed", "3",
                                  "--json"])
    by_source = out["members"][0]["summary"]["share_by_source"]
    assert by_source["R"] > 0.18  # 0.09 with one cast per recharge
