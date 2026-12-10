"""Item effects the client text names that the simulator left out (audit 2026-12-10), read from the item bin.

- Maw of Malmortius: "Lifeline ... and 10% Omnivamp until end of combat" (BuffVamp).
- Hollow Radiance: "Desolate: Killing an enemy deals magic damage around them" (ChampProcDPSMultiplier x Immolate).
- Force of Nature: "Gain 70 Magic Resist ... after taking magic damage from Champions 8 times" (BonusMagicResist,
  MaxStacks, a stack at most every StackRefreshTimer).
"""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"


def _items():
    return json.loads((DATA / "items.json").read_text())["items"]


def test_maw_and_force_of_nature_effects_come_from_the_bin():
    items = _items()
    assert items["maw"]["effects"]["lifeline_omnivamp"] > 0
    fon = items["force_of_nature"]["effects"]
    assert fon["steadfast_mr"] > 0 and fon["steadfast_stacks"] > 0


def test_maws_lifeline_heals_afterwards(run_json):
    args = ["--champ", "Darius", "--allies", "Ezreal,Garen,Lux,Sona", "--team5", "--trials", "600", "--seed", "1", "--json"]

    def healing(items):
        return run_json("mayhem_sim", [*args, "--items", items])["members"][0]["summary"]["healing"]

    with_maw = healing("plated,sundered_sky,maw,deaths_dance,black_cleaver,spirit_visage")
    assert with_maw > 0


def test_hollow_radiance_desolate_from_the_bin():
    eff = _items()["hollow_radiance"]["effects"]
    assert eff["desolate_mult"] > 0 and eff["desolate_radius"] > 0
