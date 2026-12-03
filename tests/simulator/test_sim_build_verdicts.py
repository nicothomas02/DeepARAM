"""Build verdicts locked against simulator regressions (registry source "sim", not verified against the game).

Each case in build_verdicts.json says which of a champion's two builds the simulator calls the clear winner at 6 items,
with no augment or with an augment that flips it (research/build-verdicts/build_verdicts.py writes them, Nico
2026-11-30). This reruns both builds on the same seeds and fails only when the winner flips to the other side beyond
the noise bar (max(1%, 2 SE)); a lead that only shrinks into "close" passes. After a deliberate simulator change,
regenerate with `python3 research/build-verdicts/build_verdicts.py` and commit the new cases.
"""
from __future__ import annotations

import importlib.util
import os

import pytest

from sim_paths import REPO, load_json

CASES = load_json(REPO / "tests" / "simulator" / "build_verdicts.json")
_spec = importlib.util.spec_from_file_location("build_verdicts", REPO / "research" / "build-verdicts" / "build_verdicts.py")


@pytest.fixture(scope="module")
def bv(sim_bins):
    os.environ.setdefault("SIM", str(sim_bins["mayhem_sim"]))
    mod = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(mod)
    mod.ut.SIM = str(sim_bins["mayhem_sim"])
    return mod


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_build_verdict(bv, case):
    bv.ut.SEEDS = case["seeds"]
    got = bv.run({"champion": case["objects"]["champions"][0], "augment": case["augment"], "role": case["role"],
                  "main_items": case["builds"]["main"][1], "alt_items": case["builds"]["alt"][1]})
    assert got is not None, "the simulator failed on this case"
    flipped = {"alt": "main", "main": "alt"}[case["winner"]]
    assert got["verdict"] != flipped, (
        f'{case["id"]}: locked {case["winner"]} by {case["margin"]:+.1f}%, now {got["lead"]:+.1f}% (bar {got["bar"]}). '
        "If the simulator change is deliberate, regenerate with research/build-verdicts/build_verdicts.py.")
