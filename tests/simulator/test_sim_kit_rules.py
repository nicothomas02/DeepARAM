"""Kit rules from the game data that change how an ability's parts land (checked 2026-12-06).

Yasuo's Steel Tempest and Yone's Mortal Steel knock up only on their third cast (YasuoQ3Wrapper, YoneQ3): cc_every 3.
Yasuo's Last Breath needs an airborne target (needs_airborne), and their Q crits spare BaseDamage (no_crit_flat)."""
from __future__ import annotations

import json

from sim_paths import DATA_DIR, load_json


def _q(champ):
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == champ)
    return next(a for a in c["abilities"] if a["slot"] == "Q")


def test_third_q_knocks_up():
    for champ in ("Yasuo", "Yone"):
        q = _q(champ)
        assert q["cc"]["type"] == "knockup" and q["cc_every"] == 3, champ


def test_yasuo_last_breath_needs_airborne_and_q_crit_spares_base():
    """Last Breath is cast only on an airborne enemy; a Steel Tempest / Mortal Steel crit multiplies only the AD
    part (TotalDamageCrit = BaseDamage + AD x crit damage), so BaseDamage is kept out of the crit."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Yasuo")
    r = next(a for a in c["abilities"] if a["slot"] == "R")
    assert r["needs_airborne"] is True
    for champ in ("Yasuo", "Yone"):
        q = _q(champ)
        assert q["can_crit"] and q["no_crit_flat"] > 100, champ


def test_nocturne_paranoia_dashes_onto_one_champion():
    """Paranoia's damage is the recast (NocturneParanoia2), a dash onto one champion; the 1500 radius is only the
    darkness around Nocturne, so it must not hit every enemy in it."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Nocturne")
    r = next(a for a in c["abilities"] if a["slot"] == "R")
    assert r["geometry"]["shape"] == "single" and r["area"] == "single"
    assert r["geometry"]["range"] >= 4000 and r["geometry"]["move"] == "dash"


def test_karthus_requiem_counts_four_hits_once():
    """Requiem hits every living enemy anywhere (about 4 of 5): counted as 4 hits on the main target, not as an
    area around Karthus that would give each nearby enemy all 4."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Karthus")
    r = next(a for a in c["abilities"] if a["slot"] == "R")
    assert r["geometry"]["shape"] == "single" and r["geometry"]["range"] >= 20000


def test_zed_shadow_shuriken_only_while_a_shadow_lasts():
    """The shadow's Razor Shuriken (PassThroughDamage, 60%) lands only while W's or R's shadow is out."""
    q = _q("Zed")
    h = next(h for h in q["hits"] if h["calc"].startswith("PassThroughDamage"))
    assert h["while"] == "WR"


def test_kennen_surge_needs_a_mark():
    """Electrical Surge's active strikes only enemies with Mark of the Storm (6 s, KennenPassive MarkDuration)."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Kennen")
    w = next(a for a in c["abilities"] if a["slot"] == "W")
    assert w["needs_hit"] == 6


def test_ivern_daisy_has_health():
    """Daisy has 4400 (+50% AP) Health at level 18 (TotalDaisyHP), so she can fall in a fight."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Ivern")
    r = next(a for a in c["abilities"] if a["slot"] == "R")
    assert r["pet"]["hp"] == {"const": 4400.0, "ap": 0.5}


def test_one_target_barrages_hit_one_enemy():
    """Royal Maelstrom's strikes and Flap's shots each go to one enemy (the lowest-health one near), not to every
    enemy around the caster."""
    cs = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
    for champ in ("Belveth", "Smolder"):
        e = next(a for a in cs[champ]["abilities"] if a["slot"] == "E")
        assert e["geometry"]["shape"] == "single" and e["geometry"]["range"] == 500, champ


def test_mel_radiant_volley_counts_all_missiles():
    """Radiant Volley's 10 missiles: the whole volley (TotalDamageTT) counts, not only the first hit."""
    q = _q("Mel")
    assert [h["calc"] for h in q["hits"]] == ["TotalDamageTT"]


def test_ksante_mark_deals_max_health_damage():
    """Dauntless Instinct's mark pop is 12 plus 2% (at 18) of the target's max Health, not the flat part alone."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "KSante")
    hits = c["passives"][0]["hits"]
    assert any(h["target"] == "target_max_hp" and h["scaling"]["const"] == 0.02 for h in hits)


def test_smolder_dragon_practice_stacks(run_sim):
    """Dragon Practice (client text 16.24): Q, W's explosion and E's shots deal magic damage per stack on top
    (QDamagePerStack 0.25, WDamagePerStack 0.55, EDamagePerStack 0.08 a shot), and Q burns for true damage only from
    225 stacks (StackTier3). Stacks come from the fight's game minute (kit ability_stacks_pm, fitted on his archived
    games), so magic grows with level and the burn needs more stacks than 18 minutes give, unless Stackosaurus Rex adds them."""
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Smolder")
    q = _q("Smolder")
    burn = next(h for h in q["hits"] if h["calc"] == "Tier3_Burn")
    assert burn["min_stacks"] == 225 and burn["per_stack"]["const"] == 5e-05
    assert any(h["type"] == "magic" and h["per_stack"]["const"] == 0.25 for h in q["hits"])
    assert c["kit"]["effects"]["ability_stacks_pm"] > 0

    def types(level, augs=""):
        args = ["--champ", "Smolder", "--items", "infinity_edge", "--trials", 100, "--seed", 7, "--json", "--set", f"level={level}"]
        if augs:
            args += ["--augs", augs]
        return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]["share_by_type"]

    early, late = types(8), types(18)
    assert 0 < early["magic"] < late["magic"]
    assert late["true"] < 0.02
    assert types(18, "stackosaurus_rex")["true"] > 0.1
