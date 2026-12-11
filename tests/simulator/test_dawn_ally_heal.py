"""Ally heals from items reach real teammates in a 5v5. Sword of Blossoming Dawn's Peppermint heals the most wounded allied
champion on-hit (at any range: the item bin's missile castRange is 25000). In a 5v5 that is a real
teammate: heal_shield_allies must be above 0 (it was 0 when the heal only counted outside the team engine)."""
from __future__ import annotations


def test_peppermint_heals_teammates_in_5v5(run_json):
    out = run_json("mayhem_sim", ["--champ", "Yunara", "--items", "berserkers,blossoming_dawn,runaans,statikk,rageblade,infinity_edge",
                                  "--allies", "Ornn,Jinx,Garen,Sona", "--team", "Maokai,Morgana,Jhin,Yasuo,Soraka", "--team5",
                                  "--trials", "200", "--seed", "7", "--json"])
    s = out["members"][0]["summary"]
    assert s["heal_shield_allies"] > 0, s


def test_cryptbloom_nova_heals_teammates_in_5v5(run_json):
    """Cryptbloom's Life From Death nova heals you and allied champions near where the enemy fell (League wiki; radius
    1175 from the item bin's 3137_Heal_Missile). Brand has no ally heals or shields of his own, so every bit of
    heal_shield_allies here is the nova's."""
    out = run_json("mayhem_sim", ["--champ", "Brand", "--items", "ludens,liandrys,rabadons,cryptbloom",
                                  "--allies", "Ornn,Jinx,Garen,Sona", "--team", "Maokai,Morgana,Jhin,Yasuo,Soraka", "--team5",
                                  "--set", "level=16", "--trials", "200", "--seed", "7", "--json"])
    s = out["members"][0]["summary"]
    assert s["heal_shield_allies"] > 0, s
