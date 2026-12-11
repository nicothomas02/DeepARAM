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


def test_escapade_converts_ap_from_health_too(run_sim):
    """escAPADe converts ALL ability power (augment text), so Riftmaker's AP from bonus Health becomes AD as well, with
    escAPADe's 15% more AD on it (the game converts the final AP stat; Rabadon's counts, rule ap_amp_before_conversion).
    Before 2026-12-06 that AP stayed AP (flagged from Nico's escAPADe list)."""
    plain = _sheet(run_sim, "Ekko", "riftmaker,warmogs")
    esc = _sheet(run_sim, "Ekko", "riftmaker,warmogs", "escapade")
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


def test_rabadons_applies_before_escapade_converts(run_sim):
    """Rabadon's 30% applies to AP before escAPADe turns it into AD (rule ap_amp_before_conversion). Real games: the
    sheet's AD went from -13.5% to +0.0% on the clean minutes (16 readings, 5 players, every one closer)."""
    rod = _sheet(run_sim, "Ahri", "rabadons")["abilityPower"]
    base = _sheet(run_sim, "Ahri", "", "escapade")["attackDamage"]
    esc = _sheet(run_sim, "Ahri", "rabadons", "escapade")
    assert esc["abilityPower"] == 0
    assert esc["attackDamage"] - base == pytest.approx(rod * 0.6 * 1.15, rel=1e-3)


def test_goliath_amplifies_total_attack_damage(run_sim):
    """Goliath's 15% Adaptive Force: AD builds get 15% of total AD (base included), AP builds 15% AP and no AD. Real
    games: AD-leading holders' AD -12.6% with bonus AD only, +0.2% with total AD (2,196 readings); AP-leading
    holders' AD exact without an AD boost (834), their AP exact (791)."""
    ad = _sheet(run_sim, "Garen", "bf_sword")["attackDamage"]
    assert _sheet(run_sim, "Garen", "bf_sword", "goliath")["attackDamage"] == pytest.approx(ad * 1.15, rel=1e-3)
    plain = _sheet(run_sim, "Ahri", "shadowflame")
    gol = _sheet(run_sim, "Ahri", "shadowflame", "goliath")
    assert gol["attackDamage"] == pytest.approx(plain["attackDamage"])
    assert gol["abilityPower"] == pytest.approx(plain["abilityPower"] * 1.15, rel=1e-3)


def test_wooglets_witchcap_has_no_stats_of_its_own(run_sim):
    """The Needlessly Large Rod Wooglet's Witchcap gives is an item in the build (and goes into Rabadon's): the augment
    adds no AP itself. Real games: its old +60 AP read 22-25% too high with Rabadon's or Zhonya's."""
    assert _sheet(run_sim, "Ahri", "rabadons", "wooglets_witchcap")["abilityPower"] == \
        pytest.approx(_sheet(run_sim, "Ahri", "rabadons")["abilityPower"])


def test_rod_of_ages_stacks_with_game_time(run_sim):
    """Rod of Ages: +3 AP, +10 Health, +30 mana per 40 s held, 10 stacks at most (item bin SecondsPerStack,
    MaxStacks, *PerStack). Real games' level at each minute (rules model.level_minutes) gives the fight's minute, and
    the first legendary lands at minute 4 (505 of 604 archived Rod builds)."""
    ap = {lvl: _sheet(run_sim, "Lux", "rod_of_ages", level=lvl)["abilityPower"] for lvl in (6, 9, 13, 18)}
    assert ap[6] == pytest.approx(45)          # minute 4: no stacks yet
    assert ap[9] == pytest.approx(45 + 3 * 4)  # minute 7: 3 minutes held = 4 stacks
    assert ap[13] == pytest.approx(45 + 30) and ap[18] == pytest.approx(45 + 30)  # full at 10


def test_ryze_arcane_mastery_mana_from_ap(run_json):
    # Arcane Mastery (wiki): maximum mana +10% per 100 AP. Sorcerer's + Rabadon's: 169 AP, 1490 mana -> 1490 x 1.169.
    plain = run_json("mayhem_sim", ["--champ", "Ryze", "--items", "sorcerers", "--sheet"])["sheet"]
    deathcap = run_json("mayhem_sim", ["--champ", "Ryze", "--items", "sorcerers,rabadons", "--sheet"])["sheet"]
    assert abs(deathcap["resourceMax"] - plain["resourceMax"] * (1 + 0.001 * deathcap["abilityPower"])) < 2
