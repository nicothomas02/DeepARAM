"""Passive shields that a champion's kit carries into each fight, checked against the game files, 2026-12-05."""
from __future__ import annotations

from sim_paths import DATA_DIR, load_json


def test_yasuo_flow_shield_from_game_file():
    """YasuoPassive ShieldValue: 125 at level 1 to 600 at 18; the shield lasts 1 s (League wiki). Flow is full when
    he walks into a fight, so the first champion damage sets it off (gate 28.15 -> 28.15, HOLDS)."""
    fx = load_json(DATA_DIR / "kit_passives.json")["Yasuo"]["effects"]
    assert fx["flow_shield_l1"] == 125 and fx["flow_shield_l18"] == 600 and fx["flow_shield_duration"] == 1


def test_yasuo_flow_shield_in_a_fight(run_sim):
    """With Flow, Yasuo shields more than without it in the same fight."""
    import json
    args = ["--champ", "Yasuo", "--items", "infinity_edge,shieldbow,bloodthirster", "--trials", "60", "--seed", "7", "--json"]
    out = run_sim("mayhem_sim", args, check=True)
    shielding = json.loads(out.stdout)["builds"][0]["summary"]["shielding"]
    assert shielding > 380  # 279 without Flow, about 446 with it (60 fights, seed 7)
