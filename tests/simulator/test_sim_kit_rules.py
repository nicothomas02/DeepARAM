"""Kit rules from the game data that change how an ability's parts land (checked 2026-12-06).

Yasuo's Steel Tempest and Yone's Mortal Steel knock up only on their third cast (YasuoQ3Wrapper, YoneQ3): cc_every 3.
Yasuo's Last Breath needs an airborne target (needs_airborne), and their Q crits spare BaseDamage (no_crit_flat)."""
from __future__ import annotations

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


def test_cc_score_counts_slows_at_a_sixth(run_json):
    """cc_score is the game's crowd control score (match data timeCCingOthers): a slow's second counts 1/6, other crowd
    control 1. Rylai's Crystal Scepter adds mostly slow seconds, so it raises cc_seconds far more than cc_score (the
    missing-mechanic finder 2026-12-11 read raw seconds against the real score: Rylai's holders 6.6 points high)."""
    def cc(items):
        args = ["--champ", "Lillia", "--items", items, "--trials", 200, "--seed", 7, "--json", "--set", "level=14"]
        s = run_json("mayhem_sim", args)["builds"][0]["summary"]
        return s["cc_seconds"], s["cc_score"]
    raw0, score0 = cc("liandrys,ludens,shadowflame")
    raw1, score1 = cc("rylais,liandrys,ludens")
    assert score0 < raw0 and score1 < raw1
    assert raw1 - raw0 > 3 * (score1 - score0) > 0


def test_hits_after_a_cheated_death_are_not_mitigated(run_json):
    """Karthus' Death Defied: enemy hits while he is a zombie don't count as damage mitigated (the game counts none;
    real Karthus players' mitigated share ran 45 points under a simulator that counted them, 5,447 a fight against
    1,821 taken). The same holds for revives, Totentanz and Hellbent; ultimates that keep you up still count."""
    args = ["--champ", "Karthus", "--trials", 200, "--seed", 7, "--json", "--set", "level=14"]
    s = run_json("mayhem_sim", args)["builds"][0]["summary"]
    assert s["damage_mitigated"] < s["damage_taken"]
