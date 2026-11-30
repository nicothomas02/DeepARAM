"""The ability sweep (simulator/tools/ability_sweep.py): what it flags in a tooltip against the model. Offline:
only the comparison on hand-written tooltips."""
from __future__ import annotations

import importlib.util

from sim_paths import SIM_DIR

spec = importlib.util.spec_from_file_location("ability_sweep", SIM_DIR / "tools" / "ability_sweep.py")
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)

VIEGO_E = ("Viego sends forth a spectre to haunt the first terrain hit, surrounding it with Mist for @MistDuration@ "
           "seconds. Viego gains Camouflage , @TotalMoveSpeed@ Move Speed , and @AttackSpeed*100@% Attack Speed while "
           "inside the Mist.")


def kinds(body, ab, kit=None):
    return sorted({k for k, _ in sw.check_ability("X", "E", body, None, ab, kit)})


def test_flags_what_the_model_leaves_out():
    old = {"buff": {"duration": 8, "as": 0.5}, "geometry": {}}
    assert kinds(VIEGO_E, old) == ["stealth", "steroid", "terrain"]
    new = {"buff": {"duration": 8, "as": 0.5, "ms_pct": 0.35}, "geometry": {}, "to_terrain": True}
    assert kinds(VIEGO_E, new) == ["stealth"]


def test_enemy_debuffs_and_ally_buffs_are_not_self_steroids():
    slow = "Deals damage and the target loses @Shred*100@% Armor ."
    assert "steroid" not in kinds(slow, {"geometry": {}})
    ally = "Allies inside gain @Haste@% Move Speed for 2 seconds."
    assert kinds(ally, {"geometry": {}}) == ["ally"]


def test_crowd_control_and_missing_slots():
    stun = "Deals <magicDamage>@Dmg@ magic damage</magicDamage> and Stuns the first enemy hit."
    assert kinds(stun, {"geometry": {}, "cc": {"type": "slow"}}) == ["cc"]
    assert kinds(stun, {"geometry": {}, "cc": {"type": "stun"}}) == []
    assert kinds("Knocks Back enemies hit.", {"geometry": {}, "cc": {"type": "knockup"}}) == []
    assert kinds(stun, None) == ["missing"]
