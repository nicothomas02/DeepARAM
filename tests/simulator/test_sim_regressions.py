"""Regression tests for Simulator bugs fixed in git history (and a few found while writing these).

Each test names the commit / PR it guards. Cases marked xfail(strict=True) are open bugs: they
fail today, and pytest reports XPASS (a failure, because strict) once the bug is fixed, as a
reminder to drop the marker.
"""
from __future__ import annotations

import json
import re
import shutil
import statistics
import subprocess
import sys

import pytest

from sim_paths import DATA_DIR, PBE_DIR, SIM_DIR, VIEWER_DIR, load_json

JINX_BUILD = ["--items", "berserkers,infinity_edge,botrk,lord_dominiks,runaans,phantom_dancer",
              "--augs", "deft,its_critical,mystic_punch,dual_wield"]
AP_ITEMS = "sorcerers,ludens,rabadons,shadowflame,void_staff,zhonyas"
DUMMIES = "fixed_target=1,until_death=0,enemy_damage_scale=0,cc_scale=0,dodge_chance=0"


# Headliner pieces and stat shards (data/headliners.json) list on top of every patch's augments.
_HEADLINER_EXTRAS = set(load_json(DATA_DIR / "headliners.json")["augments"])

def summary(out):
    return out["builds"][0]["summary"]


# ---------------------------------------------------------------- Hwei (724cab51, #113)

HWEI_FILES = [DATA_DIR / "champions.json", PBE_DIR / "champions.json", VIEWER_DIR / "replay-data/pbe/champions.json"]


@pytest.mark.parametrize("path", HWEI_FILES, ids=lambda p: str(p.relative_to(SIM_DIR)))
def test_hwei_casts_one_subspell_per_ability_in_data(path):
    """Hwei's Q, W and E each counted all three subspells on every cast (#113)."""
    hwei = next(c for c in load_json(path)["champions"] if c["id"] == "Hwei")
    abil = {a["slot"]: a for a in hwei["abilities"]}

    def counted(slot):
        return [h["calc"] for h in abil[slot]["hits"] if not h["alt"]]

    # QQ Devastating Fire, WE Stirring Lights, EQ Gaze of the Abyss; the other subspells are alternatives.
    assert counted("Q") and all(c.startswith("Tooltip_QQ") for c in counted("Q")), counted("Q")
    assert counted("W") == ["Tooltip_WEOnHitDamage"], counted("W")
    assert counted("E") and all(c.startswith("Tooltip_EQ") for c in counted("E")), counted("E")
    # Q and E are skillshots that can miss, not self-buffs that always land.
    for slot in ("Q", "E"):
        geo = abil[slot]["geometry"]
        assert geo["shape"] == "line" and not geo["on_self"] and geo["speed"] > 0, (slot, geo)
        assert abil[slot]["cast_time"] > 0
    assert abil["E"]["cc"]["type"] == "fear"


def test_hwei_kit_reads_one_subspell_each(run_sim):
    out = run_sim("mayhem_sim", ["--kit", "Hwei"], check=True).stdout
    lines = {}
    slot = None
    for line in out.splitlines():
        m = re.match(r"^  ([QWER]) Hwei\1\s", line)
        if m:
            slot = m.group(1)
            lines[slot] = 0
        elif slot and re.match(r"^\s{6}(magic|physical|true)\s", line):
            lines[slot] += 1
    assert lines.get("Q") == 2 and lines.get("W") == 1 and lines.get("E") == 1, (lines, out)


def test_hwei_does_not_outdamage_every_mage(run_json):
    """Before #113 Hwei out-damaged every other mage while barely being hit."""
    mages = ["Hwei", "Lux", "Ahri", "Syndra", "Brand", "Xerath", "Veigar", "Annie", "Viktor", "Orianna"]
    res = {m: summary(run_json("mayhem_sim", ["--champ", m, "--items", AP_ITEMS, "--trials", "400", "--seed", "3", "--json"]))
           for m in mages}
    others = [res[m]["mean_dps"] for m in mages[1:]]
    assert res["Hwei"]["mean_dps"] < max(others)
    assert res["Hwei"]["mean_dps"] < 1.3 * statistics.median(others)
    taken = statistics.median(res[m]["damage_taken_per_s"] for m in mages[1:])
    assert res["Hwei"]["damage_taken_per_s"] > 0.6 * taken


# ---------------------------------------------------------------- Witchful Thinking (19636998, #63)

@pytest.mark.parametrize("path", [DATA_DIR / "augments.json", PBE_DIR / "augments.json"],
                         ids=lambda p: str(p.relative_to(SIM_DIR)))
def test_witchful_thinking_data_is_20_to_80_ap(path):
    aug = load_json(path)["augments"]["witchful_thinking"]
    assert aug["effects"].get("ap_min") == 20 and aug["effects"].get("ap_max") == 80, aug
    assert "ap" not in aug.get("stats", {}), "Witchful Thinking must not also grant flat AP (the old 70)"


def test_witchful_thinking_scales_with_level(run_json):
    """20 AP at level 1 up to 80 at level 18: the level-1 gain is about a quarter of the level-18 gain."""
    def dps(level, augs):
        args = ["--champ", "Lux", "--items", "", "--set", f"{DUMMIES},level={level}", "--trials", "400", "--seed", "5", "--json"]
        if augs:
            args += ["--augs", augs]
        return summary(run_json("mayhem_sim", args))["mean_dps"]

    gain18 = dps(18, "witchful_thinking") - dps(18, "")
    gain1 = dps(1, "witchful_thinking") - dps(1, "")
    assert gain18 > 0
    assert 0 <= gain1 < 0.5 * gain18, (gain1, gain18)


# ---------------------------------------------------------------- Stormrazor id (af506266, #97)

def test_stormrazor_uses_game_id_3095():
    """Build stats name Stormrazor 3097; the game (and the simulator) use 3095."""
    for path in (DATA_DIR / "items.json", PBE_DIR / "items.json", VIEWER_DIR / "replay-data/pbe/items.json"):
        items = load_json(path)["items"]
        assert items["stormrazor"]["id"] == 3095, path
        assert not [k for k, v in items.items() if v["id"] == 3097], path
    effects = load_json(DATA_DIR / "item_effects.json")
    assert effects["items"]["3095"]["key"] == "stormrazor"
    assert "3097" not in effects["items"]


def test_stormrazor_runs(run_json):
    out = run_json("mayhem_sim", ["--champ", "Jinx", "--items", "stormrazor", "--set", "fixed_target=1",
                                  "--trials", "200", "--seed", "5", "--json"])
    assert summary(out)["mean_dps"] > 0
    assert summary(out)["share_by_source"]["Items and augments"] > 0, "Stormrazor's storm damage is missing"


def test_replay_traces_carry_real_item_ids():
    """The site shows item icons by id from these committed traces; a wrong id shows a blank item."""
    items = load_json(DATA_DIR / "items.json")["items"]
    traces = load_json(VIEWER_DIR / "replay-data/traces.json")
    bad = []
    for champ, tr in traces.items():
        for it in tr["build"]["items"]:
            if it["key"] not in items or items[it["key"]]["id"] != it["id"]:
                bad.append((champ, it))
    assert not bad, bad[:10]


# ---------------------------------------------------------------- unknown ids are rejected

@pytest.mark.parametrize("args, message", [
    (["--champ", "Jinx", "--items", "berserkers,not_an_item"], "unknown item 'not_an_item'"),
    (["--champ", "Jinx", "--items", "berserkers", "--augs", "not_an_aug"], "unknown augment 'not_an_aug'"),
    (["--champ", "Jinx", "--items", "3095"], "unknown item '3095'"),  # keys, not numeric ids
    (["--champ", "Jinx", "--items", "berserkers", "--team", "Malphite:items=nosuch"], "unknown item 'nosuch'"),
    (["--champ", "Jinx", "--items", "berserkers", "--team", "Malphite:augs=nosuch"], "nosuch"),
    (["--champ", "Jinx", "--allies", "Lulu:items=nosuch,Leona,Ahri,Darius"], "unknown item 'nosuch'"),
], ids=["item", "augment", "numeric-id", "enemy-item", "enemy-augment", "ally-item"])
def test_mayhem_sim_rejects_unknown_ids(run_sim, args, message):
    proc = run_sim("mayhem_sim", [*args, "--trials", "20", "--seed", "1", "--json"])
    assert proc.returncode != 0 and proc.returncode > 0
    assert message in proc.stderr
    assert "terminate called" not in proc.stderr


# ---------------------------------------------------------------- PBE patch (19636998 #63, 7a8978de #65)

def test_pbe_data_is_the_pbe_patch():
    live = load_json(DATA_DIR / "champions.json")["meta"]
    pbe = load_json(PBE_DIR / "champions.json")["meta"]
    assert pbe["cdragon"] == "pbe" and live["cdragon"] != "pbe"
    assert {c["id"] for c in load_json(PBE_DIR / "champions.json")["champions"]} >= \
        {c["id"] for c in load_json(DATA_DIR / "champions.json")["champions"]}


def test_viewer_pbe_copy_matches_data_pbe(tmp_path):
    """tools/refresh_pbe.sh ships data/pbe/ (notes stripped) to viewer/replay-data/pbe/, which the browser loads."""
    names = ("champions", "items", "augments", "augment_pools")
    files = [str(PBE_DIR / f"{n}.json") for n in names]
    subprocess.run([sys.executable, str(SIM_DIR / "tools/strip_notes.py"), str(tmp_path), *files], check=True, timeout=120)
    for n in names:
        assert load_json(tmp_path / f"{n}.json") == load_json(VIEWER_DIR / f"replay-data/pbe/{n}.json"), \
            f"viewer/replay-data/pbe/{n}.json is out of date; run sh simulator/tools/refresh_pbe.sh"


def test_game_data_dir_is_what_gets_loaded(run_json, tmp_path):
    """--game-data DIR (the Live/PBE switch) reads champions, items and augments from DIR.

    Uses the PBE files plus any live augment the enemy pool needs, so this checks the loading
    mechanism independently of the open PBE bug below.
    """
    for n in ("champions", "items"):
        shutil.copy(PBE_DIR / f"{n}.json", tmp_path / f"{n}.json")
    pbe_augs = load_json(PBE_DIR / "augments.json")
    live_augs = load_json(DATA_DIR / "augments.json")["augments"]
    merged = dict(pbe_augs["augments"])
    for k, v in live_augs.items():
        merged.setdefault(k, v)
    # An augment only this folder has, so the check holds on patches where PBE adds none (26.24)
    sample = next(iter(live_augs.values()))
    merged["DirOnlyTestAugment"] = {**sample, "name": "Dir Only Test Augment"}
    (tmp_path / "augments.json").write_text(json.dumps({"augments": merged}))
    out = run_json("mayhem_sim", ["--list", "--json", "--game-data", tmp_path])
    keys = {a["key"] for a in out["augments"]} - _HEADLINER_EXTRAS
    assert keys == set(merged)
    pbe_only = set(pbe_augs["augments"]) - set(live_augs)
    assert pbe_only <= keys and "DirOnlyTestAugment" in keys
    live = run_json("mayhem_sim", ["--list", "--json"])
    assert {a["key"] for a in live["augments"]} - _HEADLINER_EXTRAS == set(live_augs)




# ---------------------------------------------------------------- PBE augment pools (PBE best builds)

def _norm(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _datamine_augments():
    return load_json(SIM_DIR.parent / "data/pbe/kiwi-s3.json")["augments"]


def test_pbe_augments_follow_the_datamine():
    """The PBE patch's augments: live, less the removed and disabled ones, plus the added ones."""
    dm = _datamine_augments()
    live = {_norm(a["name"]) for a in load_json(DATA_DIR / "augments.json")["augments"].values()}
    pbe = {_norm(a["name"]) for a in load_json(PBE_DIR / "augments.json")["augments"].values()}
    added = {_norm(a["name"]) for a in dm["added"]} - {_norm("Pentakill (choose any ability)")}
    gone = {_norm(a["name"]) for a in dm["removed"]} | {
        _norm(c["name"]) for c in dm["changed"]
        if any("disabled" in str(x.get("pbe", "")).lower() for x in c["changes"])}
    assert pbe == (live - gone) | added


def test_pbe_pools_offer_only_pbe_augments_and_every_new_one():
    pbe = load_json(PBE_DIR / "augments.json")["augments"]
    live = set(load_json(DATA_DIR / "augments.json")["augments"])
    new = set(pbe) - live
    pools = load_json(PBE_DIR / "augment_pools.json")["pools"]
    assert pools.keys() == load_json(DATA_DIR / "augment_pools.json")["pools"].keys()
    for cid, pool in pools.items():
        assert set(pool) <= set(pbe), cid
        assert new <= set(pool), cid


def test_pbe_switch_uses_pbe_pools(run_json):
    live = run_json("mayhem_sim", ["--list", "--json"])
    pbe = run_json("mayhem_sim", ["--list", "--json", "--game-data", "data/pbe"])
    jinx = {c["id"]: set(c["augments"]) for c in pbe["champions"]}["Jinx"]
    live_keys, pbe_keys = {a["key"] for a in live["augments"]}, {a["key"] for a in pbe["augments"]}
    # Augments new on the PBE patch (26.22: One Hit Wonder, RISE) are offered there and not on live.
    # Some PBE patches add none (26.24); then the PBE pools still come from the PBE folder.
    new = pbe_keys - live_keys
    assert jinx and new <= jinx, new - jinx
    assert not new & {a for c in live["champions"] for a in c["augments"]}
    assert not (live_keys - pbe_keys) & jinx


def test_most_new_pbe_augments_are_modeled():
    """New PBE augments get effects from the PBE client's numbers; the rest say why they have none."""
    pbe = load_json(PBE_DIR / "augments.json")["augments"]
    new = [a for k, a in pbe.items() if k not in load_json(DATA_DIR / "augments.json")["augments"]]
    modeled = [a for a in new if a.get("stats") or a.get("effects")]
    # Some PBE patches add no augments (26.24), so this only checks the ones there are.
    for a in new:
        assert a in modeled or a.get("note", "").startswith("No effect in the simulator"), a["name"]


def test_pbe_list_json_loads(run_sim):
    proc = run_sim("mayhem_sim", ["--list", "--json", "--game-data", "data/pbe"])
    assert proc.returncode == 0, proc.stderr
    out = json.loads(proc.stdout)
    assert {a["key"] for a in out["augments"]} - _HEADLINER_EXTRAS == set(load_json(PBE_DIR / "augments.json")["augments"])


def test_pbe_fixed_build_runs(run_sim):
    proc = run_sim("mayhem_sim", ["--champ", "Jinx", *JINX_BUILD, "--game-data", "data/pbe",
                                  "--trials", "200", "--seed", "1", "--json"])
    assert proc.returncode == 0, proc.stderr
    assert json.loads(proc.stdout)["builds"][0]["summary"]["mean_dps"] > 0


# ---------------------------------------------------------------- other behaviour the site relies on

def test_combo_changes_cast_order(run_json):
    """--combo / combo_order (ffed6fa3): a different cast order changes the fight."""
    base = ["--champ", "Ahri", "--items", AP_ITEMS, "--trials", "300", "--seed", "2", "--json"]
    default = summary(run_json("mayhem_sim", base))
    explicit = summary(run_json("mayhem_sim", [*base, "--combo", "EQRW"]))  # Ahri's recommended combo
    other = summary(run_json("mayhem_sim", [*base, "--combo", "WRQE"]))
    strongest = summary(run_json("mayhem_sim", [*base, "--set", "combo_order=0"]))
    assert default == explicit
    assert other != default and strongest != default


def test_5v5_swapping_teams_gives_opposite_odds(run_json):
    """README: swapping the teams gives exactly the opposite odds (f1d9139b, #121)."""
    a = run_json("mayhem_sim", ["--champ", "Jinx", "--allies", "Lulu,Leona,Ahri,Darius",
                                "--team", "Malphite,Brand,Sivir,Nami,Trundle", "--trials", "200", "--seed", "5", "--json"])
    b = run_json("mayhem_sim", ["--champ", "Malphite", "--allies", "Brand,Sivir,Nami,Trundle",
                                "--team", "Jinx,Lulu,Leona,Ahri,Darius", "--trials", "200", "--seed", "5", "--json"])
    assert a["win_rate"] + b["win_rate"] == pytest.approx(1.0, abs=1e-9)


def test_trace_does_not_change_the_result(run_json, tmp_path):
    """Recording a replay never changes the random draws (README, Fight replays)."""
    args = ["--champ", "Veigar", "--items", AP_ITEMS, "--trials", "300", "--seed", "4", "--json"]
    plain = run_json("mayhem_sim", args)
    traced = run_json("mayhem_sim", [*args, "--trace", tmp_path / "t.json"])
    assert plain == traced
    tr = load_json(tmp_path / "t.json")
    assert tr["summary"]["mean_dps"] == plain["builds"][0]["summary"]["mean_dps"]


# Summons the replay draws: summon (u = its uid from 1000 up, x = model, a = how long it stays, ax/ay = where),
# unsummon, sattack (u = the enemy it hits, by = its uid), and its uid in the pos triples while it's out.
# Annie gets a fixed build: her searched best build can take Back To Basics, which seals Tibbers (her ultimate).
@pytest.mark.parametrize("champ, model, extra", [("Ivern", "daisy", []),
                                                 ("Annie", "tibbers", ["--items", "sorcerers,blackfire,lich_bane,rabadons,shadowflame,void_staff"]),
                                                 ("Viego", "viegosoul", [])])
def test_trace_shows_summons(run_sim, tmp_path, champ, model, extra):
    path = tmp_path / "t.json"
    run_sim("mayhem_sim", ["--champ", champ, "--trials", "60", "--seed", "1", "--json", "--trace", path] + extra, check=True)
    ev = load_json(path)["events"]
    summons = [e for e in ev if e["k"] == "summon"]
    assert summons and all(e["x"] == model and e["u"] >= 1000 for e in summons), summons[:3]
    uids = {e["u"] for e in summons}
    assert len(uids) == len(summons)
    for e in ev:
        if e["k"] in ("unsummon",):
            assert e["u"] in uids
        if e["k"] == "sattack":
            assert e["by"] in uids and e["u"] < 1000
        if e["k"] in ("damage", "kill", "spawn", "focus", "attack"):
            assert e["u"] < 1000  # enemies keep their own uids
    if model == "daisy":
        assert any(e["k"] == "sattack" for e in ev)
        assert any(e["k"] == "pos" and summons[0]["u"] in e["p"][0::3] for e in ev)
    if model == "viegosoul":  # he takes the soul as soon as it drops
        gone = {e["u"]: e["t"] for e in ev if e["k"] == "unsummon"}
        assert all(gone.get(s["u"]) == s["t"] for s in summons)


def test_short_and_long_fight_dps_are_reported(run_json):
    """#130: every summary reports dps_short_fight (first 6 s) and dps_long_fight (first 20 s)."""
    s = summary(run_json("mayhem_sim", ["--champ", "Jinx", *JINX_BUILD, "--trials", "300", "--seed", "1", "--json"]))
    assert s["dps_short_fight"] > 0 and s["dps_long_fight"] > 0


def test_5v5_rejects_duplicate_allies(run_sim):
    proc = run_sim("mayhem_sim", ["--champ", "Jinx", "--allies", "Lulu,Lulu,Leona,Ahri", "--trials", "20", "--seed", "1"])
    assert proc.returncode > 0


# ---------------------------------------------------------------- a new enemy after each kill

SHYVANA = ["--champ", "Shyvana", "--items", "sorcerers,gunblade,rabadons,shadowflame,stormsurge,void_staff",
           "--augs", "overloaded,eureka,ominous_pact,back_to_basics", "--seed", "3"]


def _traced(run_sim, tmp_path, extra=()):
    path = tmp_path / "trace.json"
    proc = run_sim("mayhem_sim", [*SHYVANA, *extra, "--json", "--trace", path])
    assert proc.returncode == 0, proc.stderr
    return load_json(path)


def test_fallen_enemy_is_replaced_by_a_new_random_champion(run_sim, tmp_path):
    fight = _traced(run_sim, tmp_path)["fight"]
    assert fight["kills"] >= 2
    assert len(fight["team"]) == len(set(fight["team"])) and len(fight["team"]) >= 3


def test_same_enemy_comes_back_when_asked(run_sim, tmp_path):
    # One enemy at a time (team_size=1), so the same one stepping back in is the whole team.
    assert len(_traced(run_sim, tmp_path, ["--set", "random_respawn=0,team_size=1"])["fight"]["team"]) == 1
    fight = _traced(run_sim, tmp_path, ["--team", "Ashe", "--set", "team_size=1"])["fight"]
    assert fight["kills"] >= 1 and fight["team"] == ["Ashe"]


def test_trace_has_cooldowns_with_the_builds_haste(run_sim, tmp_path):
    for a in _traced(run_sim, tmp_path)["abilities"]:
        assert 0 < a["build_cooldown"] <= a["cooldown"], a


# ---------------------------------------------------------------- Kit fixes for the furthest-off champions (2026-10-20)

def test_attacks_take_time_off_senna_q(run_sim, tmp_path):
    """Senna's attacks take 1 s off Piercing Darkness's cooldown (attack_cdr), so with no ability haste
    Q comes back sooner than its 15 s cooldown."""
    path = tmp_path / "senna.json"
    proc = run_sim("mayhem_sim", ["--champ", "Senna", "--items", "infinity_edge,berserkers", "--augs", "",
                                  "--seed", "3", "--json", "--trace", path,
                                  "--set", DUMMIES + ",fight_min=40,fight_max=40,target_hp=1000000"])
    assert proc.returncode == 0, proc.stderr
    casts = [e["t"] for e in load_json(path)["events"] if e["k"] == "cast" and e.get("s") == "Q"]
    assert len(casts) >= 3
    assert max(b - a for a, b in zip(casts, casts[1:])) < 14


@pytest.mark.parametrize("path", [DATA_DIR / "champions.json", PBE_DIR / "champions.json"], ids=["live", "pbe"])
def test_kit_fixes_in_data(path):
    """Requiem hits every enemy champion, Equinox's root hit counts at extra-hit weight, and Tormented
    Shadow and High Note grow with the target's missing Health."""
    champs = {c["id"]: {a["slot"]: a for a in c["abilities"]} for c in load_json(path)["champions"]}
    assert champs["Karthus"]["R"]["hits"][0]["scaling"]["const"] >= 4 * 200
    assert [h["calc"] for h in champs["Soraka"]["E"]["hits"]] == ["TotalDamage", "RootDamage"]
    assert champs["Morgana"]["W"]["missing_amp"] == 1.0
    assert champs["Seraphine"]["Q"]["missing_amp"] == 1.0 and champs["Seraphine"]["Q"]["missing_max"] == 0.75
    for champ, slot in (("Senna", "Q"), ("Kaisa", "E"), ("Shyvana", "Q"), ("Zeri", "E"), ("Graves", "E")):
        assert champs[champ][slot]["attack_cdr"] > 0, (champ, slot)


# ---------------------------------------------------------------- Optimize for shielding (2026-10-20)

def test_shielding_is_reported_and_ranked(run_json, run_sim, tmp_path):
    """The summary reports the damage your shields absorbed per fight, the trace carries it as a running
    total ("ab"), and --metric shielding is accepted."""
    args = ["--champ", "Riven", "--trials", "100", "--seed", "2", "--json"]  # Valor (E) shields herself
    assert summary(run_json("mayhem_sim", args))["shielding"] > 0
    assert summary(run_json("mayhem_sim", ["--champ", "Jinx", *JINX_BUILD, "--trials", "100", "--seed", "2", "--json"]))["shielding"] == 0
    run_json("mayhem_sim", [*args, "--trace", tmp_path / "t.json"])
    tr = load_json(tmp_path / "t.json")
    absorbed = [e["ab"] for e in tr["events"] if e["k"] in ("self", "death") and "ab" in e]
    assert absorbed and absorbed == sorted(absorbed)
    assert abs(absorbed[-1] - tr["fight"]["shielding"]) <= 1
    # The full build search (about 30 s on 4 cores since allies' damage and takedowns are simulated; CI runners are slower).
    proc = run_sim("mayhem_sim", ["--champ", "Riven", "--metric", "shielding", "--trials", "20", "--seed", "1", "--json"], timeout=180)
    assert proc.returncode == 0, proc.stderr


# ---------------------------------------------------------------- Training dummy like the game's (2026-10-20)

def test_training_dummy_is_like_the_practice_dummy(run_json):
    """The dummy never dies (its Health refills), never hits back or crowd controls you, and every
    fight lasts the usual fight length (fight_mean), so the result is the champion's DPS at her own attack rate
    (Jinx 0.6 from her real games since 2026-11-29; it was 1,000+ at every attack window)."""
    s = summary(run_json("mayhem_sim", ["--champ", "Jinx", *JINX_BUILD, "--set", "fixed_target=1,target_hp=500",
                                        "--trials", "50", "--seed", "1", "--json"]))
    assert s["kills_per_minute"] == 0 and s["damage_taken"] == 0 and s["survival_rate"] == 1
    assert s["time_alive"] == 18.0 and s["mean_dps"] > 800


def test_dummy_held_at_half_health_counts_missing_health_damage(run_json):
    """dummy_hp=0.5 holds the dummy at half Health, so missing-Health damage (Jinx's R, Kraken Slayer)
    grows, and the dummy still never dies. The home page ranks champions on this dummy."""
    def run(extra):
        return summary(run_json("mayhem_sim", ["--champ", "Jinx", "--items", "kraken,infinity_edge",
                                               "--set", "fixed_target=1" + extra, "--trials", "200", "--seed", "5", "--json"]))
    full, half = run(",dummy_hp=1"), run(",dummy_hp=0.5")
    assert run("")["mean_dps"] == full["mean_dps"], "dummy_hp=1 should be the default dummy"
    assert half["share_by_source"]["R"] > 1.5 * full["share_by_source"]["R"]
    assert half["mean_dps"] > full["mean_dps"]
    assert half["kills_per_minute"] == 0 and half["survival_rate"] == 1


# ---------------------------------------------------------------- Damage per second over all the time fought (2026-11-13)

def test_damage_per_second_is_all_damage_over_all_time(run_json):
    """mean_dps is the damage of every fight over the seconds of every fight, not the average of each fight's
    own rate. Averaging rates counted a fight that ended two seconds after one big combo like a long one, so
    burst builds that die fast were overrated (the match with real games' damage shares went from 0.47 to 0.54
    when this changed). AP Malphite bursts and nearly always dies: his rate must equal damage per fight over time
    alive (a fight he survives counts its full length as time alive)."""
    s = summary(run_json("mayhem_sim", ["--champ", "Malphite", "--items", "sorcerers,rabadons,malignance,void_staff,shadowflame,stormsurge",
                                        "--augs", "recursion,arcane_axiom", "--trials", "300", "--seed", "3", "--json"]))
    assert s["survival_rate"] < 0.05 and s["time_alive"] > 1
    assert s["mean_dps"] == pytest.approx(s["damage_per_fight"] / s["time_alive"], rel=0.01)
    # The fights' own rates are skewed by the short ones, so their middle sits above the pooled rate here.
    assert s["p5"] <= s["mean_dps"] < s["median"] <= s["p95"]


def test_build_search_ranks_by_the_same_damage_per_second(run_json):
    """The search's ranking and the summary use one definition, so the best build's summary leads the list."""
    out = run_json("mayhem_sim", ["--champ", "Annie", "--trials", "200", "--seed", "2", "--json"])
    dps = [b["summary"]["mean_dps"] for b in out["builds"]]
    assert dps == sorted(dps, reverse=True)


# ---------------------------------------------------------------- Kit fixes checked against the wiki (2026-11-13)

def kit_of(name, path=None):
    champ = next(c for c in load_json(path or DATA_DIR / "champions.json")["champions"] if c["id"] == name)
    return champ, {a["slot"]: a for a in champ["abilities"]}


@pytest.mark.parametrize("path", [DATA_DIR / "champions.json", PBE_DIR / "champions.json"], ids=["live", "pbe"])
def test_kit_fixes_are_in_the_data(path):
    morde, m = kit_of("Mordekaiser", path)
    assert morde["kit"]["effects"]["magic_pen_pct_kit"] == 0.15      # Death's Grasp passive
    assert m["Q"]["solo_mult"] == 1.5                                # Obliterate on an isolated enemy
    assert m["W"]["shield"]["scaling"] == {"max_hp": 0.2}            # Indestructible
    _, s = kit_of("Swain", path)
    pet = s["R"]["pet"]
    assert s["R"]["hits"] == [] and pet["around"] == 650 and pet["sustain"] > 0 and pet["heal"]["bonus_hp"] > 0
    assert pet["slam_cooldown"] == 8 and pet["slam"][0]["calc"] == "DemonflareDamageTotal"
    _, b = kit_of("Belveth", path)
    assert b["E"]["missing_amp"] == 1.0
    _, a = kit_of("Ashe", path)
    assert a["R"]["cc"] == {"type": "stun", "duration": 1.5}


def test_swain_ultimate_drains_for_as_long_as_he_fights(run_json):
    """Demonic Ascension was one cast of six ticks and one Demonflare. It now drains (damage and healing) for as
    long as an enemy is in its reach, with a Demonflare every 8 s, so it heals far more over a long fight."""
    def run(r_chance):
        return summary(run_json("mayhem_sim", ["--champ", "Swain", "--items", "spirit_visage,mercurys,rylais,riftmaker,liandrys,rod_of_ages",
                                               "--set", f"r_ready_chance={r_chance},enemy_damage_scale=0.5,ally_damage=0",  # no ally kills cutting the drain short
                                               "--trials", "100", "--seed", "4", "--json"]))
    with_r, without = run(1), run(0)
    assert with_r["share_by_source"]["R"] > 0.1 and without["share_by_source"]["R"] == 0
    assert with_r["healing"] > without["healing"] + 500
    assert with_r["time_alive"] > without["time_alive"]


def test_mordekaiser_shield_scales_with_max_health(run_json):
    """Indestructible's shield is a share of his max Health (it was the 5% floor): more Health, more shielding."""
    def run(items):
        return summary(run_json("mayhem_sim", ["--champ", "Mordekaiser", "--items", items, "--trials", "100", "--seed", "4", "--json"]))
    assert run("riftmaker,liandrys,warmogs")["shielding"] > 1.2 * run("riftmaker,liandrys")["shielding"] > 0


def _hs_out(run_json, champ, items, augs, *extra):
    out = run_json("mayhem_sim", ["--champ", champ, "--items", items, "--augs", augs, "--trials", 300, "--seed", 1,
                                  *extra, "--json"])
    return summary(out)["heal_shield_out"]


def test_heal_shield_allies_leaves_out_self_healing(run_json):
    """heal_shield_allies is only what goes to teammates: a tank's own healing (Ravenous Bind) counts in
    heal_shield_out outside a 5v5 but never for allies, while an enchanter's ally heals and shields do."""
    def run(champ, items, augs=""):
        args = ["--champ", champ, "--trials", "60", "--seed", "7", "--json"] + (["--items", items] if items else []) + (["--augs", augs] if augs else [])
        return summary(run_json("mayhem_sim", args))
    tank = run("Leona", "sorcerers,heartsteel,warmogs,rod_of_ages,dusk_and_dawn,spirit_visage", "hellbent,tank_engine,ravenous_bind,goliath")
    assert tank["heal_shield_out"] > 10000 and tank["heal_shield_allies"] == 0
    support = run("Janna", "moonstone,redemption,ardent_censer,dawncore,flowing_water,locket")
    assert 0 < support["heal_shield_allies"] <= support["heal_shield_out"]
    # Karma's E (Inspire) shields an ally (a hand override that needed the ally flag); ally-only heals (Senna Q)
    # count after the Howling Abyss cut on ally heals, the same as in heal_shield_out.
    assert run("Karma", "shurelyas,moonstone,redemption,ardent_censer,flowing_water,locket")["heal_shield_allies"] > 0
    senna = run("Senna", "")
    assert senna["heal_shield_allies"] == pytest.approx(senna["heal_shield_out"], abs=1)


@pytest.mark.parametrize("champ", ["Lulu", "Janna"])
def test_heal_modifiers_multiply_with_heal_and_shield_power(run_json, champ):
    # League wiki, Heal and shield power: the stat "stacks additively with itself, but multiplicatively with other
    # heal modifiers". First-Aid Kit's +20% heal and shield power must still be +20% on top of Back To Basics' 35%
    # increased healing and shielding (additively it would be 1.55 / 1.35 = +14.8%).
    items = "locket,jaksho"
    alone = _hs_out(run_json, champ, items, "first_aid_kit") / _hs_out(run_json, champ, items, "")
    with_btb = (_hs_out(run_json, champ, items, "first_aid_kit,back_to_basics")
                / _hs_out(run_json, champ, items, "back_to_basics"))
    assert alone == pytest.approx(1.2, abs=0.02)
    assert with_btb == pytest.approx(alone, abs=0.02)


def test_jaksho_resist_boost_raises_protein_shake(run_json, tmp_path):
    # Protein Shake reads bonus armor and MR, so Jak'Sho's +30% bonus resists after 5 s raise heal and shield power
    # too. Same fights with Jak'Sho's boost turned off: Protein Shake must gain clearly less (3% here; about 6% with
    # the fix, 0.3% without).
    for f in DATA_DIR.glob("*.json"):
        shutil.copy(f, tmp_path / f.name)
    items_json = load_json(DATA_DIR / "items.json")
    items_json["items"]["jaksho"]["effects"]["resist_boost"] = 0.0
    (tmp_path / "items.json").write_text(json.dumps(items_json))
    build, fight = "locket,jaksho,warmogs", ["--set", "fight_mean=30,enemy_damage_scale=0.3"]

    def gain(*gd):
        return (_hs_out(run_json, "Taric", build, "protein_shake", *fight, *gd)
                / _hs_out(run_json, "Taric", build, "", *fight, *gd))

    assert gain() > 1.03 * gain("--game-data", tmp_path)


# ---------------------------------------------------------------- Realistic vs simple fights (2026-11-29)

def test_simple_mode_uses_every_attack_window_and_every_hit_lands(run_json):
    """realistic=0 is the plain calculation (the Simulator page's Simple mode): a champion with an attack rate
    measured from real games (Jinx 0.6) attacks in every window, no skillshot is dodged and every enemy ability
    lands. So Jinx deals far more than in the default realistic fight (she also kills faster, so she can take
    less), and realistic=0 ignores a dodge_chance given alongside it."""
    def run(sets):
        return summary(run_json("mayhem_sim", ["--champ", "Jinx", *JINX_BUILD, "--set", sets,
                                               "--trials", "200", "--seed", "4", "--json"]))
    real, simple = run("realistic=1"), run("realistic=0")
    assert simple["damage_per_fight"] > 1.2 * real["damage_per_fight"]
    assert run("realistic=0,dodge_chance=0.9")["damage_per_fight"] == simple["damage_per_fight"]


def test_realistic_zhonyas_is_pressed_on_what_the_player_sees(run_json):
    """Realistic Zhonya's has no foresight (Nico 2026-11-29): it is pressed once Health is seen under stasis_hp of
    its maximum, after a reaction (stasis_react seconds on average), and a hit that kills first kills. So a quicker
    reaction keeps Lux alive longer, pressing it at all beats never pressing it (stasis_hp=0), and Simple mode
    (realistic=0) keeps the perfect Stasis on the exact killing hit, ignoring both settings."""
    def run(sets):
        return summary(run_json("mayhem_sim", ["--champ", "Lux", "--items", "sorcerers,ludens,rabadons,shadowflame,void_staff,zhonyas",
                                               "--augs", "back_to_basics,marksmage,witchful_thinking,archmage", "--set", sets,
                                               "--trials", "200", "--seed", "4", "--json"]))
    never, default, instant = run("stasis_hp=0"), run("realistic=1"), run("stasis_react=0")
    assert never["time_alive"] < default["time_alive"] < instant["time_alive"]
    assert run("realistic=0,stasis_hp=0,stasis_react=1") == run("realistic=0")


def test_anivia_storm_stays_where_it_was_placed(run_json):
    """Glacial Storm is placed on the target's spot and stays there (wiki), dealing half its rate while it forms
    and 300% after; it ends when no enemy has been in it for a second, on hard crowd control, beyond its tether
    or without mana. It used to follow the target at x2.5 and was about a third of Anivia's damage, which put her
    +12.5 points of team damage over real games. It still deals damage, but Frostbite now leads by far. Since enemies
    run once low (flee_hp 0.4, 2026-12-05) Frostbite's lead is smaller (E 0.30, R 0.17 at seed 4), and Anivia's
    simulated team share moved from 23.8% to 19.4% against 18.2% in real games."""
    s = summary(run_json("mayhem_sim", ["--champ", "Anivia", "--set", "team_size=5", "--trials", "200", "--seed", "4", "--json"]))
    src = s["share_by_source"]
    assert 0.02 < src["R"] < 0.2
    assert src["E"] > 1.5 * src["R"]


def test_casters_attack_at_their_own_measured_rate(run_json):
    """Casters' basic attacks follow each champion's own real games (Nico 2026-11-29: some poke from range, others
    weave attacks between abilities). Range doesn't predict it, so champions whose archived attack damage was clearly
    off at the caster rate (0.4) carry their own kit attack_rate. Simple mode (realistic=0) uses every attack window,
    so going from Realistic to Simple adds more basic-attack damage for Vel'Koz and Ahri (the caster rate 0.4; Vel'Koz's
    own 0.25 was reset 2026-12-04 after it failed a split-half re-test) than for Swain (0.79). Measured as basic-attack damage per second, not its share: Simple mode's other
    switches move the rest of the damage too (on the 30 Hz tick a share ordered Ahri over Vel'Koz). One fixed build for
    both modes: with the build search each mode could pick other augments (Heavy is the Crown over Forged by the
    Master moved Ahri's ratio from 2.1 to 1.6), which measured the search, not the attack rate."""
    def attacks(champ, realistic):
        s = summary(run_json("mayhem_sim", ["--champ", champ, "--items", "sorcerers,ludens,shadowflame,rabadons,void_staff",
                                            "--set", f"realistic={realistic}", "--trials", "150", "--seed", "4", "--json"]))
        return s["share_by_source"]["Basic attacks"] * s["mean_dps"]
    kit = {c["id"]: (c.get("kit") or {}).get("effects", {}).get("attack_rate") for c in load_json(DATA_DIR / "champions.json")["champions"]}
    assert kit["Swain"] > 0.6 and not kit["Velkoz"] and not kit["Ahri"]
    more = {c: attacks(c, 0) / attacks(c, 1) for c in ("Velkoz", "Ahri", "Swain")}
    # With the build fixed: Vel'Koz 2.2x, Ahri 2.0x, Swain 1.2x (2026-12-04, seed 4; Vel'Koz was 3.3x at 0.25).
    assert min(more["Velkoz"], more["Ahri"]) > 1.4 * more["Swain"]


def test_a_ready_ultimate_is_not_starved_by_high_haste(run_json):
    """With very high ability haste (Eureka, Recursion) Vladimir's basic abilities came back before his ultimate's
    turn in the cast order, so Hemoplague was never cast (found by tools/build_sweep.py, 2026-11-29). A ready
    ultimate that has waited 3 seconds now goes next. Xerath's Rite of the Arcane reaches 5000 (wiki)."""
    s = summary(run_json("mayhem_sim", ["--champ", "Vladimir", "--items", "spirit_visage,warmogs,heartsteel,rabadons,cosmic_drive,riftmaker",
                                        "--augs", "tank_engine,eureka,warlock_juicebox,recursion", "--trials", "60", "--seed", "7", "--json"]))
    assert s["share_by_source"].get("R", 0) > 0.01
    xerath = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == "Xerath")
    assert next(a for a in xerath["abilities"] if a["slot"] == "R")["geometry"]["range"] == 5000


def test_runaans_bolts_only_go_to_enemies_in_front(run_json):
    """Wind's Fury fires its bolts at up to 2 enemies in front of you (180 degrees, League wiki), not at enemies behind.
    Before 2026-11-30 any enemy within attack range got one, and Runaan's holders were the simulator's most overrated
    item in the archive (+6.1 points of team damage against the champion's other players; +5.9 with this rule). In a
    5v5 the bolts still land: Yunara's Runaan's build deals more item damage than the same build without it."""
    def items_dps(items):
        s = summary(run_json("mayhem_sim", ["--champ", "Yunara", "--items", items, "--set", "team_size=5",
                                            "--trials", "120", "--seed", "7", "--json"]))
        return s["share_by_source"]["Items and augments"] * s["mean_dps"]
    assert items_dps("berserkers,infinity_edge,yuntal,lord_dominiks,runaans") > 1.1 * items_dps("berserkers,infinity_edge,yuntal,lord_dominiks")


def test_rylais_slow_and_ice_cold_count_as_crowd_control(run_json):
    """Rylai's Crystal Scepter's Rimefrost (damaging abilities slow 30% for 1 s, client tooltip 16.23) and Ice Cold
    (your slows take 75 more Move Speed off, wiki) were not modeled before 2026-11-30 (Nico's test-case verdict 22:
    give slows a value). Rylai's adds slow seconds; Ice Cold makes them count stronger, not longer."""
    def cc(items, augs=None):
        args = ["--champ", "Lillia", "--items", items, "--set", "team_size=5", "--trials", "120", "--seed", "7", "--json"]
        if augs:
            args += ["--augs", augs]
        s = summary(run_json("mayhem_sim", args))
        return s["cc_seconds"], s["cc_hard_seconds"]
    base, rylais = cc("ludens,sorcerers,liandrys,rabadons"), cc("ludens,sorcerers,liandrys,rylais")
    assert rylais[0] > base[0] + 2
    cold = cc("ludens,sorcerers,liandrys,rylais", "ice_cold")
    assert abs(cold[0] - rylais[0]) < 0.5 and cold[1] > rylais[1] + 1


def test_team_resist_cuts_are_reported_for_allies(run_json):
    """Cuts on an enemy's resists help every ally (Nico 2026-11-30): ally_amp is how much more damage allies deal
    because of yours, averaged over the fight. Abyssal Mask (nearby enemies take 12% more magic damage from anyone)
    and Black Cleaver's Carve report it; an item without a cut reports none. Malignance's Hatefog now cuts 10 Magic
    Resist, so it reports a little too."""
    def amp(champ, items):
        return summary(run_json("mayhem_sim", ["--champ", champ, "--items", items, "--set", "team_size=5",
                                                "--trials", "60", "--seed", "7", "--json"]))["ally_amp"]
    assert amp("Gwen", "sorcerers,nashors,riftmaker") == 0
    assert amp("Gwen", "sorcerers,nashors,abyssal_mask") > 0.01
    assert amp("Gwen", "sorcerers,nashors,malignance") > 0
    assert amp("Darius", "plated,stridebreaker,black_cleaver") > 0.015  # 0.0199 after main's one-Carve-stack-per-frame (#1007)


# Item Haste (Apex Inventor, 100) shortens every item cooldown, passives as well as actives (wiki Haste#Item haste and
# its item cooldown table); before, only actives used it. Unending Despair heals for 250% of what it drains (item bin
# HealMultiplier), which wasn't modeled. Thread "Prepare Augment items tier list", 2026-12-01.
MUNDO = ["--champ", "DrMundo", "--trials", "200", "--seed", "7", "--threads", "1", "--json"]


def test_item_haste_shortens_unending_despairs_drain(run_json):
    base = summary(run_json("mayhem_sim", MUNDO + ["--items", "plated,warmogs,unending_despair"]))
    haste = summary(run_json("mayhem_sim", MUNDO + ["--items", "plated,warmogs,unending_despair", "--augs", "apex_inventor"]))
    assert haste["healing"] > base["healing"], (base["healing"], haste["healing"])
    # the drain's own damage (items' share of it); the fight's total can move either way as enemies die sooner
    drain = lambda s: s["damage_per_fight"] * s["share_by_source"]["Items and augments"]  # noqa: E731
    assert drain(haste) > 1.3 * drain(base), (drain(base), drain(haste))


def test_unending_despair_heals_from_its_drain(run_json):
    # On a tank with no healing of its own (Malphite), Unending Despair's drain heal shows plainly: about twice the
    # healing of Randuin's in the same slot (without the heal they're even). It was compared with Spirit Visage on
    # Dr. Mundo, whose own regeneration (amplified by Spirit Visage) grew with main's 12-10 healing changes.
    args = ["--champ", "Malphite", "--trials", "200", "--seed", "7", "--threads", "1", "--json"]
    with_ud = summary(run_json("mayhem_sim", args + ["--items", "plated,jaksho,unending_despair"]))
    randuins = summary(run_json("mayhem_sim", args + ["--items", "plated,jaksho,randuins"]))
    assert with_ud["healing"] > 1.5 * randuins["healing"], (with_ud["healing"], randuins["healing"])


def test_item_haste_leaves_items_without_cooldowns_alone(run_json):
    # Warmog's and Spirit Visage have no cooldown: Apex Inventor changes nothing for a build of only those.
    base = summary(run_json("mayhem_sim", MUNDO + ["--items", "plated,warmogs,spirit_visage"]))
    haste = summary(run_json("mayhem_sim", MUNDO + ["--items", "plated,warmogs,spirit_visage", "--augs", "apex_inventor"]))
    assert haste["damage_per_fight"] == base["damage_per_fight"] and haste["healing"] == base["healing"]


def test_item_haste_shortens_spellblade(run_json):
    args = ["--champ", "Ezreal", "--items", "lich_bane", "--trials", "200", "--seed", "7", "--threads", "1", "--json",
            "--set", DUMMIES]
    base = summary(run_json("mayhem_sim", args))
    haste = summary(run_json("mayhem_sim", args + ["--augs", "apex_inventor"]))
    assert haste["damage_per_fight"] > base["damage_per_fight"]


# Between fights (Nico 2026-12-06: "see if the ones between fights can be ranked"): item haste brings cooldowns back
# for more fights (real fight gaps, model fight_ready_by_cooldown). Lifelines and Zhonya's do so only with
# lifeline_ready_from_cooldown (off by default; augment_items.py turns it on for Item Haste augments).
BETWEEN = "lifeline_ready_from_cooldown=1"


def test_lifeline_is_up_less_often_between_fights_and_item_haste_brings_it_back(run_json):
    args = ["--champ", "Sett", "--items", "steraks", "--trials", "600", "--seed", "1", "--threads", "1", "--json"]
    always = summary(run_json("mayhem_sim", args))
    gaps = summary(run_json("mayhem_sim", args + ["--set", BETWEEN]))
    haste = summary(run_json("mayhem_sim", args + ["--set", BETWEEN, "--augs", "apex_inventor"]))
    assert gaps["shielding"] < always["shielding"], (always["shielding"], gaps["shielding"])
    assert gaps["shielding"] < haste["shielding"] <= always["shielding"], (gaps["shielding"], haste["shielding"])
    # off by default: one fight with the lifeline always up, haste or not
    assert summary(run_json("mayhem_sim", args + ["--augs", "apex_inventor"]))["shielding"] == always["shielding"]


def test_item_haste_adds_heartsteel_stacks_and_speeds_mana_charge(run_json):
    def hp(champ, items, augs=(), level=14):
        out = run_json("mayhem_sim", ["--champ", champ, "--items", items, "--sheet", "--set", f"level={level}"]
                       + (["--augs", ",".join(augs)] if augs else []))
        return out["sheet"]
    base, haste = hp("Chogath", "heartsteel")["maxHealth"], hp("Chogath", "heartsteel", ["apex_inventor"])["maxHealth"]
    assert 0 < haste - base < 400, (base, haste)  # more stacks, at most the 400 standing in for a game's
    assert hp("Chogath", "warmogs", ["apex_inventor"])["maxHealth"] == hp("Chogath", "warmogs")["maxHealth"]
    # A Tear's Mana Charge is an item cooldown (8 s): with haste it is full sooner (Mayhem fills it by about level 8)
    assert hp("Ryze", "archangels", ["apex_inventor"], 5)["resourceMax"] > hp("Ryze", "archangels", level=5)["resourceMax"]
