"""Shadow Runner (game file: 300 Movement Speed for 2 s after a dash, leap or blink ability, or as stealth ends)."""
from __future__ import annotations

import json

import pytest

from sim_paths import DATA_DIR, load_json


def bonus_speed(run_sim, champ, augs):
    out = run_sim("mayhem_sim", ["--champ", champ, "--items", "sorcerers,rabadons,shadowflame", "--trials", "40",
                                 "--seed", "7", "--json"] + (["--augs", augs] if augs else []), check=True)
    return json.loads(out.stdout)["builds"][0]["summary"]["bonus_move_speed"]


def test_values_are_the_game_files():
    assert load_json(DATA_DIR / "augments.json")["augments"]["shadow_runner"]["effects"] == {"dash_ms": 300, "dash_ms_duration": 2}


@pytest.mark.parametrize("champ", ["Fizz", "Shaco"])  # Urchin Strike and Playful / Trickster; Deceive
def test_dashes_give_speed(run_sim, champ):
    assert bonus_speed(run_sim, champ, "shadow_runner") > bonus_speed(run_sim, champ, "") + 10


def test_no_dash_no_speed(run_sim):
    assert bonus_speed(run_sim, "Brand", "shadow_runner") == bonus_speed(run_sim, "Brand", "")
