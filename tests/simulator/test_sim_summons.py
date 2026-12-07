"""Summons that fight on their own (League wiki and game data, checked 2026-12-05).

Yorick's Mist Walkers come from Last Rites graves (three graves wake them, up to 4) and the Maiden fights until she
falls, bringing 4 more Walkers at rank 3; Malzahar's Void Swarm sends one Voidling plus one per other ability cast
since the last swarm (at most 3), each attacking for 10 s. Summons with health fall once the enemies' damage on
them (rules pet_hit_share) uses it up."""
from __future__ import annotations

import json
import shutil

from sim_paths import DATA_DIR, SIM_DIR, load_json


def _abilities(champ):
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == champ)
    return {a["slot"]: a for a in c["abilities"]}


def test_yorick_and_malzahar_summons_in_data():
    y = _abilities("Yorick")
    walkers, maiden = y["Q"]["pet"], y["R"]["pet"]
    assert walkers["after_casts"] == 3 and walkers["count"] == 3 and walkers["count_max"] == 4 and walkers["stack"]
    assert maiden["feeds"] == {"slot": "Q", "count": 4}
    assert y["R"]["hits"] == []  # the Maiden's damage is her attacks, not one hit
    m = _abilities("Malzahar")["W"]
    assert m["hits"] == [] and m["pet"]["per_other_cast"] == 1 and m["pet"]["count_max"] == 3
    assert all("hp" in p for p in (walkers, maiden, m["pet"]))


def test_pet_hit_share_rule():
    share = load_json(DATA_DIR / "mayhem_rules.json")["rules"]["pet_hit_share"]["value"]
    assert 0 < share < 1


def _damage(run_sim, champ, items, extra):
    out = run_sim("mayhem_sim", extra + ["--champ", champ, "--items", items, "--trials", "100", "--seed", "7", "--json"],
                  check=True)
    d = json.loads(out.stdout)
    return (d.get("builds") or d.get("members"))[0]["summary"]["damage_per_fight"]


def test_summons_that_never_fall_deal_more(run_sim, tmp_path):
    """With pet_hit_share 0 the summons last their whole duration, so Yorick and Malzahar deal more."""
    data = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", data)
    rules = load_json(data / "mayhem_rules.json")
    rules["rules"]["pet_hit_share"]["value"] = 0
    never = data / "mayhem_rules.json"
    never.write_text(json.dumps(rules))
    for champ, items in (("Yorick", "black_cleaver,steraks,deaths_dance"),
                         ("Malzahar", "ludens,rabadons,shadowflame")):
        falls = _damage(run_sim, champ, items, [])
        stays = _damage(run_sim, champ, items, ["--rules", str(never)])
        assert stays > falls * 1.01, (champ, falls, stays)
