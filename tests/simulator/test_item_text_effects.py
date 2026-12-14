"""Item effects the client text names that the simulator left out (audit 2026-12-10), read from the item bin.

- Maw of Malmortius: "Lifeline ... and 10% Omnivamp until end of combat" (BuffVamp).
- Hollow Radiance: "Desolate: Killing an enemy deals magic damage around them" (ChampProcDPSMultiplier x Immolate).
- Force of Nature: "Gain 70 Magic Resist ... after taking magic damage from Champions 8 times" (BonusMagicResist,
  MaxStacks, a stack at most every StackRefreshTimer).
- Overlord's Bloodmail: "Retribution: Gain up to 10% increased Attack Damage based on your percent missing Health"
  (MissingHealthAD, full at MissingHealthThreshold missing).
- Dead Man's Plate: "Your next Attack discharges built up Move Speed to deal bonus physical damage" (BonusDamagePerStack x
  MaxStacks + MaxStacksADRatio base AD), on the fight's first attack after walking in.
- Umbral Glaive: "After being unseen by enemies briefly, your next attack against a champion deals an additional true
  damage" (MeleeDamage / RangedDamage per Lethality), on the fight's first attack.
- Quicksilver Sash, Mercurial Scimitar: "Removes all crowd control debuffs (excluding Airborne)" (Cooldown).
"""
from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "simulator" / "data"


def _items():
    return json.loads((DATA / "items.json").read_text())["items"]


def test_maw_and_force_of_nature_effects_come_from_the_bin():
    items = _items()
    assert items["maw"]["effects"]["lifeline_omnivamp"] > 0
    fon = items["force_of_nature"]["effects"]
    assert fon["steadfast_mr"] > 0 and fon["steadfast_stacks"] > 0


def test_maws_lifeline_heals_afterwards(run_json):
    args = ["--champ", "Darius", "--allies", "Ezreal,Garen,Lux,Sona", "--team5", "--trials", "600", "--seed", "1", "--json"]

    def healing(items):
        return run_json("mayhem_sim", [*args, "--items", items])["members"][0]["summary"]["healing"]

    with_maw = healing("plated,sundered_sky,maw,deaths_dance,black_cleaver,spirit_visage")
    assert with_maw > 0


def test_hollow_radiance_desolate_from_the_bin():
    eff = _items()["hollow_radiance"]["effects"]
    assert eff["desolate_mult"] > 0 and eff["desolate_radius"] > 0


def test_opener_and_retribution_effects_from_the_bin():
    items = _items()
    assert items["overlords_bloodmail"]["effects"]["ad_missing_pct"] > 0
    assert 0 < items["overlords_bloodmail"]["effects"]["ad_missing_at"] <= 1
    dmp = items["dead_mans"]["effects"]
    assert dmp["shipwreck_flat"] > 0 and dmp["shipwreck_base_ad"] > 0
    umbral = items["umbral_glaive"]["effects"]
    assert umbral["nightstalker_leth"] > umbral["nightstalker_leth~ranged"] > 0


def test_dead_mans_plate_adds_item_damage(run_json):
    args = ["--champ", "Malphite", "--allies", "Ezreal,Garen,Lux,Sona", "--team", "Annie,Darius,Janna,Jinx,Brand",
            "--team5", "--trials", "600", "--seed", "1", "--json"]

    def items_share(items):
        out = run_json("mayhem_sim", [*args, "--items", items])
        return out["members"][0]["summary"]["share_by_source"]["Items and augments"]

    with_dmp = items_share("sunfire,dead_mans,thornmail,force_of_nature,jaksho,plated")
    without = items_share("sunfire,randuins,thornmail,force_of_nature,jaksho,plated")
    assert with_dmp > without


def test_quicksilver_cooldown_from_the_bin():
    items = _items()
    assert items["quicksilver_sash"]["effects"]["qss_cd"] > 0
    assert items["mercurial_scimitar"]["effects"]["qss_cd"] > 0
