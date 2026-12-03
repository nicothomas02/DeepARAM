"""Untargetability, stasis, invulnerability and stealth (simulator/data/targetability.json, tools/build_targetability.py;
README.md "Targetability"), from the League wiki's rules:

- untargetable: nothing new can target or hit it (attacks, targeted spells, skillshots, areas); targeted missiles already
  on their way are destroyed unless the ability keeps them; damage over time keeps going
- stasis: untargetable and invulnerable, and it can't act
- invulnerable: no damage, but still a target
- invisible / camouflage: can't be picked as a target (camouflage: unless an enemy champion is close); skillshots and
  areas still hit it; attacking or casting breaks it
"""
from __future__ import annotations

import json

import pytest

from sim_paths import DATA_DIR, REPO, load_json

TG = load_json(DATA_DIR / "targetability.json")
KITS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
SWEEP = load_json(REPO / "tests/simulator/fixtures/ability_sweep_stealth_16.23.json")["rows"]
STATES = set(TG["states"])
FIXED = ["--seed", "7", "--allies", ""]


def _trace(run_sim, tmp_path, champ, items, augs="", team=None):
    out = tmp_path / f"{champ}.json"
    args = ["--champ", champ, "--items", items, *FIXED, "--trace", out]
    if augs:
        args += ["--augs", augs]
    if team:
        args += ["--team", team]
    run_sim("mayhem_sim", args, timeout=180, check=True)
    return json.loads(out.read_text(encoding="utf-8"))["events"]


def _windows(events, kinds, uid=-1):
    return [(e["t"], e["a"]) for e in events if e["k"] == "veil" and e.get("u", -1) == uid and e["x"] in kinds]


# --- the data ---------------------------------------------------------------------------------------------------


def test_every_entry_names_the_kits_own_spell():
    for champ, slots in TG["abilities"].items():
        kit = {a["slot"]: a for a in KITS[champ]["abilities"]}
        for slot, v in slots.items():
            assert slot in kit, f"{champ} {slot}: no such slot in the kit"
            assert kit[slot]["name"] == v["spell"], f"{champ} {slot}: kit has {kit[slot]['name']}, table {v['spell']}"
            assert v["state"] in STATES, (champ, slot)
            assert v["duration"] == "cc" or v["duration"] > 0, (champ, slot)
            assert v["source"] in ("wiki", "client") and v["why"], (champ, slot)
            if v["state"] == "camouflage":
                assert v.get("detect", 0) > 0, f"{champ} {slot}: camouflage needs a detection radius"


def test_every_stealth_lead_of_the_sweep_is_modeled_or_explained():
    """The 41 "stealth" rows of the ability sweep (tools/ability_sweep.py, 16.23): each slot carries its state, or the
    data says why it doesn't."""
    during = {(c, v["during"]) for c, slots in TG["abilities"].items() for v in slots.values() if v.get("during")}
    missing = []
    for row in SWEEP:
        key = (row["champion"], row["slot"])
        if key[1] in TG["abilities"].get(key[0], {}) or key in during or key[1] in TG["not_modeled"].get(key[0], {}):
            continue
        missing.append(key)
    assert not missing, f"sweep leads with no state and no reason: {sorted(set(missing))}"


def test_revives_are_death_cheats_of_the_kit():
    for champ in TG["revives"]:
        assert champ in KITS, champ


def test_the_simulator_loads_the_states(run_sim):
    """A kit whose slot changed under the table fails to load, so a run that works has every state on its ability;
    slots that do nothing but the state (Pyke W, Gwen W, Twitch Q) are kept and cast."""
    for champ in ("Pyke", "Gwen", "Twitch"):
        out = run_sim("mayhem_sim", ["--kit", champ], check=True).stdout
        slot = next(iter(TG["abilities"][champ]))
        assert f"  {slot} {TG['abilities'][champ][slot]['spell']}" in out, out


# --- the fight ----------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("champ,items", [
    ("Fizz", "sorcerers,ludens,shadowflame,rabadons,void_staff"),
    ("Zed", "ionian,youmuus,eclipse,seryldas,edge_of_night"),
    ("Ekko", "sorcerers,ludens,shadowflame,rabadons,void_staff"),
    ("Vladimir", "sorcerers,liandrys,rabadons,riftmaker,void_staff"),
])
def test_no_damage_taken_while_untargetable_or_in_stasis(run_sim, tmp_path, champ, items):
    """Within the state nothing new reaches you: enemies' attacks and steady damage stop, their abilities are held
    (or, cast as you vanished, miss). The champion's own Health record ("self") never shows damage taken inside it."""
    ev = _trace(run_sim, tmp_path, champ, items)
    wins = _windows(ev, {"untargetable", "stasis"})
    assert wins, f"{champ} never used its state"
    selfs = [e for e in ev if e["k"] == "self"]
    for a, b in wins:
        before = [e["tk"] for e in selfs if e["t"] <= a + 1e-6]
        inside = [e["tk"] for e in selfs if a + 1e-6 < e["t"] < b - 1e-6]
        if before and inside:
            assert max(inside) <= before[-1] + 1e-6, f"{champ}: damage taken between {a} and {b}"


def test_enemy_states_stop_your_hits(run_sim, tmp_path):
    """An enemy's own Fizz E or Vladimir W makes it untargetable: none of your attacks or abilities hit it then
    (Ahri has no damage over time in this build, which would keep ticking)."""
    ev = _trace(run_sim, tmp_path, "Ahri", "sorcerers,ludens,shadowflame,rabadons,void_staff",
                team="Vladimir,Fizz,Zed,Ekko,Kayle")
    uids = {e["u"]: e["x"] for e in ev if e["k"] == "spawn"}
    veiled = [(e["u"], e["t"], e["a"]) for e in ev if e["k"] == "veil" and e.get("u", -1) >= 0
              and e["x"] in ("untargetable", "stasis")]
    assert {uids[u] for u, _, _ in veiled} & {"Vladimir", "Fizz"}, veiled
    for u, a, b in veiled:
        hits = [e for e in ev if e["k"] == "damage" and e["u"] == u and a + 1e-6 < e["t"] < b - 1e-6]
        assert not hits, f"{uids[u]} hit while untargetable: {hits[:3]}"


def test_kayle_r_is_held_for_low_health(run_sim, tmp_path):
    """Divine Judgment is held like Zhonya's for the moment Health is seen low (Rules::stasisHp), and no damage is taken
    while it lasts."""
    ev = _trace(run_sim, tmp_path, "Kayle", "berserkers,nashors,rageblade,lich_bane,rabadons")
    wins = _windows(ev, {"invulnerable"})
    assert wins, "Kayle never used her ultimate"
    selfs = [e for e in ev if e["k"] == "self"]
    a, b = wins[0]
    hp = [e["hp"] / e["max"] for e in selfs if e["t"] <= a + 1e-6][-1]
    assert hp < 0.5, f"pressed at {hp:.0%} Health"
    before = [e["tk"] for e in selfs if e["t"] <= a + 1e-6][-1]
    assert all(e["tk"] <= before + 1e-6 for e in selfs if a + 1e-6 < e["t"] < b - 1e-6)


def test_stealth_breaks_when_you_attack_or_cast(run_sim, tmp_path):
    """Shaco's Deceive: invisible until he attacks or casts (Jack in the Box and Hallucinate don't break it)."""
    ev = _trace(run_sim, tmp_path, "Shaco", "berserkers,kraken,botrk,rageblade,terminus")
    veils = [e for e in ev if e["k"] == "veil" and e.get("u", -1) == -1 and e["x"] == "invisible"]
    unveils = [e["t"] for e in ev if e["k"] == "unveil" and e.get("u", -1) == -1]
    assert veils and unveils
    for v in veils:
        assert any(v["t"] - 1e-6 <= t <= v["a"] + 1e-6 for t in unveils) or v["a"] >= ev[-1]["t"]
