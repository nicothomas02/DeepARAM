"""Health regeneration, Warmog's Heart and Circle of Death (asked from Nico's 2026-12-03 Yuumi game).

Base health regen comes from the champion bins (a record without the base value uses the game's 1.0 per second, as Data
Dragon shows for Yuumi). Items' base health regen comes from the item bin. Warmog's Heart regenerates 1.5% max Health
every 0.5 s with 2,000 bonus Health, 8 s after champion damage. Circle of Death converts healing and regen you do,
overheal included (Nico confirmed in game that it keeps hitting at full Health)."""
from __future__ import annotations

import json
import shutil

import pytest

from sim_paths import DATA_DIR, SIM_DIR, load_json

CHAMPS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
ITEMS = load_json(DATA_DIR / "items.json")["items"]


@pytest.mark.parametrize("champ,base,growth", [("Yuumi", 1.0, 0.11), ("Garen", 1.6, 0.1), ("Malphite", 1.4, 0.11)])
def test_base_health_regen_follows_the_game_files(champ, base, growth):
    s = CHAMPS[champ]["stats"]
    assert s["hp_regen"] == pytest.approx(base, abs=1e-3) and s["hp_regen_per_level"] == pytest.approx(growth, abs=1e-3)


def test_warmogs_heart_values():
    w = ITEMS["warmogs"]
    assert w["stats"]["hp_regen"] == 1
    assert w["effects"]["warmog_regen"] == pytest.approx(0.03)
    assert w["effects"]["warmog_min_bonus_hp"] == 2000 and w["effects"]["warmog_delay"] == 8


def test_warmogs_heart_feeds_circle_of_death_on_attached_yuumi(run_sim, tmp_path):
    """Attached Yuumi takes no damage, so Warmog's Heart stays on and its regen (all overheal) becomes Circle of Death
    damage: about 60 a second at level 18 with Spirit Visage. Without the Heart that damage is gone."""
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    items = json.loads((plain / "items.json").read_text())
    items["items"]["warmogs"]["effects"].pop("warmog_regen")
    (plain / "items.json").write_text(json.dumps(items))
    dmg = {}
    for label, extra in (("heart", []), ("no_heart", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Yuumi", "--items", "warmogs,spirit_visage,mikaels,knights_vow,moonstone",
                                             "--augs", "circle_of_death", "--set", "level=18", "--trials", "20", "--json"],
                      check=True)
        dmg[label] = json.loads(out.stdout)["builds"][0]["summary"]["damage_per_fight"]
    assert dmg["heart"] > dmg["no_heart"] + 400, dmg
