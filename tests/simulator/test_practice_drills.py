"""Practice Tool drills (simulator/tools/practice_drills.py): only drills the Practice Tool can settle, expected sheets
under Summoner's Rift rules, verdicts on the item's own step, and the drills real readings settled stay locked."""
from __future__ import annotations

import copy
import json
import os
import subprocess
import sys

import pytest

from sim_paths import REPO, SIM_DIR, load_json

sys.path.insert(0, str(SIM_DIR / "tools"))
import practice_drills as pd  # noqa: E402

ITEMS = load_json(SIM_DIR / "data/items.json")["items"]
SETTLED = load_json(REPO / "tests/simulator/practice_settled.json")


@pytest.fixture(scope="module")
def drills(sim_bins, tmp_path_factory):
    out = tmp_path_factory.mktemp("drills") / "practice-drills.json"
    subprocess.run([sys.executable, str(SIM_DIR / "tools/practice_drills.py"), "build", "--out", str(out),
                    "--sim", str(sim_bins["mayhem_sim"])], check=True, capture_output=True, text=True, cwd=REPO)
    return load_json(out)


def test_only_items_the_practice_tool_can_test():
    dd = pd.dd_items()
    assert pd.testable("heartsteel", ITEMS["heartsteel"], dd)  # Mayhem plays 1300 health, and it stacks
    assert pd.testable("blossoming_dawn", ITEMS["blossoming_dawn"], dd) == "not sold on Summoner's Rift"
    assert pd.testable("rabadons", ITEMS["rabadons"], dd) is None
    for k in ("manamune", "mejais", "rod_of_ages"):
        if k in ITEMS:
            assert pd.testable(k, ITEMS[k], dd), k


def test_drills_have_three_steps_and_checks(drills):
    assert drills["drills"], "no drill picked"
    dd = pd.dd_items()
    ids = set()
    for d in drills["drills"]:
        assert d["id"] not in ids
        ids.add(d["id"])
        assert pd.testable(d["item"]["key"], ITEMS[d["item"]["key"]], dd) is None
        steps = d["steps"]
        assert [s["step"] for s in steps] == ["alone", "context", "with item"]
        assert steps[0]["items"] == [] and steps[2]["items"] == steps[1]["items"] + [d["item"]["id"]]
        assert d["checks"] and all(c in pd.STATS for c in d["checks"])
        for c in d["checks"]:  # each check is a stat the item moves
            assert pd.moved(c, steps[1]["expect"][c], steps[2]["expect"][c])


def test_expected_sheets_use_practice_tool_rules(drills, run_sim):
    """No Mayhem bonus health on the alone step: it sits below the Mayhem sheet by the mode's bonus."""
    d = drills["drills"][0]
    mayhem = json.loads(run_sim("mayhem_sim", ["--champ", d["champ"], "--items", "", "--augs", "", "--set",
                                               "level=18", "--sheet"], check=True).stdout)["sheet"]
    assert d["steps"][0]["expect"]["maxHealth"] < mayhem["maxHealth"] - 300
    assert d["steps"][0]["expect"]["critDamage"] <= 175.0 + 1e-6


def _readings(drill, bump=None, offset=None):
    """The drill's expected sheets as if the game had shown them (bump: {stat: factor} on the item step only;
    offset: {stat: add} on every step, like a Mayhem-vs-Rift difference on the champion alone)."""
    out = []
    for s in drill["steps"]:
        stats = copy.deepcopy(s["expect"])
        for k, v in (offset or {}).items():
            stats[k] += v
        if bump and s["step"] == "with item":
            for k, f in bump.items():
                stats[k] *= f
        out.append({"champ": drill["champ"], "level": s["level"], "items": s["items"] + [3340], "stats": stats})
    return out


def test_grade_matches_its_own_expectations(drills):
    for d in drills["drills"]:
        v = pd.verdict(d, _readings(d))
        assert v and v["status"] == "match" and not v["off"] and not v["alone_off"], d["id"]


def test_grade_flags_a_wrong_item_and_ignores_champion_offsets(drills):
    d = next(x for x in drills["drills"] if any(c in ("attackDamage", "abilityPower") for c in x["checks"]))
    stat = "attackDamage" if "attackDamage" in d["checks"] else "abilityPower"
    v = pd.verdict(d, _readings(d, bump={stat: 1.15}))
    assert v["status"] == "off" and stat in v["off"]
    # Mayhem's bonus health is on every step: the item's step still matches, the alone step shows it
    v = pd.verdict(d, _readings(d, offset={"maxHealth": 600}))
    assert v["status"] == "match" and "maxHealth" in v["alone_off"]
    # a step not read yet: no verdict
    assert pd.verdict(d, _readings(d)[:2]) is None


@pytest.mark.parametrize("case", SETTLED, ids=[c["id"] for c in SETTLED])
def test_practice_settled(case, sim_bins):
    """A drill real Practice Tool readings settled: the simulator's step for the item still matches the game's."""
    ctx = case["context"]
    got = pd.sheets([{"champ": case["champ"], "level": case["level"], "items": ctx, "augs": []},
                     {"champ": case["champ"], "level": case["level"], "items": ctx + [case["item"]], "augs": []}],
                    str(sim_bins["mayhem_sim"]))
    for stat, game in case["game_step"].items():
        kind, tol = pd.STATS[stat]
        sim = got[1][stat] - got[0][stat]
        allow = tol * max(abs(got[1][stat]), 1.0) if kind == "rel" else tol
        assert abs(sim - game) <= allow, f"{case['id']} {stat}: simulator {sim:+.2f}, game {game:+.2f}"


def test_no_rules_file_left_behind(drills):
    assert not [f for f in os.listdir(SIM_DIR / "data") if f.startswith(".practice-rules-")]
