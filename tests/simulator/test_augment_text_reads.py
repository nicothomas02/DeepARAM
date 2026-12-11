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


def test_nightstalking_rearms_unseen_passives():
    eff = _augs()["nightstalking"]["effects"]
    assert eff["takedown_stealth"] > 0 and eff["takedown_stealth_cd"] > 0
    d = json.loads((DATA / "champions.json").read_text())
    champs = d["champions"] if isinstance(d, dict) and "champions" in d else d
    khazix = next(c for c in champs if c["name"] == "Kha'Zix")
    assert khazix["passives"][0].get("unseen") is True


def test_mercys_strike_binds_the_ally_heal_and_fires_on_bard(run_json):
    assert _augs()["mercys_strike"]["spell_bind"] == "ally"
    args = ["--champ", "Bard", "--items", "ionian,dawncore,moonstone,redemption,ardent_censer,rapid_firecannon",
            "--allies", "Ezreal,Garen,Lux,Sona", "--team5", "--trials", "600", "--seed", "1", "--json"]

    def share(augs):
        out = run_json("mayhem_sim", [*args, "--augs", augs])
        return out["members"][0]["summary"]["share_by_source"]["Items and augments"]

    assert share("first_aid_kit,recursion,mercys_strike") > share("first_aid_kit,recursion")
