"""Sword of Blossoming Dawn's Peppermint heals the most wounded allied champion near you on-hit. In a 5v5 that is a real
teammate: heal_shield_allies must be above 0 (it was 0 when the heal only counted outside the team engine)."""
from __future__ import annotations


def test_peppermint_heals_teammates_in_5v5(run_json):
    out = run_json("mayhem_sim", ["--champ", "Yunara", "--items", "berserkers,blossoming_dawn,runaans,statikk,rageblade,infinity_edge",
                                  "--allies", "Ornn,Jinx,Garen,Sona", "--team", "Maokai,Morgana,Jhin,Yasuo,Soraka", "--team5",
                                  "--trials", "200", "--seed", "7", "--json"])
    s = out["members"][0]["summary"]
    assert s["heal_shield_allies"] > 0, s
