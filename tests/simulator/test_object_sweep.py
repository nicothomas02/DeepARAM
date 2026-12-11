"""The item and augment sweep (simulator/tools/object_sweep.py) and the fixes it led to.

The sweep compares every item and Mayhem augment the Simulator models with the game files and the League wiki. Its
first run (2026-11-30, game files 16.23) found the Simulator's one-per-inventory groups were hand-written and short
(Lord Dominik's could sit beside Black Cleaver, Serylda's or Terminus; Archangel's beside Sterak's; Terminus beside Void
Staff; two Spellblade items...), and Titan's Resolve leveling every 10 stacks where the game says 7. The fixes read
both from the game files; these tests lock them. The sweep's own helpers are tested offline (no downloads in CI).
"""
from __future__ import annotations

import importlib.util
import sys

import pytest

from sim_paths import DATA_DIR, SIM_DIR, load_json

ITEMS = load_json(DATA_DIR / "items.json")["items"]
AUGS = load_json(DATA_DIR / "augments.json")["augments"]


def _sweep():
    sys.path.insert(0, str(SIM_DIR / "tools"))
    spec = importlib.util.spec_from_file_location("object_sweep", SIM_DIR / "tools" / "object_sweep.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _clash(run_sim, champ, items, augs=""):
    p = run_sim("mayhem_sim", ["--champ", champ, "--items", items, "--augs", augs, "--sheet"])
    return p.returncode != 0 and "can't be bought together" in p.stderr


def _same_group(a, b):
    return bool(set(ITEMS[a].get("groups", [])) & set(ITEMS[b].get("groups", [])))


@pytest.mark.parametrize("a,b", [
    ("lord_dominiks", "black_cleaver"), ("lord_dominiks", "seryldas"), ("mortal_reminder", "terminus"),
    ("terminus", "void_staff"), ("bloodletters", "void_staff"), ("archangels", "steraks"), ("trinity", "lich_bane"),
    ("essence_reaver", "dusk_and_dawn"), ("zhonyas", "wooglets"), ("rabadons", "wooglets"),
    ("hollow_radiance", "sunfire"), ("banshees", "edge_of_night"), ("profane_hydra", "stridebreaker"),
])
def test_item_limits_follow_the_item_bin(run_sim, a, b):
    """Two items of one item-bin group (mMaxGroupOwnable 1) can't be held together. In Nico's archive such pairs
    were bought by almost no one: Lord Dominik's + Black Cleaver 0 where 16.5 would be expected, Terminus + Void
    Staff 0 of 21.1, Archangel's + Sterak's 0 of 15.1, Lich Bane + Trinity 0 of 16.4."""
    assert _same_group(a, b)
    assert _clash(run_sim, "Darius", f"{a},{b}")


def test_items_outside_a_shared_group_still_go_together(run_sim):
    for a, b in (("lord_dominiks", "infinity_edge"), ("steraks", "black_cleaver"), ("void_staff", "rabadons"),
                 ("titanic", "steraks")):
        assert not _same_group(a, b) and not _clash(run_sim, "Darius", f"{a},{b}")


def test_groups_are_the_item_bins_and_cover_the_old_hand_groups():
    """Every group in items.json ties two or more Simulator items (the builder drops one-item groups), and the old
    hand-written groups (last_whisper, hydra, lifeline, blight, magical_opus) are each inside one bin group."""
    members = {}
    for k, v in ITEMS.items():
        for g in v.get("groups", []):
            members.setdefault(g, set()).add(k)
    assert all(len(m) > 1 for m in members.values())
    for old in ({"lord_dominiks", "mortal_reminder"}, {"ravenous", "titanic", "profane_hydra", "stridebreaker", "tiamat"},
                {"steraks", "maw", "shieldbow", "protoplasm", "hexdrinker", "seraphs"}, {"void_staff", "cryptbloom"},
                {"rabadons", "wooglets"}):
        assert any(old <= m for m in members.values()), old
    assert {"lord_dominiks", "black_cleaver", "seryldas", "terminus"} <= members["LastWhisper"]
    assert "archangels" in members["LifelineItems"]


def test_icathias_fall_lifts_the_immolate_limit(run_sim):
    """Icathia's Fall (wiki): Hollow Radiance and Sunfire Aegis 'in spite of the item limit imposed by Immolate'. In the
    archive 90 players bought both (7.4 expected), 84 of the 88 holders of this augment."""
    assert AUGS["icathias_fall"]["lifts_limit"] == ["hollow_radiance", "sunfire"]
    assert _clash(run_sim, "Ornn", "hollow_radiance,sunfire")
    assert not _clash(run_sim, "Ornn", "hollow_radiance,sunfire", "icathias_fall")
    assert _clash(run_sim, "Ornn", "hollow_radiance,bamis_cinder", "icathias_fall")  # Bami's isn't lifted


def test_titans_resolve_levels_every_seven_stacks():
    """kiwi.bin: Stacks_Max per level (7 until 26.23, 8 from 26.24), MaxLevel 2; wiki 'For every 7 stacks of
    Juggernauting'. Each stack carries one level's share of that level's Adaptive Force (25-75 by level), so the full
    stacks give the same top as before, sooner."""
    e = AUGS["titans_resolve"]["effects"]
    per = e["stack_max"] / 2
    assert per in (7, 8)
    assert e["stack_af_l1"] * per == pytest.approx(25, abs=0.01) and e["stack_af_l18"] * per == pytest.approx(75, abs=0.01)


def test_ethereal_weapon_reads_the_mayhem_cooldown_from_the_game_files():
    """Settled on main (2026-12-03): Mayhem's own spell (kiwi.bin Augment_ARAM_EtherealWeapon) holds Cooldown 1.5; the
    tooltip's and wiki's "1 second" is written-out text, not the value. The builder reads it, so a rebuild keeps it."""
    assert AUGS["ethereal_weapon"]["effects"]["trig_cd"] == 1.5


# ---------------------------------------------------------------- the sweep's helpers (offline)

def test_wiki_lua_reader():
    sw = _sweep()
    t = sw.Lua('{ ["A"] = { ["id"] = 3036, stats = {ad = 35, crit = .25}, list = {"x", "y"}, ok = true, '
               '-- comment\n note = [[long\ntext]], neg = -1.5 }, }').value()
    assert t["A"]["id"] == 3036 and t["A"]["stats"] == {"ad": 35, "crit": 0.25} and t["A"]["list"] == ["x", "y"]
    assert t["A"]["ok"] is True and t["A"]["note"] == "long\ntext" and t["A"]["neg"] == -1.5


def test_number_matching():
    sw = _sweep()
    assert sw.found(0.15, {15.0}) and sw.found(30, {0.3}) and not sw.found(0.2, {0.3, 25.0})
    assert {3.0, 2.0} <= sw.numbers("Every third attack applies on-hit effects twice")
    assert sw.is_code("trig_on", 8) and sw.is_code("stack_max", 999) and not sw.is_code("cleave_ad", 0.4)


def test_every_modeled_object_has_a_sweep_row(tmp_path):
    """The sweep runs over the committed data with the game files when they are cached (the builders' cache);
    CI has none, so this only runs where the builders ran."""
    sw = _sweep()
    import os
    cache = os.path.join(sw.CACHE, "kiwi.bin.json")
    if not os.path.exists(cache):
        pytest.skip("no cached game files (run tools/build_items.py and tools/build_augments.py first)")
    out = tmp_path / "sweep.json"
    sys.argv = ["object_sweep.py", "--json", str(out), "--out", str(tmp_path / "sweep.md")]
    sw.main()
    doc = load_json(out)
    keys = {(r["kind"], r["key"]) for r in doc["objects"]}
    assert all(("item", k) in keys for k in ITEMS) and all(("augment", k) in keys for k in AUGS)
    assert not [r["key"] for r in doc["objects"] for f in r["findings"] if f["check"] in ("stat_vs_bin", "group_mismatch")]


# ---------------------------------------------------------------- Tear items' Mana Charge over game time

TEAR_ITEMS = {"manamune": "muramana", "archangels": "seraphs", "winters_approach": "fimbulwinter",
              "whispering_circlet": "diadem_of_songs"}


def _mana(run_sim, item, level):
    import json
    p = run_sim("mayhem_sim", ["--champ", "Ezreal", "--items", f"{item},trinity", "--set", f"level={level}", "--sheet"])
    assert p.returncode == 0, p.stderr
    return json.loads(p.stdout)["sheet"]["resourceMax"]


def test_tear_items_read_mana_charge_from_the_item_bin():
    """Item bin: ManaPerCharge (Mayhem 4.5; Archangel's 7.5; Whispering Circlet 4, no override), a charge every
    ManaChargeAmmoCD (8 s), MaxMana 360. The wiki doubles a charge on champion targets (3 -> 6 base), so one champion
    charge every 8 s fills 360 in 40 / 24 / 40 / 45 charges."""
    want = {"manamune": (9, 40), "archangels": (15, 24), "winters_approach": (9, 40), "whispering_circlet": (8, 45)}
    for k, (mana, n) in want.items():
        e = ITEMS[k]["effects"]
        assert (e["timed_mana"], e["timed_max"], e["timed_every"], e["timed_from_minute"]) == (mana, n, 8, 0), k
        assert ITEMS[k]["transforms_into"] == TEAR_ITEMS[k]
        assert e["timed_mana"] * e["timed_max"] >= 360


def test_tear_item_stacks_with_game_time_then_transforms(run_sim):
    """Manamune gains Mana Charge from minute 0 (the Tear is in the starting items of 77% of archived Manamune
    buyers) and becomes Muramana once 360 bonus mana is reached (minute 5.3 at one champion charge every 8 s): at
    level 3 (minute 1) it is short of Muramana; from level 8 (minute 7) it is Muramana."""
    early, late = _mana(run_sim, "manamune", 3), _mana(run_sim, "manamune", 8)
    assert early < _mana(run_sim, "muramana", 3)
    assert late == _mana(run_sim, "muramana", 8)
    assert _mana(run_sim, "manamune", 4) > early  # stacks grow with the game minute
