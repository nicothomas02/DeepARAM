"""Kit numbers checked against the League wiki in the champion deep review (2026-11-28).

Each fact is the level-18 value the simulator should use (rank 5 basic abilities, rank 3 ultimates,
or the game's own rank count), with the wiki text it comes from. A rebuild of champions.json
(simulator/tools/build_champion_pool.py) must keep them; a patch that changes one shows here first.
"""
from __future__ import annotations

import pytest

from sim_paths import DATA_DIR, load_json

CHAMPS = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
KIT = load_json(DATA_DIR / "kit_passives.json")


def ability(champ, slot):
    return next(a for a in CHAMPS[champ]["abilities"] if a["slot"] == slot)


# (champion, slot, path, expected, wiki)
FACTS = [
    ("Morgana", "R", "cc.duration", 2.0, "Soul Shackles: Stun Duration 1.5 to 2 seconds"),
    ("Seraphine", "E", "cc.amount", 0.99, "Beat Competition: slows by 99%"),
    ("Thresh", "Q", "cc.duration", 1.5, "Death Sentence: stun and reveal them for 1.5 seconds"),
    ("Lissandra", "Q", "cc.amount", 0.36, "Ice Shard: Slow 20 to 36%"),
    ("Lulu", "Q", "cc.amount", 0.4, "Glitterlance: slowing them by 80% decaying over 2 seconds (40% on average)"),
    ("Karma", "Q", "cc.amount", 0.4, "Inner Flame: slowing them by 40%"),
    ("Vex", "E", "cc.amount", 0.5, "Looming Darkness: Slow 30 to 50%"),
    ("Swain", "W", "cc.amount", 0.5, "Vision of Empire: slowing them by 50% for 1.5 seconds"),
    ("Swain", "R", "cc.amount", 0.25, "Demonflare: slows them by 50%, decaying over 1.5 seconds"),
    ("Janna", "W", "cc.amount", 0.36, "Zephyr: Slow 20 to 36% (+ 6% per 100 AP)"),
    ("Velkoz", "Q", "cc.amount", 0.35, "Plasma Fission: slows them by 70% decaying over a duration"),
    ("Velkoz", "R", "cc.amount", 0.2, "Life Form Disintegration Ray: slows them by 20%"),
    ("Ivern", "E", "cc.amount", 0.6, "Triggerseed: Slow 40 to 60%"),
    ("Ziggs", "E", "cc.amount", 0.5, "Hexplosive Minefield: Slow 10 to 50%"),
    ("Vladimir", "W", "cc.amount", 0.4, "Sanguine Pool: slowed by 40%"),
    ("Vladimir", "E", "cc.amount", 0.6, "Tides of Blood: Slow 40 to 60% (the 20% slow is on Vladimir himself)"),
    ("Karthus", "W", "cc.duration", 5.0, "Wall of Pain: become slowed for 5 seconds, decaying over the duration"),
    ("Ryze", "W", "cc.duration", 1.5, "Rune Prison: slowing them by 50% for 1.5 seconds; Flux: rooted instead"),
    ("Xerath", "E", "cc.duration", 1.5, "Shocking Orb: stun 0.75 to 2.25 s by distance (middle of the range)"),
    ("Hwei", "R", "cc.amount", 0.62, "Spiraling Despair: 10% per stack every 0.25 s, up to 12 stacks"),
    ("Jayce", "Q", "cc.amount", 0.6, "To the Skies!: Slow 35 to 60 (6 ranks)%"),
    ("TahmKench", "R", "cc.type", "suppress", "Devour: The target is suppressed while swallowed"),
    ("Karma", "R", "rank", 4, "Mantra: Karma starts with Mantra and ranks it at 6, 11 and 16"),
    ("Jayce", "Q", "rank", 6, "Jayce: his basic abilities each have 6 ranks"),
    ("Yuumi", "Q", "rank", 6, "Prowling Projectile: 6 ranks"),
    ("Karthus", "W", "debuff.mr_shred", 0.25, "Wall of Pain: inflicted with 25% magic resistance reduction"),
    ("Karthus", "W", "debuff.duration", 5.0, "Wall of Pain: for 5 seconds"),
    ("Vladimir", "R", "debuff.damage_taken", 0.1, "Hemoplague: increasing the damage they take from all sources by 10%"),
    ("Vladimir", "R", "debuff.duration", 4.0, "Hemoplague: infects enemies hit for 4 seconds"),
    ("Vladimir", "R", "debuff.own_hits", True, "Hemoplague amplifies itself for an actual damage of 350*1.1"),
    ("Vladimir", "R", "debuff.amp_true", False, "Hemoplague: true damage will however not be amplified (bug)"),
    ("Vladimir", "E", "geometry.shape", "circle", "Tides of Blood: a nova of 15 blood bolts around himself"),
    ("Vladimir", "E", "geometry.radius", 600.0, "Tides of Blood: 600 range of each blood missile"),
    ("Aurora", "E", "geometry.width", 175.0, "The Weirding: blasts energy in a line, width 175"),
    ("Aurora", "R", "cc.duration", 2.0, "Between Worlds: slow them by 30% for 2 seconds"),
    ("Aurora", "R", "geometry.move", "dash", "Between Worlds: Aurora leaps in the target direction"),
    ("Aurora", "W", "geometry.move", "dash", "Across the Veil: Aurora hops in the target direction"),
    ("Ryze", "Q", "hits.QDamageCalc.const", 310.0, "Overload: 75 to 155; Flux bonus 10 to 100% by Realm Warp's rank"),
]

# Abilities whose only slow is on the caster: no crowd control on enemies.
SELF_SLOWS = [("Varus", "Q", "Piercing Arrow: slowing himself while charging"),
              ("Xerath", "Q", "Arcanopulse: charges while being slowed")]


def get(a, path):
    head, *rest = path.split(".")
    if head == "hits":
        hit = next(h for h in a["hits"] if h["calc"] == rest[0])
        return hit["scaling"][rest[1]]
    v = a.get(head)
    for k in rest:
        v = (v or {}).get(k)
    return v


@pytest.mark.parametrize("champ,slot,path,want,wiki", FACTS, ids=[f"{f[0]}-{f[1]}-{f[2]}" for f in FACTS])
def test_wiki_fact(champ, slot, path, want, wiki):
    have = get(ability(champ, slot), path)
    if isinstance(want, float):
        assert have == pytest.approx(want, abs=1e-3), f"{champ} {slot} {path}: {have}, wiki: {wiki}"
    else:
        assert have == want, f"{champ} {slot} {path}: {have}, wiki: {wiki}"


@pytest.mark.parametrize("champ,slot,wiki", SELF_SLOWS, ids=[f"{s[0]}-{s[1]}" for s in SELF_SLOWS])
def test_self_slow_is_not_enemy_cc(champ, slot, wiki):
    assert ability(champ, slot).get("cc") is None, wiki


def test_level_scaled_passive_reads_level_18():
    # Lux's Illumination: 30 to 200 (+ 35% AP) from level 1 to 18 (values[i] is level i).
    hit = CHAMPS["Lux"]["passives"][0]["hits"][0]
    assert hit["scaling"]["const"] == pytest.approx(200.0)


def test_soul_and_pact_kits():
    # Thresh: "For each stack, Thresh gains 1 ability power and 1 bonus armor" (70 souls assumed).
    assert KIT["Thresh"]["stats"]["ap_l18"] == KIT["Thresh"]["stats"]["armor_l18"]
    # Vladimir's Crimson Pact: 3.333% bonus health as AP and 160% AP as bonus health.
    assert KIT["Vladimir"]["effects"] == {"hp_per_ap": 1.6, "ap_per_bonus_hp": 0.0333}


def test_no_slow_falls_back_to_the_default_by_accident():
    # Before the review, 84 slows sat at the parser's 30% default because "@Slow*-100@%" did not
    # match. A few are truly 30% (Renata E says so in plain text); a large count means it broke again.
    defaulted = [f"{c['id']} {a['slot']}" for c in CHAMPS.values() for a in c["abilities"]
                 if (a.get("cc") or {}).get("type") == "slow" and a["cc"].get("amount") == 0.3]
    assert len(defaulted) <= 30, defaulted
