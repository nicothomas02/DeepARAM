"""The archive replay (tools/archive_check.py, used by tools/gate.py) gives older games' players the augments taken
out of Mayhem since (data/removed/augments.json). Before 2026-12-12 it dropped them: about 29% of archived players
held one (Critical Missile, Vampirism, Executioner, Dropkick...), so their damage and its type were missing."""
from __future__ import annotations

import json
import os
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
    merged = json.load(open(os.path.join(extra[3], "augments.json")))["augments"]
    # Live augments keep the live file's entries (the removed file's copies of them go stale).
    assert all(merged[k] == v for k, v in live.items())
    assert "critical_missile" in merged and "critical_missile" not in live
    assert removed[old["critical_missile"]["id"]] == "critical_missile"
    assert not set(removed.values()) & set(live)


def test_a_given_game_data_folder_is_left_alone():
    extra, removed = archive_check.with_removed_augments(["--game-data", "data/pbe"])
    assert extra == ["--game-data", "data/pbe"] and removed == {}
