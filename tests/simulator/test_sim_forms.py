"""Champions whose ultimate swaps forms (game data, checked 2026-12-06).

Jayce's Transform (JayceStanceHtG) works the same way, Mercury Cannon's abilities being the variants.

Elise's Spider Form (EliseR, kit form_swap): R swaps Human and Spider Form, and each form's Q, W and E keep their
own cooldowns (the slot variants: Venomous Bite, Skittering Frenzy, Rappel). As a spider her attacks deal bonus magic
damage and heal her, and her spiderlings (R's pet) fight beside her until she turns human again."""
from __future__ import annotations

import json

from sim_paths import DATA_DIR, load_json


def _elise(data_dir=DATA_DIR):
    return next(c for c in load_json(data_dir / "champions.json")["champions"] if c["id"] == "Elise")


def test_elise_spider_form_in_data():
    c = _elise()
    fx = c["kit"]["effects"]
    assert fx["form_swap"] == 1 and fx["form_onhit_magic"] > 0 and fx["form_onhit_heal"] > 0
    ab = {a["slot"]: a for a in c["abilities"]}
    assert [v["name"] for s in "QWE" for v in ab[s]["variants"]] == ["EliseSpiderQCast", "EliseSpiderW", "EliseSpiderEInitial"]
    bite = ab["Q"]["variants"][0]
    assert {h["target"] for h in bite["hits"]} == {"flat", "target_missing_hp"} and bite["cost"] == 0
    assert ab["W"]["variants"][0]["buff"]["as"] > 1
    assert ab["R"]["pet"]["count"] == 5 and ab["R"]["hits"] == []


def _summary(run_sim, extra):
    out = run_sim("mayhem_sim", extra + ["--champ", "Elise", "--items", "ludens,rabadons,shadowflame", "--trials", "100",
                                         "--seed", "7", "--json"], check=True)
    return json.loads(out.stdout)["builds"][0]["summary"]


def test_spider_form_fights(run_sim, tmp_path):
    """With the form, R's share (spider attacks' bonus damage and spiderlings) is real and she heals; without it
    (Human Form only) R does nothing and she deals less. She turns spider only when jumped on or catching someone out
    (form_ranged), so the gain is smaller than when she swapped whenever R was up."""
    data = tmp_path
    for name in ("items", "augments", "augment_pools"):
        (data / f"{name}.json").symlink_to(DATA_DIR / f"{name}.json")
    champs = load_json(DATA_DIR / "champions.json")
    for c in champs["champions"]:
        if c["id"] == "Elise":  # Human Form only, as before Spider Form was modelled
            del c["kit"]
            for a in c["abilities"]:
                a.pop("variants", None)
                a.pop("pet", None)
    (data / "champions.json").write_text(json.dumps(champs))
    spider = _summary(run_sim, [])
    human = _summary(run_sim, ["--game-data", str(data)])
    assert spider["share_by_source"]["R"] > 0.1 and spider["healing"] > 0
    assert human["share_by_source"]["R"] == 0
    assert spider["damage_per_fight"] > human["damage_per_fight"]


def test_jayce_cannon_form_in_data():
    """Jayce's Transform: Mercury Hammer's Q, W and E are the slots' own abilities, Mercury Cannon's are the variants,
    and fights open in Cannon Form."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Jayce")
    assert c["kit"]["effects"]["form_swap"] == 1 and c["kit"]["effects"]["form_start"] == 1
    ab = {a["slot"]: a for a in c["abilities"]}
    assert [ab[s]["name"] for s in "QWE"] == ["JayceToTheSkies", "JayceStaticField", "JayceThunderingBlow"]
    assert [v["name"] for s in "QWE" for v in ab[s]["variants"]] == ["JayceShockBlast", "JayceHyperCharge", "JayceAccelerationGate"]
    assert ab["Q"]["variants"][0]["hits"][0]["type"] == "physical"
    assert ab["W"]["variants"][0]["buff"]["attacks"] == 3 and ab["W"]["variants"][0]["attack_reset"]


def test_two_form_ranged_rule_in_data():
    """Nico (2026-12-06): two-form champions poke in the ranged form and go melee only when jumped on or catching an
    enemy out. form_ranged names the ranged form (1 = base form, Elise; 2 = toggled form, Jayce's Cannon) and
    form_attack_range the toggled form's attack range (Jayce 125 + RangedFormRangeIncrease 375)."""
    champs = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
    assert champs["Elise"]["kit"]["effects"]["form_ranged"] == 1
    assert champs["Elise"]["kit"]["effects"]["form_attack_range"] == 125
    assert champs["Jayce"]["kit"]["effects"]["form_ranged"] == 2
    assert champs["Jayce"]["kit"]["effects"]["form_attack_range"] == 500


def _jayce_without(run_sim, tmp_path, key, build=None):
    data = tmp_path
    for name in ("items", "augments", "augment_pools"):
        (data / f"{name}.json").symlink_to(DATA_DIR / f"{name}.json")
    champs = load_json(DATA_DIR / "champions.json")
    for c in champs["champions"]:
        if c["id"] == "Jayce":
            c["kit"]["effects"].pop(key)
    (data / "champions.json").write_text(json.dumps(champs))
    return _jayce(run_sim, ["--game-data", str(data)], build)


def _jayce(run_sim, extra, build=None):
    """Jayce's first build: the build search's (build None) or the given one. Returns (summary, build).
    One enemy at a time (team_size=1): with several, enemies are in melee reach often enough that Cannon Form's
    range no longer shows in his attack share, which is what these checks are about."""
    fixed = ["--items", ",".join(build["items"]), "--augs", ",".join(build["augments"])] if build else []
    out = run_sim("mayhem_sim", extra + fixed + ["--champ", "Jayce", "--trials", "100", "--seed", "7", "--json",
                                                 "--set", "team_size=1"], check=True)
    b = json.loads(out.stdout)["builds"][0]
    return b["summary"], b["build"]


def test_jayce_cannon_range_and_hammer_on_engage(run_sim, tmp_path):
    """Cannon Form attacks from range, so his attacks land more than with melee range in both forms; and under the
    form rule he still takes Hammer when engaged (its magic damage stays a real share). Both runs fight with the same
    build, the form rule's pick: comparing each run's own pick measured the build search, not the range (16.24 put
    Surge Field in his pool and the melee-range search found a stronger build of its own, 2026-12-11)."""
    rule, build = _jayce(run_sim, [])
    melee_cannon, _ = _jayce_without(run_sim, tmp_path, "form_attack_range", build)
    assert rule["share_by_source"]["Basic attacks"] > melee_cannon["share_by_source"]["Basic attacks"] + 0.05
    assert rule["damage_per_fight"] > melee_cannon["damage_per_fight"]
    assert rule["share_by_type"]["magic"] > 0.05


def test_viego_escapade_finishes(run_sim):
    """Viego with escAPADe at level 1 (seed 7) once ran forever: his possession took back more attack speed than a
    buff gave, the wind-up went negative and the clock ran backwards (fixed by buffs taking back exactly what they
    gave; attack speed is now floored and a fight stops if its clock goes back)."""
    out = run_sim("mayhem_sim", ["--champ", "Viego", "--items", "mercurys,ardent_censer", "--augs", "escapade",
                                 "--trials", "300", "--seed", "7", "--json", "--set", "level=1,enemy_level=1,team_size=5"],
                  check=True, timeout=60)
    assert '"champion": "Viego"' in out.stdout
