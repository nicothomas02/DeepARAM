"""Augment effects read against the client's own text (audit 2026-12-10).

- Adaptive Ward, Stay Resolute: each stack is "Armor or Magic Resist based on their damage type", so the stacks are
  split by the enemy team's physical share instead of granting both in full.
- Titan's Resolve: "Dealing and receiving champion damage grants you a stack", so damage taken builds stacks too.
- Rite of Ascension: "Champion takedowns ... leave behind their Essence", so assists reset basic abilities too.
"""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"
SRC = Path(__file__).resolve().parents[2] / "simulator" / "src" / "champ.cpp"


def _augs():
    d = json.loads((DATA / "augments.json").read_text())
    return d.get("augments", d)


def test_resists_by_damage_type_are_split_not_doubled():
    a = _augs()
    for key in ("adaptive_ward", "stay_resolute"):
        assert a[key]["effects"]["adaptive_resist"] > 0, key
    assert "armor" not in (a["adaptive_ward"].get("stats") or {})


def test_titans_resolve_stacks_from_damage_taken():
    assert _augs()["titans_resolve"]["effects"]["stack_also_taken"] == 1


def test_rite_of_ascension_counts_assists():
    src = SRC.read_text()
    body = src[src.index("void assist(Enemy& fallen"):]
    assert "essenceReset();" in body[: body.index("\n    }\n")]
