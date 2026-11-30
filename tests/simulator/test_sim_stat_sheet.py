"""The Simulator's stat sheet (mayhem_sim --sheet / --sheets) and the stat conversions real games confirmed.

The sheet is named as Live Client Data's championStats, so in-game readings compare one to one
(simulator/tools/stat_check.py). The conversion tests lock formulas whose sheet matched the game's own per-minute
stats in Nico's archive (medians within 0.5%, stat-check-archive.md, 2026-11-30); each is in
verified_interactions.json with source "game". Open orderings (Rabadon's before escAPADe: rule
ap_amp_before_conversion, off) are not locked here until games settle them.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from sim_paths import SIM_DIR


def _sheet(run_sim, champ, items="", augs="", level=18):
    args = ["--champ", champ, "--items", items, "--augs", augs, "--set", f"level={level}", "--sheet"]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["sheet"]


def test_sheet_has_live_client_names(run_sim):
    s = _sheet(run_sim, "Ahri", "shadowflame")
    for k in ("attackDamage", "abilityPower", "attackSpeed", "critChance", "critDamage", "maxHealth", "armor",
              "magicResist", "abilityHaste", "physicalLethality", "magicPenetrationFlat", "moveSpeed"):
        assert k in s
    assert s["abilityPower"] == pytest.approx(110) and s["magicPenetrationFlat"] == pytest.approx(15)
    assert s["level"] == 18 and _sheet(run_sim, "Ahri", level=6)["level"] == 6


def test_sheets_answers_one_line_per_request(sim_bins):
    lines = ('{"champ": "Ahri", "level": 9, "items": ["shadowflame"], "augs": []}\n{"champ": "Nobody"}\n'
             '{"champ": "Garen", "items": ["bf_sword"], "augs": ["blunt_force"]}\n')
    out = subprocess.run([str(sim_bins["mayhem_sim"]), "--sheets", "-"], input=lines, capture_output=True, text=True,
                         cwd=SIM_DIR, timeout=120, check=True).stdout.splitlines()
    assert len(out) == 3
    assert json.loads(out[0])["level"] == 9 and "error" in json.loads(out[1]) and "attackDamage" in json.loads(out[2])


def test_escapade_turns_all_ap_into_ad(run_sim):
    """escAPADe: AP becomes bonus AD at 1 per 1.66 AP, then total AD x1.15. In real games the sheet's AD sits +0.06%
    from the game's (median of 1,439 readings) and AP reads 0."""
    plain = _sheet(run_sim, "Ahri", "shadowflame")
    esc = _sheet(run_sim, "Ahri", "shadowflame", "escapade")
    assert esc["abilityPower"] == 0
    assert esc["attackDamage"] == pytest.approx((plain["attackDamage"] + 0.6 * plain["abilityPower"]) * 1.15, rel=1e-3)


def test_adapt_leaves_attack_damage_at_base(run_sim):
    """ADAPt: all bonus AD becomes AP (1 per 0.6 AD), then AP x1.15. Real games: AD +0.43% (1,955 readings), AP 0.00%."""
    base = _sheet(run_sim, "Garen")["attackDamage"]
    bonus = _sheet(run_sim, "Garen", "bf_sword,eclipse")["bonusAttackDamage"]
    s = _sheet(run_sim, "Garen", "bf_sword,eclipse", "adapt")
    assert s["bonusAttackDamage"] == 0 and s["attackDamage"] == pytest.approx(base)
    assert s["abilityPower"] == pytest.approx(bonus / 0.6 * 1.15, rel=1e-3)


def test_blunt_force_adds_a_fifth_of_attack_damage(run_sim):
    """Blunt Force: total AD x1.2. Real games: the sheet's AD +0.04% from the game's (2,418 readings)."""
    plain = _sheet(run_sim, "Garen", "bf_sword")["attackDamage"]
    assert _sheet(run_sim, "Garen", "bf_sword", "blunt_force")["attackDamage"] == pytest.approx(plain * 1.2, rel=1e-3)


def test_rabadons_amplifies_all_ability_power(run_sim):
    """Rabadon's: total AP x1.3. Real games: the sheet's AP 0.00% from the game's (8,679 readings)."""
    rod = _sheet(run_sim, "Ahri", "shadowflame")["abilityPower"]
    cap = _sheet(run_sim, "Ahri", "rabadons")["abilityPower"]
    both = _sheet(run_sim, "Ahri", "shadowflame,rabadons")["abilityPower"]
    assert both == pytest.approx((rod + cap / 1.3) * 1.3, rel=1e-3)


def test_ultra_hydra_lets_hydras_stack(run_sim):
    """Ultra Hydra (wiki): Tiamat, Profane, Ravenous and Titanic Hydra can be held together, each with its own Cleave
    and active. Real Mayhem inventories hold such pairs; without the augment they stay one per build."""
    s = _sheet(run_sim, "Darius", "profane_hydra,ravenous,tiamat", "ultra_hydra")
    assert s["attackDamage"] == pytest.approx(_sheet(run_sim, "Darius")["attackDamage"] + 55 + 65 + 25, abs=40)
    p = run_sim("mayhem_sim", ["--champ", "Darius", "--items", "profane_hydra,ravenous", "--sheet"])
    assert p.returncode != 0 and "can't be bought together" in p.stderr
