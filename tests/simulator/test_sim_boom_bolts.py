"""The Boom and the Bass on Runaan's Hurricane's bolts (asked from Nico's 2026-12-04 Zeri game).

The augment spell (kiwi.bin Augment_TheBoomAndTheBass, id 3078) has no cooldown: each ability cast stores an empowered
attack (Max_Counters 2, each lasting Charge_Duration 6 s) with on-hit magic damage. Nico saw that damage on Zeri's Runaan's bolts too,
so an on-hit empowered attack's effect lands on each bolt of that attack."""
from __future__ import annotations

import json
import shutil

from sim_paths import DATA_DIR, SIM_DIR, load_json

AUGS = load_json(DATA_DIR / "augments.json")["augments"]


def test_boom_is_armed_by_casts_from_the_game_files():
    fx = AUGS["the_boom_and_the_bass"]["effects"]
    assert fx["trig_charges_max"] == 2 and fx["trig_charge_duration"] == 6 and "trig_cd" not in fx
    assert fx["trig_onhit_empower"] == 1
    assert AUGS["bouncing_bees"]["effects"]["trig_cast_window"] == 10


def test_boom_damage_lands_on_runaans_bolts(run_sim, tmp_path):
    """Zeri with Runaan's and The Boom and the Bass in a 5v5: taking the bolt effect away lowers her damage."""
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    augs = json.loads((plain / "augments.json").read_text())
    augs["augments"]["the_boom_and_the_bass"]["effects"].pop("trig_onhit_empower")
    (plain / "augments.json").write_text(json.dumps(augs))
    dmg = {}
    for label, extra in (("bolts", []), ("no_bolts", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Zeri", "--allies", "Zilean,Nasus,Elise,Corki",
                                             "--team", "Thresh,Gangplank,Mel,Chogath,Garen",
                                             "--items", "yuntal,runaans,gluttonous", "--augs", "the_boom_and_the_bass",
                                             "--set", "level=13", "--trials", "100", "--json"], check=True)
        d = json.loads(out.stdout)
        dmg[label] = (d.get("builds") or d.get("members"))[0]["summary"]["damage_per_fight"]
    assert dmg["bolts"] > dmg["no_bolts"] * 1.02, dmg


def test_boom_damage_lands_on_statikk_shiv_bounces(run_sim, tmp_path):
    """Statikk Shiv's lightning "applies On-Hit effects to secondary bounce targets" (game text), the same as Runaan's
    bolts, so the empowered attack's effect goes with it: taking the effect away lowers Zeri's damage."""
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    augs = json.loads((plain / "augments.json").read_text())
    augs["augments"]["the_boom_and_the_bass"]["effects"].pop("trig_onhit_empower")
    (plain / "augments.json").write_text(json.dumps(augs))
    dmg = {}
    for label, extra in (("bounces", []), ("plain", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Zeri", "--allies", "Zilean,Nasus,Elise,Corki",
                                             "--team", "Thresh,Gangplank,Mel,Chogath,Garen",
                                             "--items", "statikk,berserkers", "--augs", "the_boom_and_the_bass",
                                             "--set", "level=13", "--trials", "100", "--json"], check=True)
        d = json.loads(out.stdout)
        dmg[label] = (d.get("builds") or d.get("members"))[0]["summary"]["damage_per_fight"]
    assert dmg["bounces"] > dmg["plain"], dmg
