"""True-damage augments checked against the archive (holders' true-damage share over the same champions without
the augment) and the game text, 2026-12-05."""
from __future__ import annotations

from sim_paths import DATA_DIR, load_json


def _aug(key):
    d = load_json(DATA_DIR / "augments.json")
    return (d.get("augments") or d)[key]["effects"]


def test_magic_missile_each_missile_up_to_one_percent_per_enemy():
    """Game text: 3 missiles at each enemy hit, each up to 1% max Health true damage. The 6 s cooldown is each
    enemy's own: holders deal +9.9 points more true damage than the same champions without it (both archive halves
    +9.6 / +10.1); a shared cooldown gives the simulator +5.4, one per enemy +9.4."""
    e = _aug("magic_missile")
    assert e["missile_count"] == 3 and e["missile_max_hp"] == 0.01 and e["missile_per_target"] == 1


def test_its_killing_time_detonates_stored_damage_as_true():
    """Game text: after your ultimate, store 40% of the damage you deal to each enemy and detonate it after 5 s
    (8 s cooldown); the League wiki says the detonation is true damage. An enemy that dies first loses its store.
    Holders' true share is +4.6 points over the same champions without it; the simulator gave -0.7 with the store
    as a plain damage amp, +2.5 with the detonation (dealing it as it built gave +7.1)."""
    e = _aug("its_killing_time")
    assert e["r_window_true"] == 1 and e["r_window_amp"] == 0.4 and e["r_window"] == 5
