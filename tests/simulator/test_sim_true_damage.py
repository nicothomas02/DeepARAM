"""True-damage augments checked against the archive (holders' true-damage share over the same champions without
the augment) and the game text, 2026-12-05."""
from __future__ import annotations

from sim_paths import DATA_DIR, load_json


def _aug(key):
    d = load_json(DATA_DIR / "augments.json")
    return (d.get("augments") or d)[key]["effects"]


def test_magic_missile_by_distance_once_per_ability_at_each_enemy():
    """Game file: 3 missiles at each enemy hit, each 0.334% max Health true damage (MaxHealthDamagePerMissile) rising
    to 1% (MaxHealthDamageTooltip) by distance flown, full at 1000 units (MaxRangeThreshold). The 6 s cooldown (wiki
    "once every 6 seconds from the same cast") is read as each ability's own at each enemy, which past games fit
    better than once per cast. Holders deal +9.9 points more true damage than the same champions without it."""
    e = _aug("magic_missile")
    assert e["missile_count"] == 3 and e["missile_max_hp"] == 0.01 and e["missile_per_cast"] == 2
    assert e["missile_min_hp"] == 0.00334 and e["missile_range"] == 1000
    assert "missile_per_target" not in e


def test_its_killing_time_detonates_stored_damage_as_true():
    """Game text: after your ultimate, store 40% of the damage you deal to each enemy and detonate it after 5 s
    (8 s cooldown); the League wiki says the detonation is true damage. An enemy that dies first loses its store.
    Holders' true share is +4.6 points over the same champions without it; the simulator gave -0.7 with the store
    as a plain damage amp, +2.5 with the detonation (dealing it as it built gave +7.1)."""
    e = _aug("its_killing_time")
    assert e["r_window_true"] == 1 and e["r_window_amp"] == 0.4 and e["r_window"] == 5


def test_snowball_augments_feed_mark():
    """Game text (16.23 kiwi bin): Snowday +100 Snowball haste and 100% more damage; Pinball +50 haste and 100-500
    true damage by level; Biggest Snowball Ever +100 haste and 200-350 (+60% AP, +100% bonus AD) damage, tagged
    magic. Holders all have Mark (the first two need it, Biggest Snowball Ever gives one). Pinball's bounces stay at
    0: the simulator's shortfall on holders (about 4 of the real 11 points of true share) is shared by Snowday, which
    has none, so it is Mark landing less often, not bounces."""
    s, p, b = _aug("snowday"), _aug("pinball"), _aug("biggest_snowball_ever")
    assert s["mark_given"] == p["mark_given"] == b["mark_given"] == 1
    assert s["mark_ah"] == 100 and s["mark_amp"] == 1
    assert p["mark_ah"] == 50 and p["mark_true_flat_l1"] == 100 and p["mark_true_flat_l18"] == 500
    assert p["mark_bounces"] == 0 and p["mark_bounce_amp"] == 0.2 and p["mark_bounce_cdr"] == 0.3
    assert b["mark_ah"] == 100 and b["mark_extra_type"] == 1 and b["mark_extra_ap"] == 0.6
