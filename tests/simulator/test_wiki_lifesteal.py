"""Abilities and innates whose damage applies life steal, per the League wiki's kit text (data/wiki/kit_facts.py
"lifesteal" -> tools/build_champion_pool.py lifesteal_eff). The simulator heals from them like an attack."""
import json
import os

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
CH = {c["id"]: c for c in json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json"), encoding="utf-8"))["champions"]}
FACTS = json.load(open(os.path.join(ROOT, "data", "wiki", "kit_facts.json"), encoding="utf-8"))["champions"]


def eff(champ, slot):
    return next((a.get("lifesteal_eff", 0) for a in CH[champ]["abilities"] if a["slot"] == slot), 0)


def fact(champ, slot):
    return next((a.get("lifesteal") for a in FACTS[champ]["abilities"] if a["slot"] == slot and a.get("lifesteal")), None)


def test_wiki_sentences():
    # "applies life steal at 50% effectiveness"
    assert fact("Smolder", "Q")["effectiveness"] == 50
    # "benefits from life steal ... but not spell vamp": the "not" is about spell vamp
    assert fact("Ezreal", "Q")
    # "can ... apply life steal (the bonus damage cannot do either)": the modeled bonus damage doesn't
    assert fact("Vi", "W") is None
    # "Will not apply life steal"
    assert fact("Urgot", "P") is None


def test_abilities_heal():
    assert eff("Smolder", "Q") == 0.5
    for champ, slot in (("Samira", "Q"), ("Samira", "R"), ("Warwick", "Q"), ("Warwick", "R"), ("Ezreal", "Q")):
        assert eff(champ, slot) == 1.0, (champ, slot)
    # Takedown (cougar Q) applies it; Javelin Toss, the Q modeled, doesn't
    assert eff("Nidalee", "Q") == 0
    assert eff("Vi", "W") == 0


def test_innates_heal():
    assert all(p.get("lifesteal_eff") == 1.0 for p in CH["Riven"]["passives"])
    # The wiki's life steal sentence for Samira is about the immobilized-target bolts, not her blade's magic damage.
    assert not any(p.get("lifesteal_eff") for p in CH["Samira"]["passives"])
