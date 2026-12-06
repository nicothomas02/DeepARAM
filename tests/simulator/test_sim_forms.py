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
    (Human Form only) R does nothing and she deals less."""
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
    assert spider["damage_per_fight"] > human["damage_per_fight"] * 1.2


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
