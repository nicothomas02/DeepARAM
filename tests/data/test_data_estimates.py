"""Estimated stats: data/estimates/ (common.py, build.py, fitted.json, estimates.json)."""
import pytest

from deeparam_data_helpers import load_json, load_module

cm = load_module("data/estimates/common.py", "estimates_common", extra_path=["data/estimates"])


@pytest.fixture(scope="module")
def est():
    return load_json("data/estimates/estimates.json")


def test_augment_win_rate_follows_grade_and_lift():
    model = load_json("data/estimates/fitted.json")["augment_model"]
    g = model["grade"]
    assert g["S"] > g["A"] > g["B"] > g["C"]
    base = cm.augment_win_rate(0.5, 0.0, "A", model)
    assert cm.augment_win_rate(0.5, 0.02, "A", model) > base
    assert cm.augment_win_rate(0.5, 0.0, "S", model) > base


def test_sections_present(est):
    for key in ("vs_average", "profiles", "augments", "augment_pairs", "augment_stages", "augment_items",
                "rarity_odds", "items", "duos", "game_length", "side", "fun"):
        assert est[key], key
    assert est["estimated"] is True


def test_rarity_odds_sum_to_one(est):
    odds = est["rarity_odds"]
    assert sum(odds["overall"].values()) == pytest.approx(1, abs=1e-3)
    for stage in odds["by_stage"]:
        assert sum(stage.values()) == pytest.approx(1, abs=1e-3)


def test_profiles_and_damage_split(est):
    for c, p in est["profiles"].items():
        assert sum(p["damage_split"].values()) == pytest.approx(1, abs=2e-3)
        assert p["deaths"]["band"] in ("high", "average", "low")
        assert p["kills"]["value"] > 0


def test_augment_rows_consistent(est):
    for c, rows in est["augments"].items():
        for r in rows:
            assert 0.2 < r["win_rate"] < 0.8
        for r in est["augment_pairs"][c]:
            assert 0 < r["pick_rate"] <= 1


def test_duo_lift(est):
    for d in est["duos"][:50]:
        assert d["lift"] == pytest.approx(d["win_rate"] - d["expected"], abs=1e-3)


def test_power_curve():
    d = load_json("data/estimates/power_curve.json")
    assert d["simulated"] is True and len(d["champions"]) > 150
    for c in d["champions"].values():
        for s in ("early", "mid", "late"):
            assert 0 < c[s] <= 1
    late, early = d["late_game"][0], d["early_game"][0]
    assert d["champions"][str(late)]["scaling"] > 0 > d["champions"][str(early)]["scaling"]


def test_champion_upgrades():
    d = load_json("data/estimates/champion_upgrades.json")
    assert d["simulated"] is True and d["method"]["beta"] > 0
    pools = load_json("simulator/data/augment_pools.json")["pools"]
    items = {v["id"]: v for v in load_json("simulator/data/items.json")["items"].values()}
    assert len(d["champions"]) > 150
    for cid, c in d["champions"].items():
        pk = c["pentakill"]
        # Pentakill: a basic ability at the start, a different one (the ultimate allowed) at level 18.
        assert pk["start"] in "QWE" and pk["level18"] in "QWER" and pk["level18"] != pk["start"]
        wod = c["weapon_of_destiny"]
        if wod["best"]:
            assert items[wod["best"]]["slot"] == "legendary"
            assert wod["options"][0]["item"] == wod["best"]
        best = c["augments"]["best"]
        assert len(set(best["keys"])) == 4
        assert set(best["keys"]) <= set(pools[cid])
        assert best["score"] == pytest.approx(best["real"] + best["synergy"], abs=0.02)
        assert isinstance(best["simulated"], bool)


def test_boots_timing():
    """Simulated boots step per core build: 0-3 core items bought before the boots, keyed by real core builds."""
    d = load_json("data/estimates/boots_timing.json")
    assert d["simulated"] is True
    boots = {v["id"] for v in load_json("simulator/data/items.json")["items"].values() if v.get("slot") == "boots"}
    assert len(d["champions"]) > 150
    steps = []
    for cid, cores in d["champions"].items():
        real = {",".join(map(str, r["items"])) for r in load_json(f"data/cn/builds/{cid}.json")["items"]["core"]}
        for core, by_boots in cores.items():
            assert core in real, (cid, core)
            for b, step in by_boots.items():
                assert int(b) in boots and 0 <= step <= 3
                steps.append(step)
    # Most boots come after the 1st item; some later, so the page doesn't just put them first.
    assert steps.count(1) > len(steps) / 3 and sum(s >= 2 for s in steps) > len(steps) / 10


def test_pentakill_picks_by_role():
    """Pentakill picks are judged for a team fight: an enchanter Empowers its ally heal or shield, not its damage."""
    d = load_json("data/estimates/champion_upgrades.json")["champions"]
    by_name = {c["key"]: c["pentakill"] for c in d.values()}
    assert by_name["Soraka"]["start"] == "W"
    assert by_name["Sona"]["start"] == "W"
    # Supports are scored on the shared calibration (champion_upgrades.CALIBRATED_ROLES), which picks the real games'
    # best start for 13 of 18 supports: Lulu, Milio and Yuumi Empower E (real 16.22-16.24: Lulu E 51.5% vs Q 41.8%;
    # Nico 2026-12-17 "E is better for enchanter due to its shielding and haste").
    for name in ("Lulu", "Milio", "Yuumi", "Janna"):
        assert by_name[name]["start"] == "E", name
    # Every ally effect in the team table names a real ability of a champion the simulator knows.
    kits = {c["id"].lower() for c in load_json("simulator/data/champions.json")["champions"]}
    team = {k: v for k, v in load_json("data/estimates/pentakill_team.json").items() if not k.startswith("_")}
    for champ, slots in team.items():
        assert champ.lower() in kits, champ
        for slot, fx in slots.items():
            assert slot in "QWER" and fx.get("why"), (champ, slot)
            assert fx.get("allies", 0) > 0 or fx.get("util", 0) > 0, (champ, slot)


# Synergies: data/estimates/synergies.py and synergies.json.
syn = load_module("data/estimates/synergies.py", "estimates_synergies", extra_path=["data/estimates"])


def test_wilson_interval():
    lo, hi = syn.wilson(0.5, 100)
    assert lo == pytest.approx(0.4038, abs=1e-3) and hi == pytest.approx(0.5962, abs=1e-3)
    assert syn.wilson(0.6, 10_000)[0] < 0.6 < syn.wilson(0.6, 10_000)[1]


def _opt(champion, items, lift, var=1e-5, pick=0.01):
    return {"champion": champion, "items": items, "pick_rate": pick, "lift": lift, "var": var,
            "lift_lo": lift - 0.01, "lift_hi": lift + 0.01, "win_rate": 0.5 + lift, "games": 1000}


def test_calibration_recovers_carry_over():
    # Next lift = 0.5 x this lift exactly: beta 0.5, alpha 0, no drift.
    before = [_opt(c, [1], (c - 50) / 1000) for c in range(100)]
    after = [_opt(c, [1], 0.5 * (c - 50) / 1000) for c in range(100)]
    cal = syn.calibrate(before, after)
    assert cal["beta"] == pytest.approx(0.5, abs=1e-6) and cal["alpha"] == pytest.approx(0, abs=1e-6)
    assert cal["pairs"] == 100 and cal["drift_sd"] < 0.002


def test_expected_leans_on_the_estimate_with_few_games():
    cal = {"alpha": 0.0, "beta": 0.5, "drift_sd": 0.01, "pairs": 100}
    opts = [_opt(c, [c], 0.02) for c in range(9)]  # median rare option: 1000 games
    k = syn.prior_games(opts, cal)
    assert k == pytest.approx(1000)  # w = beta at the median rare option's games
    few, w_few = syn.expect(dict(_opt(1, [1], 0.04), games=200), cal, k)
    many, w_many = syn.expect(dict(_opt(1, [1], 0.04), games=200_000), cal, k)
    assert w_few < 0.2 < 0.99 < w_many
    assert few < 0.01 and many == pytest.approx(0.04, abs=1e-3)


def test_augment_shrinkage_weights():
    # Lifts spread +-0.03 with 10,000 games each: sample noise (0.25 / n) is small next to the spread.
    rows = [{"lift": v, "games": 10_000} for v in (-0.03, 0.03) * 10]
    tau2 = syn.shrink_weights(rows)
    assert tau2 == pytest.approx(0.0009 - 0.25 / 10_000, rel=1e-6)


def test_frozen_block():
    old = {str(c): {"items": {"other": [c]}, "skills": [c]} for c in range(20)}
    new = {str(c): {"items": {"other": [c]}, "skills": [c + 1]} for c in range(20)}
    assert syn.frozen(old, new, "other") and not syn.frozen(old, new, "skills")


def test_synergies_output():
    d = load_json("data/estimates/synergies.json")
    assert d["estimated"] is True and d["max_pick"] == 0.02 and d["few_games"] > 0
    assert d["champions"], "every champion with feed data gets synergies"
    for cid, fams in d["champions"].items():
        for fam, rows in fams.items():
            assert fam in ("starting", "boots", "full_builds", "augments", "combos") and fam not in d["stale"]
            for r in rows:
                assert r["games"] >= 0 and 0 < r["pick_rate"] <= 1
                assert r.get("kind", "real") in ("real", "expected")
                if fam in ("starting", "boots", "full_builds"):
                    # The expected lift sits between the real lift and the patch-to-patch prior (alpha).
                    alpha = d["calibration"].get(fam, {}).get("alpha", 0)
                    assert min(r["lift"], alpha) - 1e-3 <= r["expected"] <= max(r["lift"], alpha) + 1e-3
                    assert r.get("sim", "not simulated") in ("agrees", "disagrees", "not simulated")
                else:
                    # No augment win rates anywhere: scores (points) and pick rates only.
                    assert "win_rate" not in r and "lift" not in r and "score" in r
                if fam == "starting":
                    assert r.get("sim", "not simulated") == "not simulated"
    assert "dropped" in d["checks"]
    for fam, b in (d.get("backtest") or {}).items():
        assert 0 <= b["forecast_90_coverage"] <= 1 and 0 <= b["sample_only_95_coverage"] <= 1
        # The expected value predicts next patch better than the raw lift.
        if "expected_rmse_pts" in b:
            assert b["expected_rmse_pts"] <= b["raw_rmse_pts"]


def test_viability_checks_drop_unbuyable_items():
    import synergy_checks as sc
    c = sc.Checker({})
    granted = next(iter(c.granted))
    gems = [{"champion": 1, "items": [granted]}, {"champion": 1, "items": [999999999]}, {"champion": 1, "items": [3006]}]
    kept = c.items("starting", gems)
    assert [g["items"] for g in kept] == [[3006]] and kept[0]["sim"] == "not simulated"
    assert sum(c.dropped["starting"].values()) == 2


def test_viability_checks_use_the_bug_finder():
    import synergy_checks as sc
    c = sc.Checker({})
    assert c.bugs, "data/checks/check_build.py should load"
    check, d, f, alias, augs = c.bugs
    jhin = next(x["champion_id"] for x in d["champions"] if x["id"] == "Jhin")
    tickle = next(a["id"] for a in d["augments"].values() if a["name"] == "Tickle Monster")
    # Tickle Monster on Jhin is on the Traps list, so it never shows up in Synergies.
    assert not c.bug_check("augments", {"champion": jhin}, augments=[tickle])
    assert c.dropped["augments"]["flagged by the bug finder"] == 1
    gem = {"champion": jhin}
    real = c.bugs
    c.bugs = (lambda *a: [{"level": "warn", "message": "untested loop"}],) + real[1:]
    assert c.bug_check("boots", gem, items=[3006]) and gem["caution"] == ["untested loop"]


# ---------- early-window builds (early_builds.py) ----------

eb = load_module("data/estimates/early_builds.py", "estimates_early_builds", extra_path=["data/cn"])


def _champ(full, boots_wr=0.5):
    return {"items": {"full_builds": [{"items": i, "pick_rate": p, "win_rate": w} for i, p, w in full],
                      "boots": [{"items": [3020], "pick_rate": 1.0, "win_rate": boots_wr}]}}


def test_early_blend_leans_on_the_prior_with_few_games():
    prior = _champ([([3020, 1, 2, 3, 4, 5], 0.5, 0.56)])
    cur = _champ([([3020, 1, 2, 3, 4, 5], 0.5, 0.40)])
    few = eb.blend(cur, prior, 200, 100000, prior_weight=800)[0]
    many = eb.blend(cur, prior, 200000, 100000, prior_weight=800)[0]
    assert few["estimated"] and not many["estimated"]
    assert few["games"] == 100
    # 100 games at 40% against 800 prior games at 56%
    assert few["win_rate"] == pytest.approx((100 * 0.40 + 800 * 0.56) / 900, abs=1e-4)
    assert many["win_rate"] == pytest.approx(0.40, abs=0.005)


def test_early_blend_moves_the_prior_for_patch_changes_and_drops_removed_items():
    prior = _champ([([3020, 1, 2, 3, 4, 5], 0.5, 0.50), ([3020, 9, 2, 3, 4, 5], 0.5, 0.50)])
    cur = _champ([])
    rows = eb.blend(cur, prior, 0, 100000, shift=0.02, items={1: 0.01}, removed={9}, prior_weight=800)
    assert [r["items"] for r in rows] == [[3020, 1, 2, 3, 4, 5]]
    assert rows[0]["win_rate"] == pytest.approx(0.53, abs=1e-4)
    assert rows[0]["estimated"] and rows[0]["games"] == 0


def test_early_window_starts_at_a_pick_rate_jump():
    def snap(p):
        return {"1": _champ([([3020, 1, 2, 3, 4, 5], p, 0.5)])}
    picks = [0.30, 0.301, 0.302, 0.303, 0.40, 0.42, 0.421, 0.422]
    snaps = [(f"2026-10-{10 + i:02d}", snap(p)) for i, p in enumerate(picks)]
    # The restart takes two days (0.303 -> 0.40 -> 0.42); the window starts on the first of them.
    assert eb.window_starts(snaps) == [4]


def test_early_builds_output():
    d = load_json("data/estimates/early_builds.json")
    assert "champions" in d
    for cid, c in d["champions"].items():
        assert cid.isdigit() and isinstance(c["estimated"], bool)
        assert c["full_builds"] and any(r["estimated"] for r in c["full_builds"])
        for r in c["full_builds"]:
            assert 0 <= r["pick_rate"] <= 1 and 0 <= r["win_rate"] <= 1 and r["games"] >= 0
        assert all(len(r["items"]) == 3 for r in c["core"])


def test_build_archetypes_split_ashe_into_ap_and_crit():
    ba = load_module("data/estimates/build_archetypes.py", "build_archetypes", extra_path=["data/estimates"])
    styles = ba.item_styles()
    assert ba.style_of([3118, 4005, 4628], styles) == "ap"  # Malignance, Imperial Mandate, Horizon Focus
    assert ba.style_of([3031, 3032, 3036], styles) == "crit"  # Infinity Edge, Yun Tal, Lord Dominik's
    assert ba.fits([3006], "crit", styles, kin=True) and not ba.fits([3006], "crit", styles)
    data = load_json("data/estimates/build_archetypes.json")
    ashe = {a["style"]: a for a in data["champions"]["22"]}
    assert {"ap", "crit"} <= set(ashe)
    for rows in data["champions"].values():
        assert rows == sorted(rows, key=lambda a: -a["share"])
        for a in rows:
            assert a["style"] in data["styles"] and a["core"] and a["augments_estimated"]


def test_tier_splits_leads_and_file():
    """Tier List build rows (Nico 2026-11-28, "own row per build"): a style that isn't one of the champion's builds
    counts toward its build of the same kind, and a build's lead is its items' win rate against all its items'."""
    ts = load_module("data/estimates/tier_splits.py", "tier_splits", extra_path=["data/estimates"])
    l = ts.leads({"enchanter": [600, 330], "ap": [300, 135], "lethality": [100, 50]}, ["enchanter", "ap"])
    assert set(l) == {"enchanter", "ap"}  # lethality has no build of its kind here
    assert abs(l["enchanter"][0] - 600 / 900) < 1e-9 and abs(l["enchanter"][1] - (0.55 - 465 / 900)) < 1e-9
    l = ts.leads({"crit": [400, 200], "onhit": [100, 60], "ap": [500, 240]}, ["crit", "ap"])
    assert abs(l["crit"][0] - 0.5) < 1e-9  # on-hit counts toward the AD build
    data = load_json("data/estimates/tier_splits.json")
    assert data["method"]["min_share"] == ts.MIN_SHARE
    for rows in data["champions"].values():
        assert len(rows) >= 2 and all(r["share"] >= ts.MIN_SHARE for r in rows)
        assert rows == sorted(rows, key=lambda r: -r["lead"])


def test_build_archetype_games_are_the_cores_own_games():
    """An archetype's games are its cores' share of all the champion's games, not its share among the few listed cores
    (crit Sylas read 595,374 games for cores played in about 44,000; champion review 2026-11-28)."""
    ba = load_module("data/estimates/build_archetypes.py", "build_archetypes", extra_path=["data/estimates"])
    styles = ba.item_styles()
    b = {"items": {"core": [{"items": [3089, 3100, 4645], "pick_rate": 0.06, "win_rate": 0.50},
                            {"items": [3031, 3032, 3036], "pick_rate": 0.015, "win_rate": 0.53}]}, "augments": {}}
    rows = {a["style"]: a for a in ba.champion(b, {"win_rate": 0.5, "pick_rate": 0.1}, 30_000_000, styles, {})}
    games = 0.1 * 30_000_000
    assert rows["crit"]["games"] == round(0.015 * games) and rows["ap"]["games"] == round(0.06 * games)
    assert rows["crit"]["share"] == 0.2  # the share among the listed cores stays as it was


def test_teams():
    """Projected best full teams: five different champions each, labelled projected, carry-over measured in [0, 1]."""
    d = load_json("data/estimates/teams.json")
    assert d["projected"] is True
    assert 0 <= d["carry_over"] <= 1 and d["carry_over_pairs"] > 1000
    assert len(d["teams"]) >= 10
    for t in d["teams"]:
        assert len(set(t["champions"])) == 5
        assert 0.5 < t["projected_win_rate"] < 1


def test_damage_types():
    """Damage type split per champion: estimated, shares sum to 1, enough games, a minority marked build-dependent."""
    d = load_json("data/estimates/damage_types.json")
    assert d["estimated"] is True
    assert len(d["champions"]) > 150
    for c in d["champions"].values():
        assert abs(c["physical"] + c["magic"] + c["true"] - 1) < 0.01
        assert c["games"] >= 20
    assert 0 < sum(c["depends_on_build"] for c in d["champions"].values()) < len(d["champions"]) / 4


def test_damage_types_by_build():
    """Build-dependent champions get a split per build style, each summing to 1."""
    d = load_json("data/estimates/damage_types.json")["champions"]
    assert sum(len(c.get("by_build", {})) >= 2 for c in d.values() if c["depends_on_build"]) >= 10
    for c in d.values():
        for b in (c.get("by_build") or {}).values():
            assert abs(b["physical"] + b["magic"] + b["true"] - 1) < 0.01 and b["games"] >= 10


def test_build_routes():
    """Purchase order and starters per build: estimated, three items per order, counts within the build's games."""
    d = load_json("data/estimates/build_routes.json")
    assert d["estimated"] is True and len(d["champions"]) > 150
    for builds in d["champions"].values():
        for b in builds.values():
            assert b["games"] >= 10
            for items, n in b["orders"]:
                assert len(items) == 3 and 0 < n <= b["games"]
            for items, n in b["starters"]:
                assert items and 0 < n <= b["games"]


def test_start_leads_names_an_item_only_when_nearly_all_buyers_agree(monkeypatch):
    """data/estimates/start_leads.py: 10+ buyers and 90%+ on one first Legendary; a bigger start counts for its parts."""
    import importlib
    import sys
    from pathlib import Path

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "data" / "estimates"))
    for m in ("start_leads", "first_item_starts", "augment_starts"):
        monkeypatch.delitem(sys.modules, m, raising=False)
    sl = importlib.import_module("start_leads")
    rows = [([1042, 1053], 3153)] * 9 + [([1042, 1053, 1036], 3153)] + [([1036, 1037], 6676)] * 8 + [([1036, 1037], 3031)] * 4
    assert sl.leads(rows) == [[[1042, 1053], 3153, 10, 10]]
