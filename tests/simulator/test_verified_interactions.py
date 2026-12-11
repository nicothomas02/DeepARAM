"""The verified-interactions registry (verified_interactions.json): every entry names real Simulator objects and a test
that exists, so the coverage report (simulator/tools/verified_coverage.py) counts only checks that run in CI."""
from __future__ import annotations

import json
import re
import subprocess
import sys

import pytest

from sim_paths import DATA_DIR, REPO, SIM_DIR, load_json

REG = load_json(REPO / "tests/simulator/verified_interactions.json")["interactions"]
AUGS = load_json(DATA_DIR / "augments.json")["augments"]
ITEMS = load_json(DATA_DIR / "items.json")["items"]
CHAMPS = {c["id"] for c in load_json(DATA_DIR / "champions.json")["champions"]}


def _check_objects(objects, where):
    assert set(objects) <= {"champions", "items", "augments"}, where
    assert any(objects.get(k) for k in ("champions", "items", "augments")), f"{where}: names no object"
    for k in objects.get("augments", []):
        assert k in AUGS, f"{where}: unknown augment {k}"
    for k in objects.get("items", []):
        assert k in ITEMS, f"{where}: unknown item {k}"
    for k in objects.get("champions", []):
        assert k in CHAMPS, f"{where}: unknown champion {k}"


@pytest.mark.parametrize("row", REG, ids=[r["id"] for r in REG])
def test_entry_is_well_formed(row):
    assert row["source"] in ("game", "wiki", "client", "sim"), row["id"]
    assert row["claim"] and row["evidence"], row["id"]
    path, _, name = row["test"].partition("::")
    text = (REPO / path).read_text(encoding="utf-8")
    if name:
        assert re.search(rf"^def {re.escape(name.split('[')[0])}\(", text, re.M), f"{row['id']}: no test {row['test']}"
    if row.get("cases_file"):
        cases = load_json(REPO / row["cases_file"])
        assert cases and len({c["id"] for c in cases}) == len(cases), f"{row['id']}: case ids must be unique"
        for c in cases:
            _check_objects(c["objects"], f"{row['id']}[{c['id']}]")
    else:
        _check_objects(row["objects"], row["id"])


def test_ids_are_unique():
    ids = [r["id"] for r in REG]
    assert len(ids) == len(set(ids))


def test_game_checks_exist():
    """At least the conversions real games settled (escAPADe, ADAPt, Blunt Force) stay locked as game-verified."""
    game = {k for r in REG if r["source"] == "game" for k in r.get("objects", {}).get("augments", [])}
    assert {"escapade", "adapt", "blunt_force", "witchful_thinking"} <= game


def test_coverage_report_runs():
    out = subprocess.run([sys.executable, str(SIM_DIR / "tools/verified_coverage.py"), "--no-run", "--json"],
                         capture_output=True, text=True, check=True, cwd=REPO).stdout
    rows = json.loads(out)
    assert rows["augment"]["total"] == len(AUGS) and rows["augment"]["levels"]["game"] >= 4
