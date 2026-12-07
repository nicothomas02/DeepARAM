"""Ethereal Weapon sets off Spellblade (Nico from his games, 2026-12-05: "I know abilities work for ethereal").

With Ethereal Weapon an ability hit applies on-hit, and that on-hit sets off an armed Spellblade (Lich Bane, Dusk and
Dawn, the Sheen line) like an attack would (model rule ethereal_spellblade in data/mayhem_rules.json)."""
from __future__ import annotations

import json
import shutil

from sim_paths import DATA_DIR, SIM_DIR, load_json


def test_ethereal_spellblade_rule_is_on():
    assert load_json(DATA_DIR / "mayhem_rules.json")["model"]["ethereal_spellblade"] == 1


def test_ethereal_ability_hits_set_off_lich_bane(run_sim, tmp_path):
    """Lux with Lich Bane and Ethereal Weapon: turning the rule off lowers her damage."""
    data = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", data)
    rules = load_json(data / "mayhem_rules.json")
    rules["model"]["ethereal_spellblade"] = 0
    off = data / "mayhem_rules.json"
    off.write_text(json.dumps(rules))
    dmg = {}
    for label, extra in (("on", []), ("off", ["--rules", str(off)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Lux", "--items", "lich_bane,rabadons,shadowflame",
                                             "--augs", "ethereal_weapon", "--set", "level=13", "--trials", "100",
                                             "--seed", "7", "--json"], check=True)
        d = json.loads(out.stdout)
        dmg[label] = (d.get("builds") or d.get("members"))[0]["summary"]["damage_per_fight"]
    assert dmg["on"] > dmg["off"] * 1.01, dmg
