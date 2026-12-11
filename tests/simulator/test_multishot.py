"""Multishot (2055): quests on one missile ability; each tier fires one more missile in a cone, and later hits of one
cast on the same enemy deal 30% (League wiki; DamageDeductionRatio; MultishotQuest milestones 50/250/700/2000/4000/8000
divided by the ability's base cooldown). Asked 2026-12-10 for Lulu (Glitterlance) with Mystic Punch.
"""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"


def test_multishot_values():
    aug = json.loads((DATA / "augments.json").read_text())["augments"]["multishot"]
    eff = aug["effects"]
    assert aug["spell_bind"] == "missile"
    assert eff["spell_repeat_amp"] == 0.3
    qs = [eff[f"multishot_q{k}"] for k in range(1, 7)]
    assert qs == sorted(qs) and qs[0] == 50


def test_multishot_adds_damage_to_lulus_q(run_json):
    args = ["--champ", "Lulu", "--team5", "--allies", "Ezreal,Garen,Jinx,Sona", "--team", "Annie,Darius,Malphite,Janna,Brand",
            "--items", "ludens,shadowflame,rabadons,void_staff,sorcerers,horizon_focus", "--trials", "600", "--seed", "5",
            "--json"]

    def q_share(augs):
        return run_json("mayhem_sim", [*args, "--augs", augs])["members"][0]["summary"]["share_by_source"]["Q"]

    assert q_share("mystic_punch,multishot") > q_share("mystic_punch") + 0.03
