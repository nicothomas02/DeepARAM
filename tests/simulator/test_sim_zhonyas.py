"""Zhonya's Stasis: the hit it avoids counts as mitigated only up to the Health it would have taken (it used to
count the whole hit's raw damage, about 21,000 extra per fight on Syndra), and nothing is mitigated while in
stasis (enemies hold their abilities; you can't be targeted)."""
import json

FAST = ["--trials", "300", "--seed", "7", "--json", "--allies", ""]
BUILD = "sorcerers,ludens,shadowflame,rabadons,void_staff"


def _summary(run_sim, items):
    return json.loads(run_sim("mayhem_sim", ["--champ", "Syndra", "--items", items, *FAST], check=True).stdout)["members"][0]["summary"]


def test_zhonyas_avoided_hit_is_not_counted_past_your_health(run_sim):
    base = _summary(run_sim, BUILD)
    z = _summary(run_sim, BUILD + ",zhonyas")
    assert z["time_alive"] > base["time_alive"]
    # 50 Armor over a longer life plus at most one Health bar saved, not the whole avoided hit.
    assert z["damage_mitigated"] - base["damage_mitigated"] < 2 * base["damage_taken"]
