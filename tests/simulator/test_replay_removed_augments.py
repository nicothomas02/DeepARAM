"""The archive replay (tools/archive_check.py, used by tools/gate.py) gives older games' players the augments taken
out of Mayhem since (data/removed/augments.json). Before 2026-12-12 it dropped them: about 29% of archived players
held one (Critical Missile, Vampirism, Executioner, Dropkick...), so their damage and its type were missing."""
from __future__ import annotations

import json
import os
import shutil
import sys

import pytest

from sim_paths import DATA_DIR, SIM_DIR, load_json

sys.path.insert(0, str(SIM_DIR / "tools"))
archive_check = pytest.importorskip("archive_check")


def test_removed_augments_join_the_live_ones():
    extra, removed = archive_check.with_removed_augments(["--trials", "5"])
    live = load_json(DATA_DIR / "augments.json")["augments"]
    old = load_json(DATA_DIR / "removed" / "augments.json")["augments"]
    assert extra[:2] == ["--trials", "5"] and extra[2] == "--game-data"
    folder = os.path.join(SIM_DIR, extra[3])  # relative to the simulator folder, where replay() runs the sim
    merged = json.load(open(os.path.join(folder, "augments.json")))["augments"]
    # Live augments keep the live file's entries (the removed file's copies of them go stale).
    assert all(merged[k] == v for k, v in live.items())
    assert "critical_missile" in merged and "critical_missile" not in live
    assert removed[old["critical_missile"]["id"]] == "critical_missile"
    assert not set(removed.values()) & set(live)
    shutil.rmtree(folder)  # replay() removes it; called alone, the test does


def test_a_given_game_data_folder_is_left_alone():
    extra, removed = archive_check.with_removed_augments(["--game-data", "data/pbe"])
    assert extra == ["--game-data", "data/pbe"] and removed == {}


def test_a_game_with_a_removed_augment_replays(tmp_path):
    """End to end: one made-up game where a player holds Critical Missile (removed) replays without errors, and the
    scratch augments folder lives in the data folder (a simulator that can't see the system temp folder, as on the
    XPS runner, still finds it) and is gone afterwards."""
    if not (SIM_DIR / "mayhem_sim").exists():
        pytest.skip("simulator not built")
    old = load_json(DATA_DIR / "removed" / "augments.json")["augments"]
    champs = [c["champion_id"] for c in load_json(DATA_DIR / "champions.json")["champions"]][:10]
    players = [{"game": 1, "patch": "16.24", "champion_id": c, "win": i < 5, "side": 100 if i < 5 else 200,
                "augments": [old["critical_missile"]["id"]] if i == 0 else [], "starting_items": [],
                "items_in_order": []} for i, c in enumerate(champs)]
    damage = [{"game": 1, "champion_id": c, "physical": 1000.0, "magic": 500.0, "true": 100.0} for c in champs]
    pp, dp = tmp_path / "players.json", tmp_path / "damage.json"
    pp.write_text(json.dumps(players))
    dp.write_text(json.dumps(damage))
    seen = []
    real = archive_check.with_removed_augments

    def spy(extra):
        out = real(extra)
        seen.append(out[0][-1])
        return out
    archive_check.with_removed_augments = spy
    try:
        rows, replayed, errors, errs = archive_check.replay(str(pp), str(dp), trials="2")
    finally:
        archive_check.with_removed_augments = real
    assert errors == 0, errs
    assert replayed == 1 and len(rows) == 10
    # relative to the simulator folder: the XPS runs the WASM build, which sees only simulator/data
    assert seen[0].startswith("data/.replay-augs-")
    assert not os.path.exists(os.path.join(SIM_DIR, seen[0]))
