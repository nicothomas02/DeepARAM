"""Ratios that grow with a second stat (game formula StatBySubPart with a stat inside, read by
build_champion_pool.py as "<a>_x_<b>" and summed by champ.cpp scaled()): Katarina R's daggers deal 16% bonus AD x
(1 + 3.125 per 100% bonus attack speed) (wiki Death Lotus notes), Twisted Fate W's cards grow with crit chance.
Caitlyn's headshot crit part uses crit damage, a stat the builder can't read, so it stays out.
Katarina's R keeps its old data for now: the builder writes the term, but her simulated damage share is already ~4 points
over real games and the term pushed it to ~6, failing the past-games gate (2026-12-13); her over-prediction comes first."""
import json
import os

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "simulator", "data")


def ability(champ, slot):
    for c in json.load(open(os.path.join(DATA, "champions.json"), encoding="utf-8"))["champions"]:
        if c["id"] == champ:
            return c, [a for a in c["abilities"] if a["slot"] == slot]


def test_tahm_kench_passive_bonus_health_ratio_grows_with_ap():
    tahm = next(c for c in json.load(open(os.path.join(DATA, "champions.json"), encoding="utf-8"))["champions"] if c["id"] == "TahmKench")
    parts = [h["scaling"] for p in tahm.get("passives", []) for h in p.get("hits", [])]
    parts += [h["scaling"] for a in tahm["abilities"] for h in a.get("hits", [])]
    assert any(s.get("ap_x_bonus_hp", 0) > 0 for s in parts)


def test_twisted_fate_w_cards_scale_with_crit_and_caitlyn_headshot_has_no_negative_crit_part():
    _, (w,) = ability("TwistedFate", "W")
    assert all(h["scaling"].get("crit_x_ap", 0) > 0 for h in w["hits"])
    cait, _ = ability("Caitlyn", "Q")
    assert not any("_x_" in k for p in cait.get("passives", []) for h in p.get("hits", []) for k in h["scaling"])

