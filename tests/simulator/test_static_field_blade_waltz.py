"""Blitzcrank's Static Field passive and the Blade Waltz augment (Nico's 2026-12-09 Katarina game: an enemy AP
Blitzcrank with Blade Waltz, Statikk Shiv and Jeweled Gauntlet "procced R passive for each hit")."""
from __future__ import annotations

from sim_paths import DATA_DIR, load_json

ITEMS = "statikk,rabadons,malignance,stormsurge,shadowflame,void_staff"


def _blitz():
    return next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Blitzcrank")


def test_static_field_passive_stacks_while_r_is_ready():
    """League wiki: while Static Field is not on cooldown, basic attacks apply a stack on-hit; one stack is consumed
    every second (game file ZapCountdown 1) for R's PassiveDamage (50-150 + 30-50% AP + 2% max mana) as spell
    damage. On-hit effects applied again (Blade Waltz, Statikk Shiv's chain lightning) add stacks."""
    p = _blitz()["passives"]
    assert len(p) == 1
    p = p[0]
    assert p["trigger"] == "attack" and p["ready_slot"] == "R" and p["stack_tick"] == 1.0
    assert p["ability_damage"] and p["onhit_effect"]
    (h,) = p["hits"]
    assert h["calc"] == "PassiveDamage" and h["type"] == "magic"
    assert h["scaling"]["ap"] == 0.5 and h["scaling"]["bonus_mana"] == 0.02 and h["scaling"]["const"] > 150
    # The R cast itself still deals only the active pulse.
    r = next(a for a in _blitz()["abilities"] if a["slot"] == "R")
    assert all(h["scaling"].get("ap", 0) == 0 for h in r["hits"] if h["calc"] == "PassiveDamage")


def test_blade_waltz_is_a_summoner_spell_of_blinks():
    """Game file: TotalHits 8, Damage 30-150 by level + 10% bonus AD + 6% AP, cooldown 76.5 s (45 s after the Mayhem
    aura's 70 summoner spell haste, as the wiki says), cast range 600. Wiki: damage capped at 6 blinks' worth,
    on-hit at 50% on each blink."""
    a = load_json(DATA_DIR / "augments.json")
    e = (a.get("augments") or a)["blade_waltz"]["effects"]
    assert e["waltz_hits"] == 8 and e["waltz_cap"] == 6 and e["waltz_onhit"] == 0.5 and e["waltz_range"] == 600
    assert e["trig_cd"] == 76.5 and e["trig_type"] == 0
    assert e["trig_flat_l1"] == 30 and e["trig_flat_l18"] == 150 and e["trig_bonus_ad"] == 0.1 and e["trig_ap"] == 0.06


def test_blade_waltz_adds_damage(run_json):
    def dps(augs):
        out = run_json("mayhem_sim", ["--champ", "Blitzcrank", "--items", ITEMS, "--augs", augs,
                                      "--trials", "300", "--seed", "1", "--json"])
        return out["builds"][0]["summary"]["mean_dps"]

    without = dps("shrink_engine,jeweled_gauntlet,endless_decimation,shrink_ray")
    with_waltz = dps("shrink_engine,jeweled_gauntlet,endless_decimation,blade_waltz")
    assert with_waltz > without, (with_waltz, without)
