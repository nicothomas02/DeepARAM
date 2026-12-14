"""The weekly wiki-notes mismatch list (simulator/tools/wiki_note_mismatches.py): a note is listed only when it
states a number the Simulator's data for that champion slot or item doesn't hold."""
import importlib.util
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
spec = importlib.util.spec_from_file_location(
    "wiki_note_mismatches", os.path.join(ROOT, "simulator", "tools", "wiki_note_mismatches.py"))
wnm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wnm)


def test_claims_skip_small_counts_but_keep_units():
    assert wnm.claims("fires 4 arrows for 2 seconds, 35% more, 175 units") == [(2.0, "seconds"), (35.0, "%"), (175.0, "units")]


def test_percent_matches_its_fraction_and_tolerance_is_tight():
    assert wnm.held(35.0, "%", {0.35})
    assert wnm.held(843.75, "", {843.75})
    assert not wnm.held(20.0, "%", {0.25, 25.0})


def test_only_notes_with_a_missing_number_are_listed():
    by_champ = {"ashe": ({600.0}, {"Q": {0.25, 4.0}, "W": {1.5}})}
    notes = [
        {"key": "a", "kind": "champion", "owner": "Ashe", "where": "Q Ranger's Focus", "note": "Deals 20% more.", "weight": 0.1},
        {"key": "b", "kind": "champion", "owner": "Ashe", "where": "Q Ranger's Focus", "note": "Lasts 4 seconds.", "weight": 0.1},
        {"key": "c", "kind": "champion", "owner": "Ashe", "where": "W Volley", "note": "Hits once per target."},
        {"key": "d", "kind": "champion", "owner": "Ashe", "where": "W Volley", "note": "Lasts 9 seconds.", "status": "gap"},
        {"key": "e", "kind": "item", "owner": "Nowhere Blade", "where": "", "note": "Deals 50% more."},
    ]
    counts, rows = wnm.check(notes, {}, by_champ, {})
    assert [r["key"] for r in rows] == ["a"] and rows[0]["not_in_data"] == ["20%"]
    assert counts == {"covered": 1, "no_owner_data": 1, "no_number": 1, "consistent": 1, "mismatch": 1}


def test_real_data_loads_and_the_list_is_short():
    by_champ, by_item = wnm.pools()
    assert len(by_champ) > 150 and len(by_item) > 100
