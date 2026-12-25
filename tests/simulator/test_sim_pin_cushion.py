"""Pin Cushion (asked from Nico's 2026-12-03 Ashe game).

The augment is Augment_Overkill in the game files (AugmentPlatformId 2135): attacks during the upgraded ability plant
Nails, which go off when its duration ends (or early if they would kill) for 20 to 60 physical damage each by level,
and give 10 move speed per Nail for 3 s. The upgraded ability is the one the game tags Trait_AttackBuff_Duration:
every champion Pin Cushion has been picked on has one."""
from __future__ import annotations

import json

import pytest

from sim_paths import DATA_DIR, load_json

CHAMPS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
AUGS = load_json(DATA_DIR / "augments.json")["augments"]
POOLS = load_json(DATA_DIR / "augment_pools.json")["pools"]


def test_pin_cushion_values_from_the_game_files():
    fx = AUGS["pin_cushion"]["effects"]
    assert fx["nail_dmg_l1"] == 20 and fx["nail_dmg_l18"] == 60
    assert fx["nail_ms"] == 10 and fx["nail_ms_duration"] == 3


def test_every_champion_offered_pin_cushion_has_an_attack_buff_ability():
    by_key = {str(c["champion_id"]): c for c in CHAMPS.values()}
    offered = [by_key[k] for k, pool in POOLS.items() if "pin_cushion" in pool and k in by_key]
    assert len(offered) >= 20
    missing = [c["id"] for c in offered if not any(a.get("attack_buff_duration") for a in c["abilities"])]
    assert not missing, missing
    ashe_q = next(a for a in CHAMPS["Ashe"]["abilities"] if a["slot"] == "Q")
    assert ashe_q.get("attack_buff_duration")


def _damage(run_sim, champ, augs):
    # Allies' damage off: enemies finished early take their Nails with them, which blurs the Nail damage measured here.
    args = ["--champ", champ, "--items", "", "--set", "level=18,ally_damage=0", "--trials", "20", "--json"]
    if augs:
        args += ["--augs", augs]
    out = run_sim("mayhem_sim", args, check=True)
    return json.loads(out.stdout)["builds"][0]["summary"]["damage_per_fight"]


@pytest.mark.parametrize("champ", ["Ashe", "Tristana", "KogMaw"])
def test_nails_add_damage_on_the_attack_buff_ability(run_sim, champ):
    """Ashe Q is a modelled buff, Tristana Q is kept only for the Nails, Kog'Maw W is always-on on-hit damage whose
    window opens on its cooldown: all three gain damage."""
    assert _damage(run_sim, champ, "pin_cushion") > _damage(run_sim, champ, "") * 1.05


def test_no_effect_without_an_attack_buff_ability(run_sim):
    assert not any(a.get("attack_buff_duration") for a in CHAMPS["Lux"]["abilities"])
    assert _damage(run_sim, "Lux", "pin_cushion") == pytest.approx(_damage(run_sim, "Lux", ""))


def test_a_nail_per_projectile_of_a_multi_shot_attack_buff():
    """Nico in game 2026-12-24: Ashe's Q flurry plants a Nail per arrow (5), and Zeri's Overcharged Burst Fire one per
    round (3, wiki): the attack buff carries how many projectiles each attack fires."""
    buff = lambda champ, slot: next(a for a in CHAMPS[champ]["abilities"] if a["slot"] == slot)["buff"]
    assert buff("Ashe", "Q")["shots"] == 5
    assert buff("Zeri", "R")["shots"] == 3


def test_ashe_nails_count_every_arrow(run_sim):
    """With 5 Nails an attack in Ranger's Focus, Pin Cushion is worth several times the one-Nail-an-attack gain."""
    base, pin = _damage(run_sim, "Ashe", ""), _damage(run_sim, "Ashe", "pin_cushion")
    assert pin > base * 1.4  # one Nail an attack gave about 1.13
