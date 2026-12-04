"""Simulator gap audit (Nico 2026-12-04, after on-hits missed Runaan's bolts): mechanics the simulator lacked.

- Cooldowns between fights: item actives and item/augment cooldowns are back at a fight's start only as often as real
  Mayhem fights leave them back (research/fight-sizes/fight_gaps.py on 1,292 archived games).
- Point-and-click spells (the game's targeter is none or Target) follow their target, who can't sidestep them.
- Passives that are strikes of their own apply on-hit and roll their own crit (League wiki kit data)."""
from __future__ import annotations

import json

from sim_paths import DATA_DIR, load_json

RULES = load_json(DATA_DIR / "mayhem_rules.json")
CHAMPS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}


def _summary(run_sim, champ, items, sets="", trials="200"):
    args = ["--champ", champ, "--items", items, "--set", "level=18" + ("," + sets if sets else ""), "--trials", trials,
            "--seed", "3", "--json"]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]


def test_ready_table_is_measured_and_falls_with_cooldown():
    tb = RULES["model"]["fight_ready_by_cooldown"]
    pts = sorted((float(k), v) for k, v in tb.items())
    assert all(b[1] <= a[1] for a, b in zip(pts, pts[1:])), "a longer cooldown can't be back more often"
    assert 0.35 < tb["90"] < 0.45 and 0.48 < tb["60"] < 0.56
    assert RULES["scenario"]["ready_from_cooldown"] == 1
    assert RULES["scenario"]["r_ready_from_cooldown"] == 0  # fails the archive check until attack uptime is calibrated


def test_long_item_cooldowns_are_not_up_every_fight(run_sim):
    """Hextech Rocketbelt (50 s) is back for about 59% of fights, so its share of the damage drops."""
    # mark=0: Mark's own readiness follows the same switch and would blur the item's.
    on = _summary(run_sim, "Lux", "rocketbelt", "ready_from_cooldown=1,mark=0")
    off = _summary(run_sim, "Lux", "rocketbelt", "ready_from_cooldown=0,mark=0")
    assert on["damage_per_fight"] < off["damage_per_fight"]


def test_ultimate_readiness_switch_keeps_the_old_extremes(run_sim):
    """r_ready_chance 0 still means no ultimate and 1 always, with the cooldown switch on or off."""
    for sw in ("0", "1"):
        never = _summary(run_sim, "Malphite", "", f"r_ready_from_cooldown={sw},r_ready_chance=0", "60")
        assert never["share_by_source"].get("R", 0) == 0
    always = _summary(run_sim, "Malphite", "", "r_ready_from_cooldown=1,r_ready_chance=1", "100")
    by_cd = _summary(run_sim, "Malphite", "", "r_ready_from_cooldown=1", "100")
    assert always["share_by_source"]["R"] > by_cd["share_by_source"]["R"] > 0


def test_point_and_click_area_spells_are_flagged_from_the_targeter():
    for cid, slot in [("Brand", "R"), ("Vayne", "E"), ("Tristana", "R"), ("LeeSin", "R"), ("Vi", "R")]:
        ab = next(a for a in CHAMPS[cid]["abilities"] if a["slot"] == slot)
        assert ab["targeting"] in ("", "Target") and ab["geometry"]["shape"] != "single", (cid, slot)


def test_point_and_click_spells_land_on_a_target_that_always_dodges(run_sim):
    """Tristana's Buster Shot is cast on the enemy: even when every enemy sidesteps skillshots it still lands."""
    s = _summary(run_sim, "Tristana", "", "dodge_chance=1")
    assert s["share_by_source"].get("R", 0) > 0.02


def test_passive_strikes_apply_on_hit_and_crit():
    rules = load_json(DATA_DIR / "passives.json")
    assert rules["MasterYi"][0]["onhit"] == 1.0 and rules["MasterYi"][0]["crits"]
    assert rules["Akshan"][0]["calcs"] == ["SecondAutoDamage"] and rules["Akshan"][0]["crits"]
    yi = CHAMPS["MasterYi"]["passives"][0]
    assert yi["onhit"] == 1.0 and yi["crits"]



def test_allies_damage_makes_assists_takedowns(run_sim):
    """Allies damage the enemies in your fight; one they finish within 3 s of your hit is your takedown, so
    Katarina's Voracity resets her abilities more often (default ally_damage 1, from the archive check)."""
    assert RULES["scenario"]["ally_damage"] == 1
    alone = _summary(run_sim, "Katarina", "nashors,rabadons,shadowflame", "team_size=5,ally_damage=0")
    with_team = _summary(run_sim, "Katarina", "nashors,rabadons,shadowflame", "team_size=5,ally_damage=1")
    assert with_team["damage_per_fight"] > alone["damage_per_fight"] * 1.05


def test_allies_damage_leaves_dummies_and_simple_mode_alone(run_sim):
    for sets in ("fixed_target=1", "realistic=0"):
        off = _summary(run_sim, "Jinx", "kraken,infinity_edge", sets + ",ally_damage=0", "40")
        on = _summary(run_sim, "Jinx", "kraken,infinity_edge", sets + ",ally_damage=1", "40")
        assert on["damage_per_fight"] == off["damage_per_fight"], sets
