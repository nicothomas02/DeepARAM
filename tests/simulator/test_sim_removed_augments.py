"""Augments taken out of Mayhem (data/removed, tools/build_removed_augments.py) stay testable: the dir loads with live
champions and items, every removed augment says which patches it was in, and a modeled one changes the fight."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REMOVED = ROOT / "simulator" / "data" / "removed" / "augments.json"
LIVE = ROOT / "simulator" / "data" / "augments.json"
FAST = ["--trials", "200", "--seed", "3", "--json", "--set", "level=13,enemy_level=13"]


def test_removed_file_keeps_live_and_marks_removed():
    live = json.loads(LIVE.read_text())["augments"]
    rem = json.loads(REMOVED.read_text())["augments"]
    assert set(live) <= set(rem)
    extra = {k: v for k, v in rem.items() if k not in live}
    assert extra and all(v.get("removed", {}).get("last") for v in extra.values())
    assert not ({v["id"] for v in extra.values()} & {v["id"] for v in live.values()})


def test_removed_augment_runs_and_matters(run_sim):
    args = ["--game-data", "data/removed", "--champ", "Jinx", "--items", "infinity_edge,kraken,lord_dominiks", *FAST]
    base = json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]["mean_dps"]
    with_aug = json.loads(run_sim("mayhem_sim", [*args, "--augs", "critical_missile"], check=True).stdout)
    assert with_aug["builds"][0]["summary"]["mean_dps"] > base * 1.05


def test_live_data_does_not_list_removed_augments(run_sim):
    out = json.loads(run_sim("mayhem_sim", ["--list", "--json"], check=True).stdout)
    assert "critical_missile" not in {a["key"] for a in out["augments"]}


def _member(run_sim, champ, items, augs):
    args = ["--game-data", "data/removed", "--any-augments", "--champ", champ, "--allies", "", "--items", items, *FAST]
    if augs:
        args += ["--augs", augs]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["members"][0]["summary"]


def test_adamant_stacks_resists_mid_fight(run_sim):
    # Adamant (1327): each immobilize gives 2-10 Armor and MR for 10 s; incoming damage follows the new resists.
    base = _member(run_sim, "Nautilus", "sunfire,thornmail,jaksho", "")
    with_aug = _member(run_sim, "Nautilus", "sunfire,thornmail,jaksho", "adamant")
    assert with_aug["damage_mitigated"] > base["damage_mitigated"] * 1.02
    assert with_aug["time_alive"] > base["time_alive"]


def test_frost_wraith_roots_count_as_crowd_control(run_sim):
    # Frost Wraith (1039): a timed 1.25 s root around you (trig_root).
    base = _member(run_sim, "Lux", "ludens,shadowflame,rabadons", "")
    with_aug = _member(run_sim, "Lux", "ludens,shadowflame,rabadons", "frost_wraith")
    assert with_aug["cc_seconds"] > base["cc_seconds"]
