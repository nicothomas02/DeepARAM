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
    ("JarvanIV", "Q", "debuff.armor_shred", 0.26, "Dragon Strike: Armor Reduction 10 to 26% of target's armor"),
    ("JarvanIV", "Q", "debuff.duration", 3.0, "Dragon Strike: armor reduction for 3 seconds"),
    ("JarvanIV", "Q", "debuff.own_hits", None, "Dragon Strike: the armor reduction is applied after the damage"),
    ("Nasus", "E", "debuff.armor_shred", 0.5, "Spirit Fire: Armor Reduction 30 to 50% of target's armor"),
    ("Nasus", "E", "debuff.duration", 6.0, "Spirit Fire: the fire remains for 5 seconds ... lingering for 1 second"),
    ("Trundle", "R", "debuff.armor_shred", 0.4, "Subjugate: reduces 40% of their armor and magic resistance"),
    ("Trundle", "R", "debuff.mr_shred", 0.4, "Subjugate: reduces 40% of their armor and magic resistance"),
    ("Trundle", "R", "debuff.upfront", 0.5, "Subjugate: half of the resistances reduction is applied on-cast"),
    ("Trundle", "R", "debuff.ramp", 4.0, "Subjugate: the other half every second over the next 4 seconds"),
    ("Trundle", "R", "debuff.duration", 8.0, "Subjugate: lingers for 4 seconds after the drain has ended"),
    ("Garen", "E", "debuff.armor_shred", 0.25, "Judgment: hit 6 times are inflicted with 25% armor reduction"),
    ("Garen", "E", "debuff.duration", 6.0, "Judgment: 25% armor reduction for 6 seconds"),
    ("MonkeyKing", "Q", "debuff.armor_shred", 0.3, "Crushing Blow: Armor Reduction 10 to 30% of target's armor"),
    ("MonkeyKing", "Q", "debuff.duration", 3.0, "Crushing Blow: armor reduction for 3 seconds"),
    ("Olaf", "Q", "debuff.armor_shred", 0.2, "Undertow: 20% armor reduction"),
    ("Olaf", "Q", "debuff.duration", 4.0, "Undertow: for 4 seconds"),
    ("Sion", "E", "debuff.armor_shred", 0.25, "Roar of the Slayer: 25% armor reduction"),
    ("Sion", "E", "debuff.duration", 4.0, "Roar of the Slayer: for 4 seconds"),
    ("Briar", "Q", "debuff.armor_shred", 0.2, "Head Rush: Resistances Reduction 10 to 20%"),
    ("Briar", "Q", "debuff.mr_shred", 0.2, "Head Rush: Resistances Reduction 10 to 20%"),
    ("Briar", "Q", "debuff.duration", 5.0, "Head Rush: for 5 seconds"),
    ("Yorick", "E", "debuff.armor_shred", 0.25, "Mourning Mist: Armor Reduction 13 to 25% of target's armor"),
    ("Yorick", "E", "debuff.duration", 4.0, "Mourning Mist: marked as Cursed for 4 seconds"),
    ("Vladimir", "E", "geometry.shape", "circle", "Tides of Blood: a nova of 15 blood bolts around himself"),
    ("Vladimir", "E", "geometry.radius", 600.0, "Tides of Blood: 600 range of each blood missile"),
    ("Aurora", "E", "geometry.width", 175.0, "The Weirding: blasts energy in a line, width 175"),
    ("Aurora", "R", "cc.duration", 2.0, "Between Worlds: slow them by 30% for 2 seconds"),
    ("Aurora", "R", "geometry.move", "dash", "Between Worlds: Aurora leaps in the target direction"),
    ("Aurora", "W", "geometry.move", "dash", "Across the Veil: Aurora hops in the target direction"),
    ("Ambessa", "R", "geometry.move", "blink", "Public Execution: blinks behind the farthest enemy champion and seizes them"),
    ("Ryze", "Q", "hits.QDamageCalc.const", 310.0, "Overload: 75 to 155; Flux bonus 10 to 100% by Realm Warp's rank"),
    # Harrowed Path (game file ViegoE, rank 5): "Viego gains Camouflage, 35% (+4% per 100 AP) Move Speed, and 50%
    # Attack Speed while inside the Mist" for 8 s; the spectre haunts the first terrain hit, never a champion.
    ("Viego", "E", "buff.as", 0.5, "Harrowed Path: Attack Speed 30 to 50% (rank 5 50%)"),
    ("Viego", "E", "buff.ms_pct", 0.35, "Harrowed Path: Move Speed 25 to 35% (+4% per 100 AP)"),
    ("Viego", "E", "buff.ms_pct_ap", 0.0004, "Harrowed Path: +4% Move Speed per 100 AP"),
    ("Viego", "E", "buff.duration", 8.0, "Harrowed Path: surrounding it with Mist for 8 seconds"),
    ("Viego", "E", "to_terrain", True, "Harrowed Path: sends forth a spectre to haunt the first terrain hit"),
    # Self-buffs the tooltips give (game files at rank 5, checked against the wiki 2026-11-30).
    ("Sivir", "W", "buff.as", 0.4, "Ricochet: Bonus Attack Speed 40%"),
    ("Jax", "R", "buff.armor", 75, "Grandmaster's Might: 75 (+40% bonus AD) armor on hitting a champion"),
    ("LeeSin", "W", "buff.omnivamp", 0.26, "Iron Will: 10 to 26% omnivamp for 4 seconds"),
    ("Fiora", "E", "buff.attacks", 2, "Bladework: attack speed for her next two basic attacks"),
    ("RekSai", "Q", "buff.attacks", 3, "Queen's Wrath: next 3 basic attacks"),
    ("Briar", "R", "buff.until_kill", 1, "Certain Death: until the marked target dies"),
    # Knockbacks that stun only into a wall (wiki): how far they push.
    ("Vayne", "E", "wall_stun.reach", 475, "Condemn: knocks them back 475 units; stunned if they collide with terrain"),
    ("Poppy", "E", "wall_stun.reach", 400, "Heroic Charge: carries them along for up to 400 units; stuns on terrain"),
    ("Gnar", "R", "wall_stun.reach", 590, "GNAR!: knocking away nearby enemies up to 590 units in that direction"),
    ("Gnar", "R", "wall_stun.aim", "free", "GNAR!: Gnar thrusts in the target direction (he picks it)"),
    ("Bard", "Q", "wall_stun.reach", 300, "Cosmic Binding: the bolt continues behind them for 300 units"),
    ("Bard", "Q", "wall_stun.or_second_hit", True, "Cosmic Binding: if the bolt hits terrain or a second enemy, it stuns"),
    ("Briar", "E", "wall_stun.reach", 575, "Chilling Scream: knocked back 575 units; stunned if they collide with terrain"),
    ("Zaahen", "R", "heal.scaling.const", 181.5, "Grim Deliverance: heals 33% of the damage numbers, not the damage dealt (bug)"),
    ("Trundle", "W", "buff.heal_amp", 0.25, "Frozen Domain: 25% increased healing from all sources"),
    ("Trundle", "W", "buff.as", 1.1, "Frozen Domain: Bonus Attack Speed 30 to 110%"),
    # Heals the model left out before the ability sweep (game files, checked against the wiki 2026-11-30).
    ("Fiddlesticks", "W", "heal_dealt.const", 0.55, "Bountiful Harvest: Champion Heal Portion 25 to 55%"),
    ("Fiddlesticks", "W", "heal_of_listed", True, "Bountiful Harvest: heals for a portion of the pre-mitigation damage"),
    ("Warwick", "Q", "heal_dealt.const", 0.75, "Jaws of the Beast: Healing Percentage 25 to 75%"),
    ("Warwick", "R", "heal_dealt.const", 1.0, "Infinite Duress: heals for 100% of all damage dealt during the channel"),
    ("Darius", "Q", "heal_missing.share", 0.17, "Decimate: restores 17% missing Health per enemy champion hit"),
    ("Darius", "Q", "heal_missing.max_hits", 3, "Decimate: up to a max of 51%"),
    ("Gangplank", "W", "heal_missing.share", 0.13, "Remove Scurvy: 45 to 145 (+ 90% AP) (+ 13% missing health)"),
    ("Gangplank", "W", "heal.scaling.const", 145.0, "Remove Scurvy: 45 to 145 (+ 90% AP)"),
    ("TahmKench", "Q", "heal_missing.max_hits", 1, "Tongue Lash: on champion hit, heals Tahm"),
    ("DrMundo", "R", "heal_over.scaling.max_hp", 0.6, "Maximum Dosage: Total Health Regenerated 20 to 60% maximum health"),
    ("DrMundo", "R", "heal_over.duration", 10.0, "Maximum Dosage: enhanced for 10 seconds"),
    ("DrMundo", "R", "heal_missing.share", 0.25, "Maximum Dosage: Increased Base Health 15 to 25% missing health"),
    ("Shen", "Q", "buff.as", 0.5, "Twilight Assault: 50% bonus attack speed for the empowered attacks after hitting a champion"),
    ("Shen", "Q", "buff.attacks", 3, "Twilight Assault: Shen's next 3 basic attacks within 8 seconds"),
    ("MonkeyKing", "E", "buff.as", 0.6, "Nimbus Strike: Bonus Attack Speed 40 to 60% for 5 seconds"),
]

# Ability passives that add a share of total Armor / Magic Resist (game files at rank 5, checked against the wiki).
RESIST_SHARES = [("Malphite", "armor_total_pct", 0.3, "Obduracy: Passive bonus armor 10 to 30% of total armor"),
                 ("Poppy", "armor_total_pct", 0.16, "Steadfast Presence: bonus armor equal to 16% of total armor"),
                 ("Poppy", "mr_total_pct", 0.16, "Steadfast Presence: bonus magic resistance equal to 16% of total MR"),
                 ("Taric", "armor_total_pct", 0.1, "Bastion: Passive bonus armor 6 to 10% of total armor")]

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
    # (His kit also carries his own measured attack rate, research/deep-review/sim-vs-real/caster_range.py.)
    assert {k: KIT["Vladimir"]["effects"][k] for k in ("hp_per_ap", "ap_per_bonus_hp")} == {"hp_per_ap": 1.6, "ap_per_bonus_hp": 0.0333}


def test_no_slow_falls_back_to_the_default_by_accident():
    # Before the review, 84 slows sat at the parser's 30% default because "@Slow*-100@%" did not
    # match. A few are truly 30% (Renata E says so in plain text); a large count means it broke again.
    defaulted = [f"{c['id']} {a['slot']}" for c in CHAMPS.values() for a in c["abilities"]
                 if (a.get("cc") or {}).get("type") == "slow" and a["cc"].get("amount") == 0.3]
    assert len(defaulted) <= 30, defaulted


def test_spell_sent_at_a_wall_lands_on_the_wall(run_sim, tmp_path):
    """Viego's Harrowed Path goes to the lane's nearest wall, not at an enemy: the replay shows the Mist there.
    A trace is one fight, and its first kill can come before his first E (he then wears the possessed champion's E),
    so the casts of four seeds' fights are pooled."""
    import json
    own, casts = [], []
    for seed in ("1", "2", "3", "4"):
        trace = tmp_path / f"viego{seed}.json"
        run_sim("mayhem_sim", ["--champ", "Viego", "--set", "team_size=5", "--trials", "50", "--seed", seed,
                               "--trace", trace], check=True)
        ev = json.loads(trace.read_text())["events"]
        casts += [e for e in ev if e["k"] == "cast" and e.get("s") == "E"]
        # His own E: the casts listed before the first kill (after it, he may wear a possessed champion's E, even in
        # the kill's own tick).
        first_kill = next((i for i, e in enumerate(ev) if e["k"] == "kill"), len(ev))
        own += [e for e in ev[:first_kill] if e["k"] == "cast" and e.get("s") == "E"]
    assert own and all(e["x"] == "terrain" and e.get("u", -1) == -1 for e in own)
    assert all(abs(e["ay"]) == 550 for e in casts if e["x"] == "terrain")


def test_katarina_daggers_follow_the_game_files():
    """Voracity and Sinister Steel (game file KatarinaPassive, Shunpo's DaggerCooldownReduction at level 18; wiki):
    a takedown cuts current cooldowns by 15 s; a dagger slashes within 340, stays 4 s, and picking it up cuts
    Shunpo's cooldown by 96% of its total. The slash goes off on pickup, not on every other cast."""
    fx = CHAMPS["Katarina"]["kit"]["effects"]
    assert (fx["takedown_cdr"], fx["dagger_radius"], fx["dagger_life"], fx["dagger_e_cut"]) == (15, 340, 4, 0.96)
    assert (fx["dagger_q_delay"], fx["dagger_q_behind"], fx["dagger_w_delay"]) == (1.0, 350, 1.25)
    assert CHAMPS["Katarina"]["passives"][0]["trigger"] == "pickup"


def test_katarina_shunpos_onto_her_daggers(run_sim, tmp_path):
    """In a fight she picks daggers up (each one a Sinister Steel slash) and Shunpo comes back for the next one.
    A trace is one fight, and one fight can end early (she dies after a single kill), so the longest of four
    seeds' fights is checked."""
    import json
    best = (0, 0)
    for seed in ("1", "2", "3", "4"):
        trace = tmp_path / f"kat{seed}.json"
        run_sim("mayhem_sim", ["--champ", "Katarina", "--items", "sorcerers,ludens,shadowflame,rabadons,zhonyas,void_staff",
                               "--set", "team_size=1", "--trials", "50", "--seed", seed, "--trace", trace], check=True)
        ev = json.loads(trace.read_text())["events"]
        picks = len([e for e in ev if e["k"] == "proc" and e.get("s") == "P"])
        shunpos = len([e for e in ev if e["k"] == "cast" and e.get("s") == "E"])
        best = max(best, (shunpos, picks))
    assert best[1] >= 2 and best[0] >= 3, best


def test_tooltip_stat_buffs_are_read_for_every_champion():
    """Stats an ability grants its caster come from its own tooltip and values (build_champion_pool.parse_buffs,
    2026-11-30 ability sweep): a timed buff with its duration (a decaying one at half), a passive stat into the kit."""
    assert ability("Draven", "W")["buff"] == {"duration": 3.0, "ms_pct": 0.175, "as": 0.4}  # 70% decaying over 1.5 s
    assert ability("Ahri", "W")["buff"]["ms_pct"] == pytest.approx(0.2)  # 40% decaying over 2 s
    assert ability("Vayne", "R")["buff"]["duration"] == 12.0 and ability("Vayne", "R")["buff"]["ad"] > 0
    assert CHAMPS["KogMaw"]["kit"]["stats"]["as"] > 0 and CHAMPS["TwistedFate"]["kit"]["stats"]["as"] > 0
    assert CHAMPS["Darius"]["kit"]["stats"]["armor_pen"] > 0
    # A hand override still wins (Viego E), and a stat the kit passives already carry isn't added twice (Nocturne).
    assert ability("Viego", "E")["buff"]["ms_pct_ap"] == pytest.approx(0.0004)
    assert "as" not in (ability("Nocturne", "W").get("buff") or {})


def test_buff_parser_reads_tooltip_sentences():
    import importlib.util
    from sim_paths import SIM_DIR
    spec = importlib.util.spec_from_file_location("bcp", SIM_DIR / "tools" / "build_champion_pool.py")
    bcp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bcp)

    class Ev:
        vals = {"MS": 0.6, "Dur": 2.0, "AS": 40.0, "ASDur": 4.0, "Armor": 30.0}

        def calc(self, name):
            return (bcp.Lin({"const": self.vals[name]}), False) if name in self.vals else (None, False)

        def dv(self, name):
            return self.vals.get(name, 0.0)

    buff, passive = bcp.parse_buffs("She gains @MS*100@% Move Speed decaying over @Dur@ seconds and @AS@% Attack Speed "
                                    "for @ASDur@ seconds.", Ev())
    assert buff == {"duration": 4.0, "ms_pct": 0.15, "as": 0.4} and passive == {}
    buff, passive = bcp.parse_buffs("Passive: He gains @Armor@ Armor. Active: Enemies hit lose @Armor@ Armor for @Dur@ "
                                    "seconds.", Ev())
    assert buff == {} and passive == {"armor": 30.0}


def test_heal_passives_follow_the_game_files():
    """Kit-level heals (game files and wiki): Aatrox E passive 16% (+1.3% per 100 bonus Health), Nilah's Formless
    Blade 0.2% life steal per 1% crit, Ambessa's R passive 20% (+50% of life steal) of her abilities' damage."""
    assert KIT["Aatrox"]["stats"]["omnivamp"] == 0.16 and KIT["Aatrox"]["effects"]["omnivamp_per_bonus_hp"] == 0.00013
    assert KIT["Nilah"]["effects"]["lifesteal_per_crit"] == 0.2
    assert KIT["Ambessa"]["effects"] == {"ability_vamp": 0.2, "ability_vamp_per_lifesteal": 0.5}


def test_heal_only_casts_wait_until_hurt(run_sim, tmp_path):
    """Remove Scurvy (heal-only, kept since the heal sweep) is cast and heals; it waits until Gangplank is missing at
    least its flat heal (healWhenHurt in champ.cpp). The traced fight is one sampled fight, and in some Gangplank dies
    in the opening burst before he is hurt enough to cast, so a few seeds are checked together."""
    import json
    casts = heals = 0
    for seed in range(1, 5):
        trace = tmp_path / f"gp{seed}.json"
        run_sim("mayhem_sim", ["--champ", "Gangplank", "--set", "team_size=5", "--trials", "30", "--seed", str(seed),
                               "--trace", trace], check=True)
        ev = json.loads(trace.read_text())["events"]
        casts += sum(1 for e in ev if e["k"] == "cast" and e.get("s") == "W")
        heals += sum(1 for e in ev if e["k"] == "heal")
    assert casts and heals


def test_wall_stuns_need_a_wall_behind(run_sim, tmp_path):
    """Heroic Charge stuns (and tackles again) only when the lane wall is within 400 units behind the target, pushed
    away from where Poppy started: some charges, not all, by the fight's own positions."""
    import json
    casts = walls = 0
    for seed in range(1, 7):
        trace = tmp_path / f"poppy{seed}.json"
        run_sim("mayhem_sim", ["--champ", "Poppy", "--items", "botrk,atmas", "--set", "team_size=5", "--trials", "1",
                               "--seed", str(seed), "--trace", trace], check=True)
        ev = json.loads(trace.read_text())["events"]
        casts += sum(1 for e in ev if e["k"] == "cast" and e.get("s") == "E")
        walls += sum(1 for e in ev if e["k"] == "wall")
    assert 0 < walls < casts


def test_next_attacks_buff_ends_after_its_attacks(run_sim, tmp_path):
    """Bladework's attack speed is for Fiora's next two attacks: those two attack timers are short, the third is back
    to normal (each attack's timer is set with the attack speed it starts with, as in League). On the training dummy,
    so a target running away (flee_hp) doesn't stretch the gaps."""
    import json
    trace = tmp_path / "fiora.json"
    run_sim("mayhem_sim", ["--champ", "Fiora", "--items", "botrk,atmas", "--set", "team_size=1,ally_damage=0,fixed_target=1",
                           "--trials", "1", "--seed", "2", "--trace", trace], check=True)
    ev = json.loads(trace.read_text())["events"]
    attacks = [e["t"] for e in ev if e["k"] == "attack"]
    e_cast = next(e["t"] for e in ev if e["k"] == "cast" and e.get("s") == "E")
    a = [t for t in attacks if t >= e_cast][:4]
    gaps = [y - x for x, y in zip(a, a[1:])]
    assert len(gaps) == 3 and max(gaps[:2]) < 0.8 * gaps[2], gaps


def test_death_lotus_bug_cuts_item_procs(run_sim, tmp_path):
    """Live League bug (wiki Death Lotus notes): the daggers' on-attack modifier also cuts the item effects their
    damage sets off (Luden's, Liandry's). With the bug modeled, Katarina's item damage is lower than without it."""
    import json, shutil
    from sim_paths import SIM_DIR
    nobug = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", nobug)
    champs = json.loads((nobug / "champions.json").read_text())
    kat = next(c for c in champs["champions"] if c["id"] == "Katarina")
    r = next(a for a in kat["abilities"] if a["slot"] == "R")
    assert r["on_attack_modifier_bug"] is True
    r["on_attack_modifier_bug"] = False
    (nobug / "champions.json").write_text(json.dumps(champs))
    share = {}
    for label, extra in (("bug", []), ("nobug", ["--game-data", str(nobug)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Katarina", "--items", "ludens,liandrys,rabadons", "--set",
                                            "team_size=5", "--trials", "200", "--seed", "1", "--json"], check=True)
        share[label] = json.loads(out.stdout)["builds"][0]["summary"]["share_by_source"]["Items and augments"]
    assert share["bug"] < share["nobug"]


@pytest.mark.parametrize("champ,key,expected,wiki", RESIST_SHARES, ids=[f"{c}-{k}" for c, k, *_ in RESIST_SHARES])
def test_passive_resist_shares(champ, key, expected, wiki):
    assert CHAMPS[champ]["kit"]["effects"][key] == pytest.approx(expected, abs=1e-3), wiki


def test_passive_resist_share_scales_the_sheet(run_sim, tmp_path):
    """Obduracy's passive multiplies Malphite's total Armor (items included) by 1.3 at rank 5."""
    import json, shutil
    from sim_paths import SIM_DIR
    plain = tmp_path / "data"
    shutil.copytree(SIM_DIR / "data", plain)
    champs = json.loads((plain / "champions.json").read_text())
    next(c for c in champs["champions"] if c["id"] == "Malphite")["kit"]["effects"].pop("armor_total_pct")
    (plain / "champions.json").write_text(json.dumps(champs))
    armor = {}
    for label, extra in (("with", []), ("without", ["--game-data", str(plain)])):
        out = run_sim("mayhem_sim", extra + ["--champ", "Malphite", "--items", "thornmail", "--set", "level=18", "--sheet"],
                      check=True)
        armor[label] = json.loads(out.stdout)["sheet"]["armor"]
    assert armor["with"] == pytest.approx(1.3 * armor["without"], rel=1e-3)


def test_zeri_attack_speed_cap_turns_into_ad(run_sim, tmp_path):
    """Burst Fire caps Zeri's attack speed at 1.5 and turns each 1% over it into 0.6 bonus AD (game files ZeriQ
    AttackSpeedCap and ExcessAttackSpeedToADMult; Mayhem has no override). With four attack speed items at level 18 she
    is over the cap, so her usual attack timer is at least 1 / 1.5 s (Nico 2026-12-04, Zeri BotRK question)."""
    import json
    import statistics
    assert KIT["Zeri"]["effects"]["own_as_cap"] == 1.5 and KIT["Zeri"]["effects"]["excess_as_ad"] == 0.6
    trace = tmp_path / "zeri.json"
    run_sim("mayhem_sim", ["--champ", "Zeri", "--items", "berserkers,runaans,botrk,yuntal", "--set",
                           "team_size=1,level=18,enemy_damage_scale=0",  # she keeps attacking whichever enemy the seed draws
                           "--trials", "1", "--seed", "2", "--trace", trace], check=True)
    attacks = [e["t"] for e in json.loads(trace.read_text())["events"] if e["k"] == "attack"]
    gaps = [y - x for x, y in zip(attacks, attacks[1:])]
    assert len(gaps) >= 3 and statistics.median(gaps) >= 1 / 1.5, gaps


def test_zeri_excess_counts_bonus_attack_speed_percent_and_overcharge_lifts_the_cap(run_sim, tmp_path):
    """The wiki (Burst Fire notes): the bonus AD counts excess BONUS attack speed percent, not raw attack speed, so 50%
    more bonus attack speed over the cap is 0.6 x 50 = 30 AD. Lightning Crash's Overcharge raises the cap to
    1.5 + 0.625 x 0.3 and only its own attack speed goes past 1.5 (Template:Data Zeri/Lightning Crash), so while it
    lasts she attacks faster than at the cap (coordinator relay from the website thread, 2026-12-11)."""
    import json
    import statistics

    def ad(bonus_as):
        out = run_sim("mayhem_sim", ["--champ", "Zeri", "--set", f"level=18,bonus_as={bonus_as}", "--sheet"], check=True)
        return json.loads(out.stdout)["sheet"]["attackDamage"]

    assert ad(3.0) - ad(2.5) == pytest.approx(30.0, abs=0.05)
    # Pooled over a few seeds: each seed draws its own enemies, and a kill inside Overcharge sends her walking to the
    # next one, so a single seed can leave too few steady attacks inside the window.
    inside, outside = [], []
    for seed in range(1, 9):
        trace = tmp_path / f"zeri_r{seed}.json"
        run_sim("mayhem_sim", ["--champ", "Zeri", "--items", "berserkers,runaans,botrk,yuntal", "--set",
                               "team_size=1,level=18,enemy_damage_scale=0,bonus_as=1",
                               "--trials", "1", "--seed", str(seed), "--trace", trace], check=True)
        events = json.loads(trace.read_text())["events"]
        r_at = [e["t"] for e in events if e["k"] == "cast" and e.get("s") == "R"]
        assert r_at, "she casts Lightning Crash"
        attacks = [e["t"] for e in events if e["k"] == "attack"]
        gaps = [(x, y - x) for x, y in zip(attacks, attacks[1:]) if y - x < 1.5]  # steady attacking, no walks or casts
        inside += [g for x, g in gaps if r_at[0] + 0.5 <= x <= r_at[0] + 4.5]
        outside += [g for x, g in gaps if not r_at[0] - 1 <= x <= r_at[0] + 6]
    # Over the cap either way, so Overcharge's own 30% (x 0.625) is what speeds her up: 1.6875 / 1.5.
    assert len(inside) >= 3 and len(outside) >= 3
    assert statistics.median(inside) < statistics.median(outside) / 1.08, (inside, outside)
