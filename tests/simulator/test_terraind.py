"""Terrain'd (2129) goes on the ability that raises terrain: the game files' Trait_CreateTerrain tag (Anivia W,
Azir R, Jarvan IV R, Ornn Q, Taliyah R, Trundle E), read by the champion builder as creates_terrain. A wall with no
other modelled effect (Anivia W) is kept only for Terrain'd and never cast without it."""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"
ARGS = ["--allies", "Ezreal,Garen,Lux,Sona", "--team5", "--trials", "600", "--seed", "1", "--json"]


def _abilities(champ):
    d = json.loads((DATA / "champions.json").read_text())
    champs = d["champions"] if isinstance(d, dict) and "champions" in d else d
    c = champs[champ] if isinstance(champs, dict) else next(x for x in champs if x["name"] == champ)
    return {a["slot"]: a for a in c["abilities"]}


def test_terrain_spells_come_from_the_game_tag():
    assert _abilities("Trundle")["E"].get("creates_terrain") is True
    assert _abilities("Anivia")["W"].get("creates_terrain") is True
    assert not _abilities("Trundle")["Q"].get("creates_terrain")
    aug = json.loads((DATA / "augments.json").read_text())
    aug = aug.get("augments", aug)
    terraind = aug["terraind"] if isinstance(aug, dict) else next(a for a in aug if a.get("key") == "terraind")
    assert terraind.get("spell_bind") == "terrain"


def test_terraind_adds_damage_on_a_wall_with_no_other_effect(run_json):
    items = "sorcerers,rabadons,rylais,malignance,shadowflame,liandrys"

    def share(augs):
        out = run_json("mayhem_sim", ["--champ", "Anivia", "--items", items, "--augs", augs, *ARGS])
        return out["members"][0]["summary"]["share_by_source"]["Items and augments"]

    assert share("fey_magic,warlock_juicebox,bees,terraind") > share("fey_magic,warlock_juicebox,bees") + 0.02
