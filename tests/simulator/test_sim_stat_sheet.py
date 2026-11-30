"""The Simulator's stat sheet (mayhem_sim --sheet / --sheets) and the stat conversions real games confirmed.

The sheet is named as Live Client Data's championStats, so in-game readings compare one to one
(simulator/tools/stat_check.py). The conversion tests hold what Nico's real games measured (per-minute stats of all
10 players, 1,257 games, aggregates in /mnt/project-files/research/conversion-checks.md, 2026-11-30); each one is in
verified_interactions.json with source "game". Open orderings (Rabadon's before escAPADe, ADAPt with Blunt Force)
are not locked here until games settle them.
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
    """Real games: AP reads 0 in 98% of 2,375 escAPADe holder-minutes, and each point of AP it took became
    0.64 +- 0.06 AD (the simulator: 1 per 1.66 AP, then x1.15 total AD = 0.69)."""
    plain = _sheet(run_sim, "Ahri", "shadowflame")
    esc = _sheet(run_sim, "Ahri", "shadowflame", "escapade")
    base = _sheet(run_sim, "Ahri", "", "escapade")
    assert esc["abilityPower"] == 0
    per_ap = (esc["attackDamage"] - base["attackDamage"]) / plain["abilityPower"]
    assert 0.64 - 2 * 0.06 <= per_ap <= 0.64 + 2 * 0.06, per_ap


def test_escapade_amplifies_attack_damage(run_sim):
    """Real games: escAPADe multiplies item AD by 1.18 +- 0.05 (the wiki: "increase your total attack damage by 15%")."""
    gain = _sheet(run_sim, "Garen", "bf_sword")["attackDamage"] - _sheet(run_sim, "Garen")["attackDamage"]
    esc = _sheet(run_sim, "Garen", "bf_sword", "escapade")["attackDamage"] - _sheet(run_sim, "Garen", "", "escapade")["attackDamage"]
    assert 1.18 - 2 * 0.05 <= esc / gain <= 1.18 + 2 * 0.05, esc / gain


def test_adapt_leaves_attack_damage_at_base(run_sim):
    """Real games: with ADAPt, AD reads 99.6% of base AD (median of 2,831 minutes, 350 players): all bonus AD goes."""
    base = _sheet(run_sim, "Garen")["attackDamage"]
    s = _sheet(run_sim, "Garen", "bf_sword,eclipse", "adapt")
    assert s["bonusAttackDamage"] == 0 and s["attackDamage"] == pytest.approx(base)
    assert s["abilityPower"] > 0


def test_blunt_force_adds_a_fifth_of_attack_damage(run_sim):
    """Real games: +22% +- 1.3% of base plus item AD (415 players without a converter); the simulator: +20%."""
    plain = _sheet(run_sim, "Garen", "bf_sword")["attackDamage"]
    blunt = _sheet(run_sim, "Garen", "bf_sword", "blunt_force")["attackDamage"]
    assert 0.22 - 2 * 0.013 <= blunt / plain - 1 <= 0.22 + 2 * 0.013, blunt / plain - 1
