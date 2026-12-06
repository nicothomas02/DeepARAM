"""simulator/tools/pbe_preview.py: the PBE build preview (PBE numbers through the simulator before patch day)."""
from __future__ import annotations

import importlib.util
import re

from sim_paths import REPO, SIM_DIR


def _preview():
    spec = importlib.util.spec_from_file_location("pbe_preview", SIM_DIR / "tools" / "pbe_preview.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_diff_ignores_notes_and_build_stamps():
    p = _preview()
    a = {"meta": {"built_at": "x"}, "q": {"scaling": {"bonus_ad": 1.4}, "note": "old"}, "cost": 3000}
    b = {"meta": {"built_at": "y"}, "q": {"scaling": {"bonus_ad": 1.6}, "note": "new"}, "cost": 3000}
    assert p.deep_diff(a, b) == [("q.scaling.bonus_ad", 1.4, 1.6)]
    assert p.deep_diff(a, a) == []
    # a key on one side only is a change, with the missing side as None
    assert p.deep_diff({"x": 1}, {"x": 1, "y": 2}) == [("y", None, 2)]


def test_clear_slots_follow_make_pen_data():
    """Same rule as research/item-timing/make_pen_data.py: a slot counts only against a planned item of the same
    damage type and only above that slot's typical resist."""
    p = _preview()
    typical = {"mr": [36.4, 44, 54, 64, 73.4, 81.8], "armor": [29.6, 53, 75.8, 98.4, 118.4, 132.6]}
    role = {1: {"ap"}, 2: {"ap"}, 3: {"tank"}}
    row = {"pen": 3135, "core": [1, 2, 3], "wins_from": {"1": 30, "2": 90, "3": 200}}
    # slot 1: below typical; slot 2: clear; slot 3: planned item is another type
    assert p.clear_slots(row, typical, role) == {2: 90}


def test_no_live_code_reads_the_preview():
    """PBE content stays on the PBE tab: nothing outside the PBE page and the PBE tooling reads build-preview.json."""
    hits = []
    for base in ("web/src", "apps", "guide", "champions"):
        for path in (REPO / base).rglob("*"):
            if path.suffix not in {".ts", ".tsx", ".js", ".mjs", ".py", ".rs", ".swift"} or "node_modules" in path.parts:
                continue
            if "build-preview" in path.read_text(encoding="utf-8", errors="ignore"):
                rel = path.relative_to(REPO).as_posix()
                if not re.match(r"web/src/app/pbe/", rel):
                    hits.append(rel)
    assert not hits, f"live code reads the PBE build preview: {hits}"


def test_site_case_counts_only_real_moves():
    """The PBE tab's site builds step: a build the change doesn't reach scores 0 and nothing counts; a clear gain of
    another tab on the default counts as a shift (and as beating it once its lead clears the noise)."""
    p = _preview()
    score = lambda a, b, role: 100 * (b["damage_per_fight"] / a["damage_per_fight"] - 1)  # noqa: E731
    need = lambda se: max(1.0, 2 * (se or 0))  # noqa: E731
    builds = [{"i": 0, "role": "", "own_role": "", "out": {"style": "crit", "default": True}},
              {"i": 1, "role": "", "own_role": "", "out": {"style": "ap", "default": False}}]
    s = lambda v: {"damage_per_fight": v}  # noqa: E731
    same = {}
    for seed, j in zip(p.SITE_SEEDS, range(4)):
        same[(0, None, "live", seed)] = same[(0, None, "pbe", seed)] = s(1000 + j)
        same[(1, None, "live", seed)] = same[(1, None, "pbe", seed)] = s(980 + j)
    rows = p.site_case("X", builds, None, same, score, need)
    assert rows[0]["change_pct"] == 0 and not rows[0]["change_counts"]
    assert not rows[1]["vs_default"]["shift_counts"]
    moved = dict(same)
    for seed, j in zip(p.SITE_SEEDS, range(4)):
        moved[(1, None, "pbe", seed)] = s(1080 + j)
    rows = p.site_case("X", builds, None, moved, score, need)
    v = rows[1]["vs_default"]
    assert v["shift_counts"] and v["shift"] > 8 and v["live_winner"] == "default" and v["pbe_winner"] == "this"
    assert not rows[0]["change_counts"]


def test_damage_tabs_on_support_and_tank_champions_score_as_damage():
    # Senna's crit tab with the Big Shot nerf lost damage but read +4.6% under the support weights (2026-12-06).
    pp = _preview()
    assert pp.own_role("crit", "support") == "marksman"
    assert pp.own_role("ap", "tank") == "mage"
    assert pp.own_role("enchanter", "support") == "support"
    assert pp.own_role("", "support") == "support"
    assert pp.own_role("crit", "marksman") == "marksman"


def test_no_shift_line_when_the_tab_and_default_score_differently():
    pp = _preview()
    runs = {}
    for side, dmg in (("live", (1000, 1000)), ("pbe", (1000, 800))):
        for s in pp.SITE_SEEDS:
            runs[(0, None, side, s)] = {"damage_per_fight": dmg[0] + s}
            runs[(1, None, side, s)] = {"damage_per_fight": dmg[1] + s}
    score = lambda a, b, role: 100 * (b["damage_per_fight"] / a["damage_per_fight"] - 1)  # noqa: E731
    builds = [{"i": 0, "role": "support", "own_role": "support", "out": {"style": "enchanter", "default": True}},
              {"i": 1, "role": "support", "own_role": "marksman", "out": {"style": "crit", "default": False}}]
    rows = pp.site_case("Senna", builds, None, runs, score, lambda se: max(1.0, 2 * se))
    assert rows[1]["change_counts"] and rows[1]["change_pct"] < 0
    assert not rows[1]["vs_default"]["shift_counts"]
