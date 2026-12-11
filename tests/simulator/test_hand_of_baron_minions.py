"""Hand of Baron (1389): "Nearby allied minions are greatly empowered" (client text). With minion waves on
(team5_minions 1), an allied minion near a holder takes the wiki's Hand of Baron buffs (minions.json
wiki.hand_of_baron): 50%+ less damage from champions for melee and caster minions, siege splash, longer ranges.
The enemy team should kill fewer of the holder's minions. Without minion waves nothing changes."""
from __future__ import annotations

ARGS = ["--champ", "Ahri", "--items", "ludens,shadowflame,rabadons,zhonyas,void_staff", "--team5",
        "--team", "Annie,Darius,Malphite,Janna,Jinx", "--allies", "Ezreal,Garen,Lux,Sona",
        "--set", "level=16", "--trials", "600", "--seed", "7", "--json"]


def _enemy_minion_kills(run_json, augs, minions):
    out = run_json("mayhem_sim", [*ARGS, "--augs", augs, "--set", f"team5_minions={minions}"])
    return sum(e["summary"].get("minions", {}).get("kills", 0) for e in out["enemies"]), out


def test_baron_minions_survive_enemy_champions(run_json):
    without, _ = _enemy_minion_kills(run_json, "", 1)
    with_hb, _ = _enemy_minion_kills(run_json, "hand_of_baron", 1)
    assert without > 0
    assert with_hb < without * 0.95, (with_hb, without)


def test_baron_minions_need_minion_waves(run_json):
    _, out = _enemy_minion_kills(run_json, "hand_of_baron", 0)
    assert all("minions" not in e["summary"] for e in out["enemies"])
