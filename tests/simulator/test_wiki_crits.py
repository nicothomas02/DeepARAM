"""Abilities the League wiki says crit with the attack they empower (kit text "affected by critical strike
modifiers", "can critically strike"): the simulator crits them like an attack (can_crit). Abilities where only part
of the modeled damage crits (Briar W's cleave but not Snack Attack, Bel'Veth Q's first target, Pantheon W's empowered strikes, Yunara Q's spread attacks)
or whose critting part isn't modeled (Gangplank E's attack, Miss Fortune Q's bounce, Kennen W's passive) stay off
until hits carry their own crit flag."""
import json
import os

SIM = os.path.join(os.path.dirname(__file__), "..", "..", "simulator", "data")
CRITS = [("Nasus", "Q"), ("RekSai", "Q"), ("Vi", "E")]
PARTIAL = [("Briar", "W"), ("Belveth", "Q"), ("Pantheon", "W"), ("Yunara", "Q"), ("Gangplank", "E"), ("MissFortune", "Q"), ("Kennen", "W")]


def _abilities(path):
    return {c["id"]: {a["slot"]: a for a in c["abilities"]}
            for c in json.load(open(os.path.join(SIM, path), encoding="utf-8"))["champions"]}


def test_wiki_crits_marked():
    for path in ("champions.json", os.path.join("pbe", "champions.json")):
        ab = _abilities(path)
        for champ, slot in CRITS:
            assert ab[champ][slot].get("can_crit") is True, (path, champ, slot)
        for champ, slot in PARTIAL:
            assert not ab[champ][slot].get("can_crit"), (path, champ, slot)


def test_overrides_cite_the_wiki():
    ov = json.load(open(os.path.join(SIM, "champion_overrides.json"), encoding="utf-8"))
    for champ, slot in CRITS:
        assert ov[champ][slot]["can_crit"] is True and "League wiki" in ov[champ][slot]["why"], (champ, slot)
