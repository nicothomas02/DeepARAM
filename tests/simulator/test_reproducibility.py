"""The win-gap check's ceiling (simulator/tools/reproducibility.py): how often real win rates agree with themselves."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "simulator", "tools"))
import reproducibility as rp


def test_agreement_counts_only_clear_pairs_within_a_champion():
    a = {("Ahri", "item", "x"): (0.60, 0.01), ("Ahri", "item", "y"): (0.50, 0.01), ("Ahri", "item", "z"): (0.505, 0.01),
         ("Zed", "item", "x"): (0.40, 0.01)}
    b = {("Ahri", "item", "x"): (0.55, 0.01), ("Ahri", "item", "y"): (0.52, 0.01), ("Ahri", "item", "z"): (0.30, 0.01),
         ("Zed", "item", "x"): (0.70, 0.01)}
    # clear in a: x>y and x>z (y vs z is 0.5 points, not clear; Zed's x has no partner); b agrees on both
    assert rp.agreement(a, b) == (1.0, 2)
    b[("Ahri", "item", "y")] = (0.60, 0.01)
    assert rp.agreement(a, b) == (0.5, 2)


def test_real_data_ceiling_is_a_share_on_many_pairs():
    c = rp.ceiling()
    assert c["clear_pairs"] > 1000
    assert 0.5 < c["direction_agreement"] <= 1.0
