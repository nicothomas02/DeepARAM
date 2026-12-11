"""Practice Tool sessions (simulator/tools/practice_drills.py): one per champion, unsure items first, only items the
Practice Tool can settle, expected sheets with Summoner's Rift data and rules, verdicts on each item's own step, and the
items real readings settled stay locked."""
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
    assert pd.testable("heartsteel", ITEMS["heartsteel"], dd)  # the simulator holds its stacks, and it stacks
    assert pd.testable("blossoming_dawn", ITEMS["blossoming_dawn"], dd) == "not sold on Summoner's Rift"
    assert pd.testable("rabadons", ITEMS["rabadons"], dd) is None
    for k in ("manamune", "mejais", "rod_of_ages"):
        if k in ITEMS:
            assert pd.testable(k, ITEMS[k], dd), k


def test_one_session_per_champion_unsure_items_first(drills):
    assert drills["version"] == 2 and drills["sessions"], "no session built"
    dd = pd.dd_items()
    champs, ids = set(), set()
    for x in drills["sessions"]:
        assert x["champ"] not in champs and isinstance(x["championId"], int)
        champs.add(x["champ"])
        steps = x["steps"]
        assert [s["step"] for s in steps[:2]] == ["alone", "context"] and steps[0]["items"] == []
        assert len(steps[1]["items"]) <= 2 and 1 <= len(steps) - 2 <= pd.MAX_ITEMS
        whys = [s["why"] for s in steps[2:]]
        assert whys == sorted(whys, key=lambda w: w == "usual"), x["id"]  # unsure items before usual ones
        for s in steps[2:]:
            assert s["step"] == "item" and s["id"] not in ids
            ids.add(s["id"])
            assert s["item"]["id"] not in steps[1]["items"]
            assert pd.testable(s["item"]["key"], ITEMS[s["item"]["key"]], dd) is None
            assert s["checks"] and all(c in pd.STATS for c in s["checks"])
            for c in s["checks"]:  # each check is a stat the item moves
                assert pd.moved(c, steps[1]["expect"][c], s["expect"][c])
            # only where the simulator adds more than the item's own numbers: the game files settle the rest
            assert s["formula"] and set(s["formula"]) <= set(s["checks"]) - pd.GAME_WIDE, s["id"]
            assert pd.beyond_files(ITEMS[s["item"]["key"]], steps[1]["expect"], s["expect"], s["checks"]) == s["formula"]


def test_plain_stat_items_need_no_reading():
    """An item that only adds its own numbers: nothing for a reading to settle."""
    ctx = {"attackDamage": 100.0, "critChance": 0.9, "attackSpeed": 1.0}
    item = {"stats": {"ad": 40, "crit": 0.25, "as": 0.3}}
    full = {"attackDamage": 140.0, "critChance": 1.0, "attackSpeed": 1.2}
    assert pd.beyond_files(item, ctx, full, ["attackDamage", "critChance", "attackSpeed"]) == []
    # a conversion on top (Jhin's passive, Rabadon's on other AP...) is what a reading checks
    assert pd.beyond_files(item, ctx, dict(full, attackDamage=152.0), ["attackDamage"]) == ["attackDamage"]


def test_expected_sheets_have_no_mayhem_values(drills, run_sim):
    """Summoner's Rift numbers: no Mayhem bonus health on the champion alone, 175% crit damage, and no Mayhem
    balance haste (Azir plays +20 ability haste in Mayhem)."""
    x = drills["sessions"][0]
    mayhem = json.loads(run_sim("mayhem_sim", ["--champ", x["champ"], "--items", "", "--augs", "", "--set",
                                               "level=18", "--sheet"], check=True).stdout)["sheet"]
    assert x["steps"][0]["expect"]["maxHealth"] < mayhem["maxHealth"] - 300
    assert x["steps"][0]["expect"]["critDamage"] <= 175.0 + 1e-6
    azir = next((s for s in drills["sessions"] if s["champ"] == "Azir"), None)
    if azir:
        assert azir["steps"][0]["expect"]["abilityHaste"] == 0


def test_rift_data_has_no_mayhem_values():
    rift = load_json(SIM_DIR / "data/rift/champions.json")
    assert rift["meta"].get("mode") == "rift"
    neutral = {"damage_dealt": 1.0, "damage_taken": 1.0, "ability_haste": 0.0, "attack_speed": 0.0, "healing": 1.0,
               "shielding": 1.0, "tenacity": 0.0}
    assert all(c["mayhem"] == neutral for c in rift["champions"])
    items = load_json(SIM_DIR / "data/rift/items.json")
    assert items["meta"].get("mode") == "rift"
    assert items["meta"]["game_version"] == load_json(SIM_DIR / "data/items.json")["meta"]["game_version"]
    # same items, same stats as bought (rebuild with --rift when it fails). Passive edits elsewhere in the week aren't
    # checked here, so they never hold up another change: the weekly accuracy run rebuilds data/rift before the drills.
    live = load_json(SIM_DIR / "data/items.json")["items"]
    assert set(items["items"]) == set(live)
    assert all(items["items"][k]["stats"] == v["stats"] for k, v in live.items()), \
        "data/rift is stale: run build_items.py --rift"
    # Locket's Devotion: 75 s in Mayhem (Kiwi override), 90 s on Summoner's Rift
    assert items["items"]["locket"]["effects"]["active_cd"] == 90
    assert load_json(SIM_DIR / "data/rift/augments.json")["augments"] == {}


def _readings(x, bump=None, offset=None, upto=None):
    """The session's expected sheets as if the game had shown them (bump: {stat: factor} on item steps only;
    offset: {stat: add} on every step, like a base-stat difference on the champion alone)."""
    out = []
    for s in x["steps"][:upto]:
        stats = copy.deepcopy(x["steps"][1]["expect"] if s["step"] == "item" else s["expect"])
        stats.update(s["expect"])
        for k, v in (offset or {}).items():
            stats[k] += v
        if bump and s["step"] == "item":
            for k, f in bump.items():
                if k in stats:
                    stats[k] *= f
        out.append({"champ": x["champ"], "level": x["level"], "items": pd.step_items(x, s)[::-1] + [3340],
                    "stats": stats})
    return out


def test_grade_matches_its_own_expectations(drills):
    for x in drills["sessions"]:
        v = pd.verdict(x, _readings(x))
        assert all(v["read"]) and not v["alone_off"], x["id"]
        assert len(v["items"]) == len(x["steps"]) - 2
        assert all(r["status"] == "match" and not r["off"] for r in v["items"]), x["id"]


def test_grade_flags_a_wrong_item_and_ignores_champion_offsets(drills):
    x = next(x for x in drills["sessions"] if any("attackDamage" in s["checks"] for s in x["steps"][2:]))
    v = pd.verdict(x, _readings(x, bump={"attackDamage": 1.15}))
    hit = [r for r in v["items"] if r["status"] == "off"]
    assert hit and all("attackDamage" in r["off"] for r in hit)
    # a base-stat difference is on every step: the items' steps still match, the alone step shows it
    v = pd.verdict(x, _readings(x, offset={"maxHealth": 600}))
    assert all(r["status"] == "match" for r in v["items"]) and "maxHealth" in v["alone_off"]
    # only alone and context read: no item verdict yet
    v = pd.verdict(x, _readings(x, upto=2))
    assert v["read"][:2] == [True, True] and not any(v["read"][2:]) and v["items"] == []


def test_lock_keeps_matched_items(drills, tmp_path, monkeypatch):
    x = drills["sessions"][0]
    readings = tmp_path / "r.jsonl"
    rs = _readings(x)
    rs[2]["stats"] = {k: v * 1.2 for k, v in rs[2]["stats"].items()}  # the first item's step is off
    readings.write_text("".join(json.dumps(r) + "\n" for r in rs))
    dfile = tmp_path / "d.json"
    dfile.write_text(json.dumps(drills))
    settled = tmp_path / "settled.json"
    monkeypatch.setattr(pd, "SETTLED", str(settled))
    monkeypatch.setattr(pd, "register", lambda: None)
    args = type("A", (), {"readings": [str(readings)], "drills": str(dfile), "out": None, "json_out": None,
                          "lock": True})
    pd.grade(args)
    cases = load_json(settled)
    assert {c["id"] for c in cases} == {s["id"] for s in x["steps"][3:]}
    assert all(c["context"] == pd.item_keys(x["steps"][1]["items"]) for c in cases)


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
