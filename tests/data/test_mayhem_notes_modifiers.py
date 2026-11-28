"""champions/apply_mayhem_notes.py: Mayhem patch-notes lines become the modifier values the wiki file stores, so the
Simulator and champion pages can move to a new patch before the wiki is edited (Nico chose 2026-11-28)."""
from deeparam_data_helpers import load_module

m = load_module("champions/apply_mayhem_notes.py", "apply_mayhem_notes")


def test_lines_become_wiki_values():
    assert m.new_value("Damage Taken: 110% ⇒ 105%") == ("damage_taken", 0.05)
    assert m.new_value("Damage Dealt: 93% ⇒ 95%") == ("damage_dealt", -0.05)
    assert m.new_value("Shield Modifier: 80% ⇒ 100%") == ("shielding", 0.0)
    assert m.new_value("Tenacity: 20% ⇒ 10%") == ("tenacity", 0.1)
    assert m.new_value("Total Attack Speed Increase: 2.5% ⇒ 0%") == ("attack_speed", 0.0)
    assert m.new_value("Ability Haste: -10 ⇒ 0") == ("ability_haste", 0.0)
    assert m.new_value("W Cooldown: 12 ⇒ 10") is None  # kit lines are left to the client files


def test_every_saved_modifier_line_is_read():
    import json, os
    notes = json.load(open(os.path.join(m.ROOT, "data", "official", "patch_notes.json"), encoding="utf-8"))["patches"]
    std = [l for p in notes for c in p["champions"] for l in c["changes"]
           if l.split(":")[0].strip().lower() in ("damage dealt", "damage taken", "healing", "shielding", "tenacity", "ability haste")]
    assert std and all(m.new_value(l) for l in std if "⇒" in l)
