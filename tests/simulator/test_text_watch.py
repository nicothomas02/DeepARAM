"""Per-patch text watch (simulator/tools/text_watch.py): the client's own text for everything the Simulator models,
and the flags raised when a patch changes it. Offline: only the saved snapshot and the comparison logic."""
from __future__ import annotations

import importlib.util

from sim_paths import DATA_DIR, SIM_DIR, load_json

spec = importlib.util.spec_from_file_location("text_watch", SIM_DIR / "tools" / "text_watch.py")
tw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tw)


def test_normalize_drops_markup_only():
    a = tw.normalize("Attacks deal <magicDamage>30 bonus magic damage  <OnHit>On-Hit</OnHit></magicDamage>.<br>")
    assert a == "Attacks deal 30 bonus magic damage On-Hit ."
    assert tw.normalize("<b>Attacks</b>   deal") == tw.normalize("Attacks deal")


def test_changed_text_raises_one_flag_per_object():
    old = {"patch": "16.23", "items": {"rageblade": "every third Attack applies On-Hit effects twice."},
           "augments": {"adapt": "Convert Bonus Attack Damage to Ability Power ."},
           "abilities": {"MasterYi": {"Q": "same", "W": "same"}}}
    new = {"patch": "16.24", "items": {"rageblade": "every second Attack applies On-Hit effects twice."},
           "augments": {"adapt": "Convert Bonus Attack Damage to Ability Power ."},
           "abilities": {"MasterYi": {"Q": "changed", "W": "same"}}}
    flags = tw.compare(old, new)
    assert sorted((f["kind"], f["key"]) for f in flags) == [("ability", "MasterYi:Q"), ("item", "rageblade")]
    item = next(f for f in flags if f["kind"] == "item")
    assert "[-third]" in item["change"] and "[+second]" in item["change"]
    assert all(f["status"] == "recheck" and f["from_patch"] == "16.23" and f["patch"] == "16.24" for f in flags)
    assert tw.compare(new, new) == []


def test_snapshot_covers_what_the_simulator_models():
    """Every modeled item and champion has its client text saved; augments too, except the few the client ships no
    text for (their names show in the snapshot's absence). Patch day (simulator-patch.yml) refreshes it."""
    snap = load_json(DATA_DIR / "text_watch.json")
    items, augs, champs = tw.sim_objects()
    assert set(items) <= set(snap["items"])
    assert set(champs) <= set(snap["abilities"])
    assert all(set(kit) >= {"P", "Q", "W", "E", "R"} for kit in snap["abilities"].values())
    missing = set(augs) - set(snap["augments"])
    assert len(missing) <= 0.03 * len(augs), sorted(missing)


def test_flags_name_real_objects():
    """An open flag must point at something the Simulator still models, so the recheck list stays actionable."""
    flags = load_json(DATA_DIR / "text_watch_flags.json")["flags"]
    items, augs, champs = tw.sim_objects()
    for f in flags:
        assert f["status"] in ("recheck", "checked")
        if f["kind"] == "item":
            assert f["key"] in items
        elif f["kind"] == "augment":
            assert f["key"] in augs
        else:
            assert f["key"].split(":")[0] in champs
