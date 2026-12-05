"""Known League bugs the Simulator copies (simulator/data/known_bugs.json, tools/known_bugs.py).

A bug shows how the game really computes something (Nico 2026-11-30), so the Simulator reproduces the documented
ones that change a fight, on the live patch only. Each reproduced bug has a row in verified_interactions.json that
points at a test here. The C++ hooks themselves are also checked by ablation in simulator/tests/champ_sanity.cpp
("known bug" lines). When tools/known_bugs.py reports a bug note gone from the wiki, Riot may have fixed it: drop
the reproduction, its test and its registry row together.
"""
from __future__ import annotations

import json
import subprocess
import sys

import pytest

from sim_paths import DATA_DIR, REPO, SIM_DIR, load_json

CATALOG = load_json(DATA_DIR / "known_bugs.json")
BUGS = CATALOG["bugs"]
REG = {r["id"]: r for r in load_json(REPO / "tests/simulator/verified_interactions.json")["interactions"]}
CHAMPS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
OVERRIDES = load_json(DATA_DIR / "champion_overrides.json")
RULES = load_json(DATA_DIR / "mayhem_rules.json")["rules"]


def ability(champ, slot):
    return next(a for a in CHAMPS[champ]["abilities"] if a["slot"] == slot)


def sheet(run_sim, champ, items):
    proc = run_sim("mayhem_sim", ["--champ", champ, "--items", ",".join(items), "--sheet"], check=True)
    return json.loads(proc.stdout)["sheet"]


@pytest.mark.parametrize("bug", BUGS, ids=[b["id"] for b in BUGS])
def test_catalog_entry(bug):
    assert bug["status"] in ("reproduced", "not_modeled", "no_effect"), bug["id"]
    assert bug["page"] and bug["match"] and bug["what"], bug["id"]
    if bug["status"] == "reproduced":
        assert bug.get("registry") in REG, f"{bug['id']}: reproduced bugs need a verified_interactions row"
        assert bug.get("sim"), f"{bug['id']}: say where the Simulator does it"
    else:
        assert bug.get("reason"), f"{bug['id']}: say why it isn't reproduced"


def test_catalog_ids_unique():
    ids = [b["id"] for b in BUGS]
    assert len(ids) == len(set(ids))


def test_offline_report_runs():
    out = subprocess.run([sys.executable, str(SIM_DIR / "tools/known_bugs.py"), "--offline", "--json"],
                         capture_output=True, text=True, timeout=120, check=True)
    res = json.loads(out.stdout)
    assert {r["id"] for r in res["bugs"]} == {b["id"] for b in BUGS}
    assert all(r["wiki"] == "not read" for r in res["bugs"])
    assert res["notes_seen"] > 300  # champion ability bug notes from data/wiki/kit_facts.json


def test_spirit_visage_raises_vamp_stat(run_sim):
    """Boundless Vitality multiplies the life steal stat by 1.25 (real games: x1.20-1.25 after rounding, 394
    readings); the Simulator's sheet shows the same, and life steal heals aren't raised a second time."""
    plain = sheet(run_sim, "Garen", ["bloodthirster"])
    visage = sheet(run_sim, "Garen", ["bloodthirster", "spirit_visage"])
    assert plain["lifeSteal"] == pytest.approx(0.15)
    assert visage["lifeSteal"] == pytest.approx(0.15 * 1.25)


def test_mayhem_ranged_resists(run_sim):
    """Mayhem's bonus resists reach melee champions only (bug: ranged get none; real games 46 readings at +0)."""
    assert RULES["mayhem_resists_ranged"]["value"] == 0
    assert RULES["mayhem_resists_melee"]["value"] == 15
    for champ, extra in (("Caitlyn", 0), ("Aatrox", 15)):
        s = CHAMPS[champ]["stats"]
        base = s["armor"] + s["armor_per_level"] * 17 * (0.7025 + 0.0175 * 17)
        assert sheet(run_sim, champ, ["boots_t1"])["armor"] == pytest.approx(base + extra, abs=0.6), champ


def test_black_cleaver_carve_timing():
    """Carve: one stack per damage frame; ability damage benefits from its own stack (bug); Royal Privilege and
    Relic Cannon add their own on attacks. The C++ ablation for Qiyana is in champ_sanity.cpp."""
    assert CHAMPS["Qiyana"]["passives"][0].get("own_instance") is True
    assert CHAMPS["Senna"]["passives"][0].get("own_instance") is True
    assert not any(p.get("own_instance") for c in ("Ambessa", "KSante", "Riven", "XinZhao", "JarvanIV")
                   for p in CHAMPS[c]["passives"])  # wiki: their attack's passive damage adds no second stack


def test_sylas_p_crit():
    assert CHAMPS["Sylas"]["passives"][0]["crit_mult"] == 1.75


def test_galio_p_onhit():
    assert CHAMPS["Galio"]["passives"][0]["onhit_extra"] == 1


def test_garen_q_crit():
    assert ability("Garen", "Q")["crit_partial"] == pytest.approx(0.065)


def test_zoe_q_cap():
    """Tooltip middle of 1x..2.5x is 1.75x; the bugged cap 2.466x makes it 1.733x (0.9903 of it)."""
    q = ability("Zoe", "Q")["hits"][0]["scaling"]
    assert q["const"] == pytest.approx(385.0 * 0.9903, rel=1e-3)
    assert q["ap"] == pytest.approx(1.05 * 0.9903, rel=1e-3)


def test_vladimir_r_true():
    assert OVERRIDES["Vladimir"]["R"]["debuff"]["amp_true"] is False


def test_zed_r_true():
    """Death Mark stores physical and magic damage, never true damage (champ.cpp deal: type != True)."""
    src = (SIM_DIR / "src/champ.cpp").read_text(encoding="utf-8")
    assert "t_ < target->markUntil && type != DamageType::True" in src
