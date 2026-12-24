"""Purist - Caster with Sword of Blossoming Dawn (asked from the thin-data thread, 2026-12-24).

Purist - Caster turns all bonus attack speed into ability haste. The Sword's Effervescence adds attack speed from heal
and shield power, which is only known after the augment's conversion runs, so it has to become haste there too. Real
games agree: next to the augment the Sword does +3.4 / +3.3 points better than its parts add up to (16.23 / 16.24)."""
from __future__ import annotations

import json
import shutil

from sim_paths import SIM_DIR


def _strip(o):
    if isinstance(o, dict):
        o.pop("as_per_hsp", None)
        for v in o.values():
            _strip(v)
    elif isinstance(o, list):
        for v in o:
            _strip(v)


def test_dawn_attack_speed_becomes_haste_with_purist_caster(run_sim, tmp_path):
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    items = json.loads((plain / "items.json").read_text())
    _strip(items["items"]["blossoming_dawn"])
    (plain / "items.json").write_text(json.dumps(items))
    dmg = {}
    for label, extra in (("sword", []), ("no_effervescence", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Sona", "--items", "moonstone,whispering_circlet,dawncore,ionian,blossoming_dawn",
                                             "--augs", "purist_caster", "--set", "level=18", "--trials", "100", "--json"], check=True)
        dmg[label] = json.loads(out.stdout)["builds"][0]["summary"]["damage_per_fight"]
    # as attack speed it moved Sona's damage about 3%; as haste about 20%
    assert dmg["sword"] > dmg["no_effervescence"] * 1.1, dmg
