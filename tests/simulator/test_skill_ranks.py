"""Per-rank ability values (tools/build_champion_pool.py add_rank_values) for fights below level 18 with a skill
order (mayhem_sim --skill-order): every rank's scaling on each hit and every rank's cooldown, from the game files."""
import json
import os

SIM = os.path.join(os.path.dirname(__file__), "..", "..", "simulator", "data")


def _ab(champ, slot, path="champions.json"):
    c = next(c for c in json.load(open(os.path.join(SIM, path), encoding="utf-8"))["champions"] if c["id"] == champ)
    return next(a for a in c["abilities"] if a["slot"] == slot)


def test_ranks_end_at_the_level_18_values():
    for path in ("champions.json", os.path.join("pbe", "champions.json")):
        w = _ab("Vayne", "W", path)
        assert [r["const"] for r in w["hits"][0]["by_rank"]] == [0.04, 0.055, 0.07, 0.085, 0.1]
        assert w["hits"][0]["by_rank"][-1] == w["hits"][0]["scaling"]
        r = _ab("Ahri", "R", path)
        assert len(r["cooldown_by_rank"]) == r["rank"] == 3 and r["cooldown_by_rank"][-1] == r["cooldown"]
        assert r["cooldown_by_rank"][0] > r["cooldown"]


def test_hand_set_cooldowns_get_no_rank_list():
    # Ashe Q's 10 s is set by hand (champion_overrides.json): no per-rank cooldown that would undo it.
    assert "cooldown_by_rank" not in _ab("Ashe", "Q")
