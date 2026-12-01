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


def test_reviewed_leads_name_real_champions_and_slots():
    """Every reviewed lead must point at a champion and slot the Simulator has, with a reason, so a renamed or
    removed one is noticed instead of silently hiding nothing."""
    import json
    reviewed = json.loads((SIM_DIR / "data" / "ability_sweep_reviewed.json").read_text())["reviewed"]
    champs = {c["id"] for c in json.loads((SIM_DIR / "data" / "champions.json").read_text())["champions"]}
    kinds_ok = {"steroid", "stealth", "cc", "heal", "move", "terrain", "missing", "ally", "cooldown", "reduction"}
    for key, why in reviewed.items():
        champ, slot, kind = key.split(":")
        assert champ in champs, key
        assert slot in ("P", "Q", "W", "E", "R"), key
        assert kind in kinds_ok, key
        assert len(why) > 15, key


def test_gaining_phrasing_is_a_self_buff():
    """'goes full-auto, gaining X% Attack Speed' hid Tristana Q, Master Yi R and 15 more until 2026-12-01."""
    trist = "Tristana goes full-auto, gaining @AttackSpeedMod*100@% Attack Speed for @BuffDuration@ seconds."
    assert kinds(trist, {"geometry": {}}) == ["steroid"]
    assert kinds(trist, {"geometry": {}, "buff": {"duration": 7, "as": 1.2}}) == []


def test_damage_reduction_and_dodges_on_self():
    garen = "Garen braces himself, gaining @DRPercent*100@% Damage Reduction for @DRDuration@ seconds."
    assert "reduction" in kinds(garen, {"geometry": {}})
    assert "reduction" not in kinds(garen, {"geometry": {}, "buff": {"duration": 4, "damage_reduction": 0.41}})
    jax = "Jax enters a defensive stance for @DodgeDuration@ seconds, dodging all incoming basic attacks."
    assert "reduction" in kinds(jax, {"geometry": {}})
    assert "reduction" not in kinds(jax, {"geometry": {}, "buff": {"duration": 2, "dodge_attacks": 1}})
    # A per-type reduction answers it too (Galio W, Irelia W).
    assert "reduction" not in kinds(garen, {"geometry": {}, "buff": {"duration": 1, "phys_reduction_ap": 0.001}})


def test_simulated_buff_keys_are_ones_the_simulator_reads():
    """Every buff key in champions.json is one the C++ simulator reads (src/champ.cpp), so a typo can't hide a
    fix the sweep then counts as answered."""
    import json
    import re
    src = (SIM_DIR / "src" / "champ.cpp").read_text()
    read = set(re.findall(r'(?:b|buffStats|a\.buffStats)\["?([a-z_]+)"?\]', src)) | set(
        re.findall(r'buffStat\(a, "([a-z_]+)"\)', src)) | set(re.findall(r'get\([a-z.>-]*buffStats, "([a-z_]+)"\)', src))
    ratio = ("_ap", "_ad", "_bonus_ad", "_bonus_hp", "_bonus_armor", "_bonus_mr", "_hp", "_lethality")
    champs = json.loads((SIM_DIR / "data" / "champions.json").read_text())["champions"]
    bad = []
    for c in champs:
        for a in c["abilities"]:
            for k in (a.get("buff") or {}):
                base = next((k[: -len(r)] for r in ratio if k.endswith(r) and k[: -len(r)] in read), k)
                if base not in read:
                    bad.append(f"{c['id']} {a['slot']} {k}")
    assert not bad, bad
