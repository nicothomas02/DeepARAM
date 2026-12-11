"""Integrity of simulator/data/*.json (live and PBE) and the committed simulator outputs the site reads.

Pure data checks: no simulator run needed except where noted.
"""
from __future__ import annotations

import json
import math
import re

import pytest

from sim_paths import DATA_DIR, PBE_DIR, SIM_DIR, VIEWER_DIR, load_json

PATCHES = {"live": DATA_DIR, "pbe": PBE_DIR}
DATA_FILES = sorted(DATA_DIR.glob("*.json")) + sorted(PBE_DIR.glob("*.json")) + \
    sorted((VIEWER_DIR / "replay-data").glob("*.json")) + sorted((VIEWER_DIR / "replay-data/pbe").glob("*.json"))
RARITIES = {"prismatic", "gold", "silver"}


def rel(p):
    return str(p.relative_to(SIM_DIR))


def strict_load(path):
    def bad_constant(c):
        raise ValueError(f"{path}: non-standard JSON constant {c}")
    with open(path, encoding="utf-8") as fh:
        return json.load(fh, parse_constant=bad_constant)


def leaves(x, path=""):
    if isinstance(x, dict):
        for k, v in x.items():
            yield from leaves(v, f"{path}.{k}")
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from leaves(v, f"{path}[{i}]")
    else:
        yield path, x


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def champions(patch):
    return load_json(PATCHES[patch] / "champions.json")["champions"]


def items(patch):
    return load_json(PATCHES[patch] / "items.json")["items"]


def augments(patch):
    return load_json(PATCHES[patch] / "augments.json")["augments"]


# ---------------------------------------------------------------- every file parses, no NaN / Infinity

@pytest.mark.parametrize("path", DATA_FILES, ids=rel)
def test_file_parses_without_nan(path):
    data = strict_load(path)  # rejects NaN / Infinity tokens
    bad = [p for p, v in leaves(data) if is_num(v) and not math.isfinite(v)]
    assert not bad, bad[:10]


# Negative numbers are legitimate only for these keys (penalties and reductions).
# K'Sante R All Out trades away max Health and bonus resists (buff penalties max_hp_pct, armor/mr_bonus_*).
# A best build's bonus move speed is below 0 when an augment's move speed penalty (ms_pct, Heavy Is The Crown's
# Burden on the PBE) outweighs its boots. A level step ("x_lv6", the game's ByCharLevelBreakpoints) can be a cut
# (Vex's Doom cooldown, -3 at levels 6, 11 and 16).
NEGATIVE_OK = re.compile(r"_lv\d+$|\.(ability_haste|crit_damage|damage_amp|hp_mult|ms_pct)$|\.buff\.(max_hp_pct|armor_bonus_armor|mr_bonus_mr)$"
                         r"|\.summary\.bonus_move_speed$")


# Inputs only (outputs such as replay positions and fight-length edges are legitimately negative);
# champions.json gets its own, alt-aware check below.
INPUT_FILES = [p for p in DATA_FILES if "replay-data" not in p.parts or p.parent.name == "pbe"]


@pytest.mark.parametrize("path", [p for p in INPUT_FILES if p.name != "champions.json"], ids=rel)
def test_no_unexpected_negative_numbers(path):
    bad = [(p, v) for p, v in leaves(strict_load(path)) if is_num(v) and v < 0 and not NEGATIVE_OK.search(p)]
    assert not bad, bad[:10]


# ---------------------------------------------------------------- champions.json

@pytest.mark.parametrize("patch", PATCHES)
def test_champion_stats_are_sane(patch):
    champs = champions(patch)
    assert len(champs) >= 170
    ids = [c["id"] for c in champs]
    nums = [c["champion_id"] for c in champs]
    assert len(set(ids)) == len(ids) and len(set(nums)) == len(nums)
    problems = []
    for c in champs:
        st = c["stats"]
        for k in ("hp", "ad", "attack_speed", "move_speed", "attack_range", "attack_speed_ratio"):
            if not st.get(k, 0) > 0:
                problems.append((c["id"], k, st.get(k)))
        for k, v in st.items():
            if not (is_num(v) and math.isfinite(v) and v >= 0):
                problems.append((c["id"], k, v))
        for a in c["abilities"]:
            if a["slot"] not in "QWER" or not a.get("cooldown", 0) >= 0 or not a.get("cast_time", 0) >= 0:
                problems.append((c["id"], a["slot"], a.get("cooldown"), a.get("cast_time")))
            for g, v in a.get("geometry", {}).items():
                if is_num(v) and v < 0:
                    problems.append((c["id"], a["slot"], g, v))
            for h in a["hits"]:
                if h["type"] not in ("magic", "physical", "true"):
                    problems.append((c["id"], a["slot"], h["calc"], h["type"]))
                # Alternatives aren't counted (Lucian R's bullet count is stored as one).
                if not h["alt"] and any(v < 0 for v in h["scaling"].values()):
                    problems.append((c["id"], a["slot"], h["calc"], h["scaling"]))
        if c["mayhem"]["damage_dealt"] <= 0 or c["mayhem"]["damage_taken"] <= 0:
            problems.append((c["id"], "mayhem", c["mayhem"]))
    assert not problems, problems[:15]


@pytest.mark.parametrize("name", ["champion_overrides.json", "passives.json", "kit_passives.json", "combos.json"])
def test_hand_written_files_name_real_champions(name):
    ids = {c["id"] for c in champions("live")}
    keys = {k for k in load_json(DATA_DIR / name) if not k.startswith("_")}
    assert keys <= ids, f"{name} names champions champions.json doesn't have: {sorted(keys - ids)}"
    assert {c["id"] for c in champions("pbe")} >= keys


def test_champion_overrides_target_real_slots():
    for champ, ov in load_json(DATA_DIR / "champion_overrides.json").items():
        if champ.startswith("_"):
            continue
        assert set(ov) <= {"Q", "W", "E", "R", "death"}, (champ, set(ov))


def test_every_champion_has_a_valid_combo():
    combos = load_json(DATA_DIR / "combos.json")
    for c in champions("live"):
        combo = combos.get(c["id"])
        assert combo and re.fullmatch(r"[QWER]{1,4}", combo) and len(set(combo)) == len(combo), (c["id"], combo)


# ---------------------------------------------------------------- items and augments

@pytest.mark.parametrize("patch", PATCHES)
def test_items(patch):
    its = items(patch)
    ids = [v["id"] for v in its.values()]
    assert len(set(ids)) == len(ids)
    for k, v in its.items():
        # "transformed": Muramana, Seraph's, Fimbulwinter, Diadem (item_effects.json "transforms"), never bought directly.
        assert v["slot"] in ("boots", "legendary", "component", "starter", "reward", "transformed"), k
        assert v["name"] and v["cost"] >= 0, k
        assert all(is_num(x) and x >= 0 for x in v["stats"].values()), (k, v["stats"])
    assert sum(v["slot"] == "boots" for v in its.values()) >= 3
    # The whole Howling Abyss shop (consumables aside), so components and starters are there too.
    for key in ("sheen", "tiamat", "guardians_blade", "gluttonous", "golden_spatula"):
        assert key in its, key
    # Mayhem's shop doesn't sell the Doran's items.
    assert not [k for k in its if k.startswith("dorans_")]


def test_item_effects_match_items():
    its = items("live")
    by_id = {str(v["id"]): k for k, v in its.items()}
    eff = load_json(DATA_DIR / "item_effects.json")
    entries = {k: e for g in ("boots", "items", "components", "starters", "rewards", "transforms") for k, e in eff[g].items()}
    for item_id, e in entries.items():
        assert by_id.get(item_id) == e["key"], (item_id, e["key"])
    assert set(by_id) == set(entries), "items.json and item_effects.json list different items"


@pytest.mark.parametrize("patch", PATCHES)
def test_augments(patch):
    augs = augments(patch)
    ids = [v["id"] for v in augs.values()]
    assert len(set(ids)) == len(ids)
    for k, v in augs.items():
        assert v["name"] and v["rarity"] in RARITIES, k
        modeled = bool(v.get("stats")) or bool(v.get("effects"))
        assert modeled or v.get("note"), f"{k} has no effect and no note saying why"


def test_list_json_modeled_flag_matches_data(list_json):
    # Headliner pieces and stat shards (data/headliners.json) list as augments tagged "headliner".
    extra = load_json(DATA_DIR / "headliners.json")["augments"]
    augs = {**extra, **augments("live")}
    for a in list_json["augments"]:
        d = augs[a["key"]]
        assert a["modeled"] == (bool(d.get("stats")) or bool(d.get("effects"))), a["key"]
        assert bool(a.get("headliner")) == (a["key"] in extra or a["key"] in {"heavy", "power", "thrash", "doom"}), a["key"]


def test_headliner_pieces_never_join_augment_pools(list_json):
    """Pentakill empowerments, HEARTSTEEL stickers and stat shards are never regular augment picks."""
    tagged = {a["key"] for a in list_json["augments"] if a.get("headliner")}
    assert {"heavy", "power", "thrash", "doom", "sticker_ksante", "shard_g_ad"} <= tagged
    for c in list_json["champions"]:
        assert not tagged & set(c["augments"]), c["id"]
    keys = {h["key"]: h for h in list_json["headliners"]}
    assert keys["kda"]["augment_slots"] == 5 and keys["superfans"]["level_cap"] == 21


# ---------------------------------------------------------------- augment pools

def test_augment_pools_reference_real_champions_and_augments():
    pools = load_json(DATA_DIR / "augment_pools.json")["pools"]
    champ_nums = {str(c["champion_id"]): c["id"] for c in champions("live")}
    augs = augments("live")
    assert set(pools) == set(champ_nums), (sorted(set(pools) - set(champ_nums)), sorted(set(champ_nums) - set(pools)))
    for num, pool in pools.items():
        assert len(pool) == len(set(pool)) and len(pool) >= 40, champ_nums[num]
        missing = set(pool) - set(augs)
        assert not missing, (champ_nums[num], sorted(missing))


def test_augment_pools_are_up_to_date():
    # The pools are every modelled augment picked on each champion in data/cn/builds; a new patch's
    # augments or new picks leave them stale until tools/build_augment_pools.py runs again.
    import importlib.util
    spec = importlib.util.spec_from_file_location("build_augment_pools", SIM_DIR / "tools" / "build_augment_pools.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    key_of = mod.augment_keys()
    want = mod.live_pools(key_of)
    have = load_json(DATA_DIR / "augment_pools.json")["pools"]
    stale = {num: sorted(set(want.get(num, [])) ^ set(have.get(num, []))) for num in set(want) | set(have)}
    stale = {num: d for num, d in stale.items() if d}
    assert not stale, f"run python3 simulator/tools/build_augment_pools.py: {len(stale)} champions differ, e.g. {sorted(stale.items())[:3]}"
    pbe = mod.pbe_pools(want, set(key_of.values()))
    if pbe is not None:
        assert load_json(PBE_DIR / "augment_pools.json")["pools"] == pbe[0], "run python3 simulator/tools/build_augment_pools.py (PBE pools are stale)"


# ---------------------------------------------------------------- builds reference real ids

def check_build(where, build, item_keys, aug_keys, sizes=None):
    bad_items = [i for i in build["items"] if i not in item_keys]
    bad_augs = [a for a in build["augments"] if a not in aug_keys]
    assert not bad_items and not bad_augs, (where, bad_items, bad_augs)
    if sizes:
        assert (len(build["items"]), len(build["augments"])) == sizes, (where, build)


def test_enemy_pool_builds_live():
    pool = load_json(DATA_DIR / "cn_enemy_pool.json")
    nums = {c["champion_id"] for c in champions("live")}
    its, augs = set(items("live")), set(augments("live"))
    for e in pool["enemies"]:
        assert e["champion_id"] in nums, e["id"]
        assert e["weight"] > 0 and e["hp"] > 0, e["id"]
        check_build(e["id"], e["build"], its, augs, (6, 4))


def test_enemy_pool_builds_pbe():
    """Pool builds come from live games; gear the PBE patch removed is left out of them there (not an error)."""
    pool = load_json(DATA_DIR / "cn_enemy_pool.json")
    live = set(items("live")) | set(augments("live"))
    its, augs = set(items("pbe")), set(augments("pbe"))
    for e in pool["enemies"]:
        missing = [k for k in e["build"]["items"] if k not in its] + [k for k in e["build"]["augments"] if k not in augs]
        assert all(k in live for k in missing), (e["id"], missing)
    assert "" not in augs


def test_best_builds_reference_real_ids():
    """viewer/replay-data/best-builds.json is read by the site (Simulator page, Build Editor, compare, highlights)."""
    best = load_json(VIEWER_DIR / "replay-data/best-builds.json")["champions"]
    champ_by_id = {c["id"]: c for c in champions("live")}
    pools = load_json(DATA_DIR / "augment_pools.json")["pools"]
    its, augs = set(items("live")), set(augments("live"))
    assert {b["champion"] for b in best} == set(champ_by_id)
    # The pools follow the hourly stats, so an augment rarely picked on a champion can drop out of its pool
    # between patches; many best builds using augments outside their pool means a patch took augments out
    # of Mayhem and the best builds need `make replay`.
    outside = {}
    for b in best:
        check_build(b["champion"], b["build"], its, augs, (6, 4))
        pool = set(pools[str(champ_by_id[b["champion"]]["champion_id"])])
        if set(b["build"]["augments"]) - pool:
            outside[b["champion"]] = sorted(set(b["build"]["augments"]) - pool)
    assert len(outside) <= len(best) // 10, f"{len(outside)} best builds use augments outside their pool: {sorted(outside.items())[:5]}"


def test_dummy_dps_covers_every_best_build():
    """viewer/replay-data/dummy-dps.json ranks the home page's "Most simulated damage": every champion
    with a best build, highest first, timed from full Health to zero (tools/build_dummy_dps.py)."""
    dummy = load_json(VIEWER_DIR / "replay-data/dummy-dps.json")
    best = load_json(VIEWER_DIR / "replay-data/best-builds.json")["champions"]
    rows = dummy["champions"]
    assert dummy["dummy"] == "health_curve" and dummy["bands"] >= 5
    assert {r["champion"] for r in rows} == {b["champion"] for b in best}
    assert all(r["dps"] > 0 for r in rows)
    assert [r["dps"] for r in rows] == sorted((r["dps"] for r in rows), reverse=True)


def test_leaderboards_cover_every_champion_with_their_real_build():
    """viewer/replay-data/leaderboards.json (tools/build_sim_leaderboards.py) feeds the home page's "Most simulated
    damage" and the Simulator's Leaderboards: every champion with its most-played build and its peak builds, highest
    damage first, every stat present, and the checks against real games written next to them."""
    lb = load_json(VIEWER_DIR / "replay-data/leaderboards.json")
    champs = load_json(DATA_DIR / "champions.json")["champions"]
    its = load_json(DATA_DIR / "items.json")["items"]
    augs = load_json(DATA_DIR / "augments.json")["augments"]
    rows = lb["champions"]
    assert lb["builds"] == "most_played" and lb["scenario"] == "teamfight"
    assert len(rows) >= len(champs) - 5
    stats = ("dps", "damage_taken", "damage_mitigated", "healing", "shielding", "ally_heal_shield", "cc_seconds", "time_alive")
    for r in rows:
        assert all(isinstance(r[k], (int, float)) and r[k] >= 0 for k in stats), r["champion"]
        assert r["items"] and all(i in its for i in r["items"]) and all(x in augs for x in r["augments"]), r["champion"]
    assert all(r["dps"] > 0 for r in rows)
    assert [r["dps"] for r in rows] == sorted((r["dps"] for r in rows), reverse=True)
    for k in ("dps", "damage_taken", "damage_mitigated"):
        c = lb["checks"][k]
        assert -1 <= c["ci95"][0] <= c["rho"] <= c["ci95"][1] <= 1

    # Peak (Nico 2026-12-06): each searched stat's best build, never below the most common build (builds[0]), which it
    # names by index; heals and shields for allies has no search, so no peak.
    peak_stats = ("dps", "damage_taken", "damage_mitigated", "healing", "shielding", "cc_seconds")
    for r in rows:
        assert r["builds"][0] == {"items": r["items"], "augments": r["augments"]}, r["champion"]
        assert set(r["peak"]) == set(peak_stats), r["champion"]
        for k in peak_stats:
            p = r["peak"][k]
            assert 0 <= p["b"] < len(r["builds"]) and p["v"] >= r[k], (r["champion"], k)
            assert (p["from"] == "popular") == (p["b"] == 0), (r["champion"], k)
        assert all(0 <= i < len(r["builds"]) for i in r["searched"].values()), r["champion"]
        # Best case (Nico 2026-12-10): the same pick over the searched builds' mixes and the research's best-in-slot
        # builds too, so never below the peak.
        assert set(r["best"]) == set(peak_stats), r["champion"]
        for k in peak_stats:
            b = r["best"][k]
            assert 0 <= b["b"] < len(r["builds"]) and b["v"] >= r["peak"][k]["v"], (r["champion"], k)
            assert b["from"] in ("popular", "search", "mix", "bis") or b["from"] in peak_stats, (r["champion"], k)
        for b in r["builds"]:
            assert 1 <= len(b["items"]) <= 6 and all(i in its for i in b["items"]) and len(b["augments"]) <= 4, r["champion"]
    assert sum(r["peak"]["dps"]["v"] > r["dps"] for r in rows) > len(rows) // 2


def test_item_page_simulations_match_the_tuned_patch():
    """The item pages say which patch their simulations ran on (web/src/data/item-sim.json), so they
    must be rebuilt with the simulator data (`make replay` runs web/scripts/build_item_sim.py)."""
    item_sim = load_json(SIM_DIR.parent / "web/src/data/item-sim.json")
    assert item_sim["patch"] == (DATA_DIR / "tuned_patch.txt").read_text().strip()
    assert item_sim["items"]

def test_item_icons_cover_the_live_items():
    """The replay's results build shows item icons (viewer/replay-data/item-icons.json, tools/build_item_icons.py):
    every live item the simulator models has one, and each names a file the site hosts."""
    icons = load_json(VIEWER_DIR / "replay-data/item-icons.json")
    live = {str(v["id"]) for v in load_json(DATA_DIR / "items.json")["items"].values()}
    assert live <= set(icons), sorted(live - set(icons))
    dd = SIM_DIR.parent / "web/public/assets/dd" / load_json(SIM_DIR.parent / "web/src/data/dd-swap.json")["version"] / "img/item"
    public = SIM_DIR.parent / "web/public"
    assert all((public / f.lstrip("/") if f.startswith("/") else dd / f).exists() for f in icons.values())

def test_replay_traces_and_fight_length_name_real_champions():
    ids = {c["id"] for c in champions("live")}
    traces = load_json(VIEWER_DIR / "replay-data/traces.json")
    assert set(traces) == ids
    its, augs = set(items("live")), set(augments("live"))
    for champ, tr in traces.items():
        check_build(champ, {"items": [i["key"] for i in tr["build"]["items"]],
                            "augments": [a["key"] for a in tr["build"]["augments"]]}, its, augs)
    fl = load_json(VIEWER_DIR / "replay-data/fight-length.json")["champions"]
    assert {f["champion"] for f in fl} <= ids


def test_tuned_patch_is_a_version():
    assert re.fullmatch(r"\d+\.\d+", (DATA_DIR / "tuned_patch.txt").read_text().strip())


def test_mayhem_rules_probabilities_in_range():
    model = load_json(DATA_DIR / "mayhem_rules.json")["model"]
    for k in ("dodge_chance", "enemy_hit_chance", "aim_lead", "enemy_ability_share", "enemy_ability_share_marksman"):
        assert 0 <= model[k] <= 1, (k, model[k])


def _build_items():
    import importlib.util
    spec = importlib.util.spec_from_file_location("build_items", SIM_DIR / "tools" / "build_items.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.mark.parametrize("patch", sorted(PATCHES))
def test_item_effects_come_from_the_generator_source(patch):
    """items.json is generated by tools/build_items.py from data/item_effects.json plus the item bin, so an effect key
    written into items.json by hand (Awe on Manamune was, in #815) is silently dropped by the next rebuild. Every
    effect key must come from item_effects.json, BIN_EFFECTS or BIN_STAT_EFFECTS."""
    bi = _build_items()
    hand = load_json(DATA_DIR / "item_effects.json")
    src = {h["key"]: h for group in bi.GROUPS for h in (hand.get(group) or {}).values() if isinstance(h, dict) and "key" in h}
    items = load_json(PATCHES[patch] / "items.json")["items"]
    drift = {}
    for key, it in items.items():
        extra = set(it.get("effects") or {}) - set((src.get(key) or {}).get("effects") or {}) \
            - set(bi.BIN_EFFECTS.get(key, {})) - set(bi.BIN_STAT_EFFECTS)
        if extra:
            drift[key] = sorted(extra)
    assert drift == {}


def test_awe_items_keep_their_mana_conversion_in_the_source():
    hand = load_json(DATA_DIR / "item_effects.json")["items"]
    assert hand["3004"]["effects"]["awe_ad_max_mana"] == 0.02   # Manamune: 2% max mana as bonus AD (wiki)
    assert hand["3003"]["effects"]["awe_ap_bonus_mana"] == 0.01  # Archangel's: 1% bonus mana as AP
    assert hand["3119"]["effects"]["awe_hp_bonus_mana"] == 0.15  # Winter's Approach: 15% bonus mana as health


def _embed_data():
    """The data files the WASM build embeds (EMBED_DATA in simulator/Makefile)."""
    m = re.search(r"^EMBED_DATA\s*=\s*(.+)$", (SIM_DIR / "Makefile").read_text(), re.M)
    assert m, "EMBED_DATA not found in simulator/Makefile"
    return m.group(1).split()


@pytest.mark.parametrize("name", _embed_data())
def test_published_live_data_matches_the_data(name):
    """replay-data/live/ is what the native apps load from the site: it must be the note-stripped copy of
    the current data file (the same bytes the WASM embeds). Rebuild with `make wasm-mayhem` (or the
    Simulator WASM workflow) after changing simulator/data."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("strip_notes", SIM_DIR / "tools" / "strip_notes.py")
    strip_notes = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(strip_notes)
    published = VIEWER_DIR / "replay-data" / "live" / f"{name}.json"
    assert published.exists(), f"{rel(published)} is missing: run `make wasm-mayhem`"
    want = strip_notes.strip(load_json(DATA_DIR / f"{name}.json"))
    assert load_json(published) == want, f"{rel(published)} is stale: run `make wasm-mayhem`"


def test_published_live_data_lists_every_file():
    """live/files.json tells the apps which files to fetch; it must list exactly the embedded files."""
    listed = load_json(VIEWER_DIR / "replay-data" / "live" / "files.json")["files"]
    assert listed == [f"{n}.json" for n in _embed_data()]
    on_disk = sorted(p.name for p in (VIEWER_DIR / "replay-data" / "live").glob("*.json") if p.name != "files.json")
    assert on_disk == sorted(listed), "replay-data/live/ has files the WASM doesn't embed (or misses some)"


def test_cmake_and_make_embed_the_same_data():
    """The CMake WebAssembly build (MAYHEM_EMBED) and `make wasm-mayhem` (EMBED_DATA) must embed the same
    files, or the site, the apps and replay-data/live/ would run different data."""
    m = re.search(r"set\(MAYHEM_EMBED\s+([^)]*)\)", (SIM_DIR / "CMakeLists.txt").read_text())
    assert m, "MAYHEM_EMBED not found in simulator/CMakeLists.txt"
    assert m.group(1).split() == _embed_data()
