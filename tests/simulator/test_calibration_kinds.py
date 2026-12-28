"""Items and augments partly get their own calibration coefficients (KIND_RIDGE, 2026-12-28)."""
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "simulator", "tools"))
import calibration as cal  # noqa: E402


def options(n=400):
    """Options where the same damage gain is worth 2 points from an item and 6 from an augment."""
    rnd, out = random.Random(1), []
    for i in range(n):
        kind = ("item", "augment")[i % 2]
        x = [rnd.uniform(-0.3, 0.3)] + [0.0] * (len(cal.RESULTS) - 1)
        out.append({"kind": kind, "x": x, "y": (2.0 if kind == "item" else 6.0) * x[0], "se_pts": 0.5})
    return out


def test_each_kind_gets_its_own_value():
    n = len(cal.RESULTS)
    both = cal.fit(options(), 0.01)[0]
    b = cal.fit(options(), 0.01, kind_ridge=0.0)
    item, augment = b[0] + b[n], b[0] - b[n]
    assert abs(both - 4) < 0.3 and abs(item - 2) < 0.1 and abs(augment - 6) < 0.1


def test_a_strong_ridge_keeps_one_value():
    n = len(cal.RESULTS)
    b = cal.fit(options(), 0.01, kind_ridge=1e9)
    assert abs(b[n]) < 1e-3 and abs(b[0] - cal.fit(options(), 0.01)[0]) < 0.05


def fitted(beta):
    return {m: (beta if m == "damage" else 0.0) for m in cal.RESULTS}


def test_predict_reads_the_kind():
    role = {"beta": fitted(4.0), "beta_item": fitted(2.0), "beta_augment": fitted(6.0)}
    c = {"roles": {"mage": role}, "scales": {"X": {m: 100.0 for m in cal.RESULTS}}, "clip": None, "champion_multiplier": {}}
    gap = lambda kind: round(cal.predict("X", "mage", {"damage": 110.0}, {"damage": 100.0}, cal=c, kind=kind), 3)  # noqa: E731
    assert (gap("item"), gap("augment"), gap(None)) == (0.2, 0.6, 0.4)
    # a calibration written before the split (or with --kind-ridge -1) still reads: one beta for both
    del role["beta_item"], role["beta_augment"]
    assert gap("item") == gap("augment") == 0.4
