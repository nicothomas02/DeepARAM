"""The Simulator's augments against the League wiki's augment text (data/wiki/mayhem_augments.json and
mayhem_augment_notes.json, from Module:MayhemAugmentData via data/wiki/mayhem_augments.py).

The client files (tools/build_augments.py) set the numbers; these tests check the rules the wiki spells out
and the numbers can't: what triggers an effect, and the melee/ranged split.
"""
from __future__ import annotations

import json
import re

import pytest

from sim_paths import DATA_DIR, REPO, load_json

WIKI = load_json(REPO / "data/wiki/mayhem_augments.json")
NOTES = load_json(REPO / "data/wiki/mayhem_augment_notes.json")
SIM = load_json(DATA_DIR / "augments.json")["augments"]
ATTACK, ABILITY, HIT, IMMOBILIZE, DASH, TIMER, BOUND, CHANNEL = 1, 2, 3, 5, 6, 7, 10, 11


def norm(name):
    n = name.lower()
    for p in ("pentakill: ", "quest: "):
        n = n.replace(p, "")
    return n.rstrip("!")


WIKI_BY = {norm(k): v for k, v in WIKI.items()}
NOTES_BY = {norm(k): v for k, v in NOTES.items()}


def wiki(a):
    return WIKI_BY.get(norm(a["name"]), "")


# The wiki's opening words -> the trigger the simulator must use (trig_on codes, tools/augment_effects.py).
TRIGGER_WORDS = [
    (r"^(Basic attacks or abilities|Damaging basic attacks or abilities|Your damaging basic attacks and abilities"
     r"|Basic attacks on-hit and ability hits)", {HIT}),
    (r"^(Basic attacks on-hit|Your basic attacks|Your next basic attack|Basic attacks against|After casting an ability, "
     r"your next basic attack)", {ATTACK}),
    (r"^(Damaging abilities|Hitting an enemy champion with an ability|Your abilities apply on-hit|Dealing damage to an "
     r"enemy champion with two separate abilities|Your ability hits)", {ABILITY, BOUND}),
    (r"^Immobilizing or grounding", {IMMOBILIZE}),
    (r"^(Dashing or blinking|After dashing)", {DASH}),
    (r"^(Automatically cast|While in combat, automatically cast|Surrounds you)", {TIMER}),
    (r"^For every second that you channel", {CHANNEL}),
]


def trig_augments():
    return [(k, a) for k, a in SIM.items() if "trig_on" in (a.get("effects") or {})]


@pytest.mark.parametrize("key,aug", trig_augments(), ids=[k for k, _ in trig_augments()])
def test_trigger_matches_wiki_wording(key, aug):
    text = wiki(aug)
    for pattern, allowed in TRIGGER_WORDS:
        if re.search(pattern, text):
            assert aug["effects"]["trig_on"] in allowed, f"{aug['name']}: wiki says '{text[:80]}...'"
            return
    pytest.skip("no trigger wording the test reads")


def test_trigger_wording_covers_most_augments():
    """Guard against the wording table going stale: most triggered augments are checked."""
    read = sum(1 for _, a in trig_augments() if any(re.search(p, wiki(a)) for p, _ in TRIGGER_WORDS))
    assert read >= 25, read


def test_twin_fire_fires_on_abilities():
    # Wiki: "Damaging abilities against enemy champions launch..."; client tooltip: "On ability damage". It was
    # modeled on attacks before.
    assert SIM["twin_fire"]["effects"]["trig_on"] == ABILITY


MELEE_RANGED = re.compile(r"(\d+(?:\.\d+)?)%? (?:to \d+(?:\.\d+)?%? )?\(melee\) / (\d+(?:\.\d+)?)%? (?:to \d+(?:\.\d+)?%? )?\(ranged\)")
RANGED_KEYS = re.compile(r"(_ranged|__ranged)")


@pytest.mark.parametrize("key", sorted(k for k, a in SIM.items() if MELEE_RANGED.search(wiki(a))))
def test_melee_ranged_split_is_modeled(key):
    """An augment the wiki gives melee and ranged values must carry a ranged value in the simulator, or no effect."""
    a = SIM[key]
    fx = {**(a.get("stats") or {}), **(a.get("effects") or {})}
    if not fx:
        pytest.skip("no effect in the simulator")
    assert any(RANGED_KEYS.search(k) for k in fx), f"{a['name']}: {MELEE_RANGED.search(wiki(a)).group(0)}"


@pytest.mark.parametrize("key,field", [("the_boom_and_the_bass", "trig_ranged"), ("takeem_down_down_down", "trig_ranged"),
                                       ("third_times_the_harm", "trig_ranged"), ("juiced", "onhit_mana_ranged")])
def test_ranged_share_matches_wiki(key, field):
    """The ranged share (client mRangedMultiplier) equals the wiki's ranged/melee ratio."""
    m = MELEE_RANGED.search(wiki(SIM[key]))
    assert m, key
    melee, ranged = float(m.group(1)), float(m.group(2))
    assert SIM[key]["effects"][field] == pytest.approx(ranged / melee, abs=0.01)


def test_symphony_of_war_ranged_values_match_wiki_notes():
    notes = " ".join(NOTES_BY["symphony of war"])
    m = re.search(r"13% to 18% \(melee\) / 8% to 12% \(ranged\)", notes)
    assert m, notes
    fx = SIM["symphony_of_war"]["effects"]
    assert (fx["stack_as_l1"], fx["stack_as_l18"]) == (0.13, 0.18)
    assert (fx["stack_as__ranged_l1"], fx["stack_as__ranged_l18"]) == (0.08, 0.12)
    assert "10% (melee) / 8% (ranged)" in notes
    assert (fx["stack2_full_vamp"], fx["stack2_full_vamp__ranged"]) == (0.1, 0.08)


def test_endless_decimation_inner_ring():
    text = wiki(SIM["endless_decimation"])
    assert "460 radius" in text and "240 inner radius" in text and "50% damage" in text
    fx = SIM["endless_decimation"]["effects"]
    assert (fx["trig_around_me"], fx["trig_inner_radius"], fx["trig_inner_scale"]) == (460, 240, 0.5)
    assert "minimum of 3 seconds" in text and fx["trig_cd_min"] == 3


def test_jeweled_gauntlet_crit_per_ap():
    assert "25% (+ 4.5% per 100 AP) critical strike chance" in wiki(SIM["jeweled_gauntlet"])
    assert SIM["jeweled_gauntlet"]["effects"]["crit_per_ap"] == pytest.approx(0.045 / 100)


def test_burn_sources_count_for_infernal_conduit():
    """Wiki notes: Firebrand, Infernal Conduit and Pressure Cooker are Burn sources for its cooldown cut."""
    line = next(n for n in NOTES_BY["infernal conduit"] if n.startswith("Eligible Augments for Burn"))
    for name in re.split(r",\s*", line.split(":", 1)[1]):
        key = next(k for k, a in SIM.items() if norm(a["name"]) == norm(name.strip()))
        fx = SIM[key].get("effects") or {}
        assert fx.get("trig_burn_ticks", 0) > 0 or fx.get("conduit_duration", 0) > 0, name


def test_wiki_text_has_no_markup_left():
    """The scraper turns every template into text and keeps its numbers (no {{...}}, file links or pipes)."""
    for name, text in list(WIKI.items()) + [(k, " ".join(v)) for k, v in NOTES.items()]:
        assert not re.search(r"\{\{|\}\}|\|link=|\dpx\||\[\[", text), name
    assert "50 to 175 (melee) / 25 to 87.5 (ranged) (by level)" in WIKI["The Boom and the Bass"]
    assert "44 to 320 (by level) (+ 140% bonus AD) (+ 76% AP)" in WIKI["Light 'em Up!"]
    assert "Pressure Cooker" in WIKI  # the module's last entry



# Abilities that already crit, per the site's wiki kit rows (web/src/data/kit-interactions-wiki.json, from
# data/wiki/kit_facts.py: Jeweled Gauntlet rows on abilities whose whole damage can crit), plus two the simulator adds:
SIM_ONLY_CRITS = {
    ("MasterYi", "Q"): "Alpha Strike can critically strike",  # client text; the wiki rows skip it (it names a monster bonus)
    ("Talon", "Q"): "critically strikes",  # the simulator's Q is its melee crit version (CriticalDamage)
}
KIT_ROWS = REPO / "web/src/data/kit-interactions-wiki.json"
CHAMP_TEXT = REPO / "web/public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1/champions"


def test_jeweled_skips_abilities_that_already_crit():
    """Wiki notes: Jeweled Gauntlet (and Jeweled Bracelet, for the ultimate) has no effect on an ability that can
    already critically strike. Those abilities carry crits (champion_overrides.json); the simulator skips them."""
    assert "Jeweled Gauntlet has no effect on abilities that can already critically strike." in NOTES_BY["jeweled gauntlet"]
    assert any("can already critically strike" in n for n in NOTES_BY["jeweled bracelet"])
    if not KIT_ROWS.exists():
        pytest.skip("wiki kit rows come with main (PR #822)")
    champs = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
    slots = {cid: {a["slot"] for a in c["abilities"]} for cid, c in champs.items()}
    rows = load_json(KIT_ROWS)
    rows = rows["interactions"] if isinstance(rows, dict) else rows
    wiki = {(r["champion"], k) for r in rows if r["augment"] == 1048 for k in r["keys"] if k in slots.get(r["champion"], ())}
    flagged = {(cid, a["slot"]) for cid, c in champs.items() for a in c["abilities"] if a.get("crits")}
    assert len(wiki) >= 15, wiki
    assert flagged == wiki | set(SIM_ONLY_CRITS)
    text = {c["alias"]: c for c in map(load_json, CHAMP_TEXT.glob("[0-9]*.json"))}
    for (cid, slot), words in SIM_ONLY_CRITS.items():
        spell = next(s for s in text[cid]["spells"] if s["spellKey"].upper() == slot)
        assert words in re.sub(r"<[^>]+>", "", f"{spell.get('dynamicDescription')} {spell.get('description')}"), (cid, slot)


# On-hit wording (Nico 2026-11-25, interaction sweep): "basic attacks on-hit" and "deal ... on-hit" are on-hit effects,
# so they apply again with every extra on-hit application (Guinsoo's Phantom Hit, Double Tap, Dual Wield, Typhoon,
# Runaan's bolts, abilities that apply on-hit, Ethereal Weapon: champ.cpp onHitAgain). "Your next basic attack"
# (empowered once) and "basic attacks launch" (on-attack) are not.
ONHIT_WORDING = re.compile(r"[Bb]asic attacks on-hit|basic attacks deal [^.]*on-hit|basic attacks on-hit against")
NOT_ONHIT = re.compile(r"next basic attack")


def onhit_augments():
    out = []
    for k, a in SIM.items():
        fx = a.get("effects") or {}
        text = wiki(a)
        if not ONHIT_WORDING.search(text) or NOT_ONHIT.search(text.split(".")[0]):
            continue
        if fx.get("trig_on") in (ATTACK, HIT) or fx.get("stack_on") in (ATTACK, HIT):
            out.append(k)
    return out


@pytest.mark.parametrize("key", onhit_augments())
def test_onhit_augments_apply_again(key):
    fx = SIM[key]["effects"]
    flagged = (fx.get("trig_on") in (ATTACK, HIT) and fx.get("trig_onhit_aug")) or \
              (fx.get("stack_on") in (ATTACK, HIT) and fx.get("stack_onhit_aug"))
    assert flagged, f"{SIM[key]['name']}: the wiki calls it an on-hit effect: '{wiki(SIM[key])[:90]}...'"


def test_onhit_wording_finds_the_known_ones():
    keys = set(onhit_augments())
    assert {"firebrand", "third_times_the_harm", "light_em_up", "master_of_duality", "tap_dancer"} <= keys, keys


def test_boom_and_bass_does_not_apply_onhit_twice():
    # Its empowered attack deals bonus damage; the wiki doesn't say it applies on-hit effects again.
    assert "trig_onhit" not in SIM["the_boom_and_the_bass"]["effects"]


def test_bees_applies_onhit_four_times_at_40():
    text = wiki(SIM["bees"])
    assert "on-hit effects at 40% effectiveness every 0.5 seconds (4 times total)" in text
    fx = SIM["bees"]["effects"]
    assert (fx["trig_onhit"], fx["trig_onhit_times"]) == (0.4, 4)


def test_onhit_effects_data():
    """data/onhit_effects.json (tools/build_onhit_effects.py, League wiki): a few anchors from the wiki texts."""
    oh = load_json(DATA_DIR / "onhit_effects.json")
    assert oh["applies"]["Ezreal"]["Q"] == 1.0 and oh["applies"]["Urgot"]["W"] == 0.5 and oh["applies"]["Akshan"]["E"] == 0.25
    assert "Kayle" not in oh["applies"] and "Locke" not in oh["applies"]  # their empowered attack applies them itself
    assert "W" in oh["again"]["Vayne"] and "W" in oh["again"]["KogMaw"] and "E" in oh["again"]["Teemo"]
    assert "I" not in oh["again"].get("Jax", [])  # Relentless Assault doesn't interact with Phantom Hit
    assert oh["applies"]["MissFortune"]["Q"] == 1.0  # "applying on-attack effects to the primary ... and on-hit effects to both"
    assert "Zac" not in oh["applies"]  # Stretching Strikes "cannot critically strike nor apply on-hit effects"
    assert "Yunara" not in oh["applies"] and "Q" in oh["per_attack"]["Yunara"]  # per spread attack, not per cast
    # Master Yi Q (Nico 2026-11-30: model it from the wiki): the page's own variables give 75% on the first mark, then
    # 3 more marks on a lone target at 75% x 25% = 18.75%; they don't grant Double Strike stacks nor Q's own cooldown cut
    assert oh["applies"]["MasterYi"]["Q"] == 0.75 and oh["repeats"]["MasterYi"]["Q"] == [3, 0.1875]
    assert oh["skips"]["MasterYi"]["Q"] == ["I", "Q"] and not oh["unknown"]
    # Katarina R: a dagger every 0.166 s for 2.5 s (15) to up to 3 champions, each applying on-hit at 25-35% by rank
    assert oh["applies"]["Katarina"]["R"] == 0.35 and oh["repeats"]["Katarina"]["R"] == [14, 0.35]
    assert oh["each_target"]["Katarina"] == ["R"]


def _dps_with(run_sim, tmp_path, champ, items, aug, changes, extra=()):
    """Mean DPS with one augment whose effect keys are changed in a --game-data copy of augments.json."""
    data = load_json(DATA_DIR / "augments.json")
    data["augments"][aug]["effects"].update(changes)
    d = tmp_path / ("-".join(f"{k}{v}" for k, v in changes.items()) or "base")
    d.mkdir()
    (d / "augments.json").write_text(json.dumps(data))
    out = run_sim("mayhem_sim", ["--game-data", d, "--champ", champ, "--items", items, "--augs", aug,
                                 "--trials", 300, "--seed", 7, "--json", *extra], check=True).stdout
    return json.loads(out)["builds"][0]["summary"]["mean_dps"]


def test_conduit_counts_champion_damage_over_time(run_sim, tmp_path):
    """Infernal Conduit: 'Damage over time effects from all sources except items (bug) count as Burn sources' (wiki
    notes). With Conduit's own burn off, Viktor's R (damage per second) alone still cuts his cooldowns. On the training
    dummy: in real fights the gain (about 0.2%) is smaller than the noise from dodges and enemies running away."""
    off = {"conduit_duration": 0, "conduit_flat_l1": 0, "conduit_flat_l18": 0, "conduit_ap": 0, "conduit_ad": 0}
    dummy = ("--set", "fixed_target=1")
    cut = _dps_with(run_sim, tmp_path, "Viktor", "rabadons", "infernal_conduit", off, dummy)
    no_cut = _dps_with(run_sim, tmp_path, "Viktor", "rabadons", "infernal_conduit", {**off, "conduit_cdr_per_tick": 0}, dummy)
    assert cut > no_cut


def test_vulnerability_crits_champion_damage_over_time(run_sim, tmp_path):
    """Vulnerability: 'damage over time effects can now critically strike' (wiki). Rabadon's has no item damage, so
    only Rumble's R (damage per second) can crit."""
    crit = _dps_with(run_sim, tmp_path, "Rumble", "rabadons", "vulnerability", {})
    no_crit = _dps_with(run_sim, tmp_path, "Rumble", "rabadons", "vulnerability", {"item_crit_damage": 1.0})
    assert crit > no_crit


def _dps(run_sim, champ, items, augs, *extra):
    args = ["--champ", champ, "--items", items, "--trials", 300, "--seed", 7, "--json", *extra]
    if augs:
        args += ["--augs", augs]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]["mean_dps"]


def test_stackosaurus_rex_adds_stacks_gained_after_the_pick(run_sim):
    """Stackosaurus Rex: 'Increase the number of permanent stacks you gain from abilities by 100%' (wiki), for the
    stacks gained after it is taken (level 6 on average in the archive). Veigar's Phenomenal Evil AP (kit stats that
    grow from 0) and Nasus' Siphoning Strike stacks (stack_adds) grow; at the pick level nothing has doubled yet."""
    assert "Increase the number of permanent stacks you gain from abilities by 100%" in wiki(SIM["stackosaurus_rex"])
    assert _dps(run_sim, "Veigar", "rabadons", "stackosaurus_rex") > _dps(run_sim, "Veigar", "rabadons", "")
    assert _dps(run_sim, "Nasus", "rabadons", "stackosaurus_rex") > _dps(run_sim, "Nasus", "rabadons", "")
    lv = ["--set", "level=6"]
    assert _dps(run_sim, "Veigar", "rabadons", "stackosaurus_rex", *lv) == _dps(run_sim, "Veigar", "rabadons", "", *lv)


def test_katarina_death_lotus_daggers_apply_on_hit(run_sim):
    """Death Lotus: each dagger applies on-hit at 35% (rank 3) on each of up to 3 targets (wiki), the main reason
    players build on-hit on her. On-hit items deal more of her damage than when R applied them once."""
    def items_share(items):
        s = json.loads(run_sim("mayhem_sim", ["--champ", "Katarina", "--items", items, "--trials", 200, "--seed", 7,
                                              "--set", "team_size=5,ally_damage=0", "--json"], check=True).stdout)["builds"][0]["summary"]
        return s["share_by_source"]["Items and augments"]
    assert items_share("berserkers,nashors,rageblade,wits_end,riftmaker,botrk") > 0.5


def test_katarina_tripleshot_q_drops_a_dagger_per_target(run_sim):
    """Each extra Bouncing Blade from Tripleshot drops its own dagger behind the enemy it hit (Nico in game 2026-12-11:
    Tripleshot Q lands 3 daggers), so more of her damage comes from picking daggers up (Voracity's slash)."""
    def passive_share(augs):
        s = json.loads(run_sim("mayhem_sim", ["--champ", "Katarina", "--items", "nashors,riftmaker,lich_bane", "--augs", augs,
                                              "--trials", 200, "--seed", 7, "--set", "level=14,team_size=3", "--json"],
                               check=True).stdout)["builds"][0]["summary"]
        return s["share_by_source"]["Passive"]
    assert passive_share("tripleshot") > passive_share("") + 0.005


def test_bees_launches_on_ability_hits_only():
    """BEES!!! launches from an ability hit, never an attack (game text "your next Ability hit"; Nico in game 2026-12-05:
    "Attacks don't proc bees")."""
    assert SIM["bees"]["effects"]["trig_on"] == 2  # OnAbility


def test_shaco_box_fires_over_five_seconds():
    """Jack in the Box fires at its target for 5 seconds (game text), so its shots keep item burns going (Nico in game
    2026-12-04: boxes apply burns): its damage is per second over 5 s, not one lump."""
    champs = {c["id"]: c for c in load_json(DATA_DIR / "champions.json")["champions"]}
    w = next(a for a in champs["Shaco"]["abilities"] if a["slot"] == "W")
    assert w["duration"] == 5 and all(h["per_second"] for h in w["hits"])


def test_dusk_and_dawn_repeat_onhit_adds_a_snippy_stack(run_sim, tmp_path):
    """Dusk and Dawn's spellblade applies on-hit effects again, and that counts as a basic attack on-hit for kits that
    stack from them: Gwen gets a second Snippy stack (Nico in game 2026-12-11). Taking the repeat away only removes
    on-hit damage, so Snip Snip!'s own damage per fight only drops if the repeat also fed her stacks."""
    import json, shutil
    from sim_paths import SIM_DIR
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    items = json.loads((plain / "items.json").read_text())
    items["items"]["dusk_and_dawn"]["effects"].pop("spellblade_onhit")
    (plain / "items.json").write_text(json.dumps(items))
    share = {}
    for label, extra in (("with", []), ("without", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Gwen", "--items", "nashors,dusk_and_dawn", "--set",
                                             "level=14,team_size=1", "--trials", "200", "--seed", "7", "--json"],
                      check=True)
        summary = json.loads(out.stdout)["builds"][0]["summary"]
        share[label] = summary["share_by_source"]["Q"] * summary["damage_per_fight"]
    assert share["with"] > 1.05 * share["without"], share


def test_dusk_and_dawn_repeat_onhit_takes_the_spellblade_damage_type(run_sim, tmp_path):
    """The wiki (Dusk and Dawn notes): the repeat on-hit turns every on-hit effect it applies into the spellblade's
    damage type, magic. So Blade of the Ruined King's physical on-hit lands at most once per attack."""
    import json
    trace = tmp_path / "gwen.json"
    run_sim("mayhem_sim", ["--champ", "Gwen", "--items", "nashors,dusk_and_dawn,botrk", "--set",
                           "level=14,team_size=1,enemy_damage_scale=0", "--trials", "1", "--seed", "2", "--trace", trace],
            check=True)
    events = json.loads(trace.read_text())["events"]
    attacks = sum(1 for e in events if e["k"] == "attack")
    item_physical = sum(1 for e in events if e["k"] == "damage" and e["src"] == 5 and e["x"] == "physical")
    assert attacks >= 10 and item_physical <= attacks, (attacks, item_physical)


def _summary(run_sim, champ, items, augs, *extra):
    args = ["--champ", champ, "--items", items, "--trials", 300, "--seed", 7, "--json", *extra]
    if augs:
        args += ["--augs", augs]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]


def test_hellbent_needs_its_stacks_and_cooldown(run_sim):
    """Hellbent (Kiwi text 16.24): revive only at Stacks_Max (10) Revivemaxxing stacks from striking champions, each
    for Stacks_Duration (6) s, on a 90 s Cooldown. It used to revive in every fight, which doubled Darius' time alive;
    real holders take less damage and die more than that (missing-mechanic finder 2026-12-11: deaths +7.3 points)."""
    fx = SIM["hellbent"]["effects"]
    assert (fx["revive_stacks"], fx["revive_stack_time"], fx["revive_cd"]) == (10, 6, 90)
    items = "black_cleaver,steraks,deaths_dance"
    base = _summary(run_sim, "Darius", items, "", "--set", "level=14")["time_alive"]
    hb = _summary(run_sim, "Darius", items, "hellbent", "--set", "level=14")["time_alive"]
    assert base <= hb < 1.3 * base


def test_dawnbringers_resolve_heals_over_three_seconds(run_sim):
    """Dawnbringer's Resolve (Kiwi text 16.24): below 50% Health, heal 35% max Health over 3 seconds, every 45 s; a
    death before the 3 s are up cuts it short, and it is back at a fight's start only as often as real fights leave it."""
    fx = SIM["dawnbringers_resolve"]["effects"]
    assert fx["low_heal_over"] == 3 and fx["low_heal_cd"] == 45
    items = "steraks,deaths_dance,sunfire"
    assert _summary(run_sim, "Garen", items, "dawnbringers_resolve", "--set", "level=14")["healing"] > \
        _summary(run_sim, "Garen", items, "", "--set", "level=14")["healing"]


def test_en_passant_hits_a_fitted_share_of_vitals():
    """En Passant: real players hit only some Vitals. With every one hit, holders' true damage share ran 14 points
    above real (101 archived holders, both halves of the games); trig_chance is that fitted share, not a game value."""
    fx = SIM["en_passant"]["effects"]
    assert 0.25 <= fx["trig_chance"] <= 0.5 and fx["trig_cd"] == 4


def test_kalista_martial_poise_hops_set_off_dash_augments(run_sim):
    """Martial Poise: Kalista dashes with every attack (League wiki), so augments that go off on a dash (Swift and Safe's
    shield) go off for her; and Dashing gives her 125% bonus attack speed instead of haste (wiki notes on Dashing).
    The sweep found both doing nothing on her (2026-12-11)."""
    assert "dash" in wiki(SIM["swift_and_safe"]).lower()
    items = "berserkers,runaans,rageblade,botrk"
    assert _summary(run_sim, "Kalista", items, "swift_and_safe", "--set", "team_size=3")["shielding"] > 0
    assert SIM["dashing"]["effects"]["attack_dash_as"] == 1.25
    assert _dps(run_sim, "Kalista", items, "dashing") > 1.1 * _dps(run_sim, "Kalista", items, "")


def test_big_shot_and_upgrade_sundered_sky_numbers_match_wiki():
    """Wiki 2026-12 and the 16.24 client: Big Shot adds 40 flat attack damage (FlatAD) beside its 10% bonus AD, and
    Upgrade Sundered Sky heals 15% missing Health (MissingHealthRatio, a total over the item's own 4%)."""
    assert "40 bonus attack damage" in wiki(SIM["big_shot"])
    assert SIM["big_shot"]["stats"]["ad"] == 40
    assert "15% of your missing health" in wiki(SIM["upgrade_sundered_sky"])
    item = load_json(DATA_DIR / "items.json")["items"]["sundered_sky"]["effects"]["sky_heal_missing"]
    assert item + SIM["upgrade_sundered_sky"]["effects"]["sky_heal_missing"] == pytest.approx(0.15)


def test_takeem_down_consumes_five_stacks_for_a_missing_health_burst(run_sim, tmp_path):
    """Take'em Down Down Down: at max stacks, consume them for 75-275 + 10% of the target's missing Health magic
    damage and heal 67% of the damage dealt (ranged half of both; client Calc_Damage_Consume, Calc_Healing, wiki).
    The burst used to be left out."""
    text = wiki(SIM["takeem_down_down_down"]).lower()
    assert "missing health" in text and "consume" in text
    fx = SIM["takeem_down_down_down"]["effects"]
    assert (fx["trig2_every"], fx["trig2_flat_l1"], fx["trig2_flat_l18"], fx["trig2_missing_hp"]) == (5, 75, 275, 0.1)
    assert (fx["trig2_heal_dealt"], fx["trig2_heal_dealt__ranged"], fx["trig2_ranged"]) == (0.67, 0.335, 0.5)
    items = "trinity,sundered_sky,steraks"
    assert _dps_with(run_sim, tmp_path, "Jax", items, "takeem_down_down_down", {}) > \
        1.1 * _dps_with(run_sim, tmp_path, "Jax", items, "takeem_down_down_down", {"trig2_on": 0})


def test_one_hit_wonder_counts_basic_ability_haste(run_sim, tmp_path):
    """One Hit Wonder (wiki 2026-12): the ability is 'no longer affected by ability haste and basic ability haste' and
    deals more damage 'per 10 ability haste or basic ability haste'. With no general haste, Surge Field's 150 Basic
    Ability Haste alone now raises the bound ability's damage (a large per-haste value makes it plain)."""
    assert "basic ability haste" in wiki(SIM["one_hit_wonder"]).lower()
    data = load_json(DATA_DIR / "augments.json")

    def dps(amp):
        data["augments"]["one_hit_wonder"]["effects"]["spell_amp_per_ah"] = amp
        d = tmp_path / f"amp{amp}"
        d.mkdir()
        (d / "augments.json").write_text(json.dumps(data))
        out = run_sim("mayhem_sim", ["--game-data", d, "--champ", "Brand", "--items", "rabadons,void_staff,shadowflame",
                                     "--augs", "one_hit_wonder,surge_field", "--trials", 300, "--seed", 7, "--json"],
                      check=True).stdout
        return json.loads(out)["builds"][0]["summary"]["mean_dps"]

    assert dps(0.1) > 1.1 * dps(0)
