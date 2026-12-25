"""Pooling earlier AramHex patches (data/aramhex/common.py pool, Nico 2026-11-23): a row keeps its earlier patches while
its lead holds, drops them once it changes, and the champion's builds carry the pooled numbers."""
import json
import os
import sys

from deeparam_data_helpers import load_module

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ah = load_module("data/aramhex/common.py", "aramhex_common")


def test_pool_keeps_steady_rows_and_drops_changed_ones():
    base = {"x": [100000, 50000]}
    now = {"a": [200, 120], "b": [200, 120], **base}  # both lead by ~10 pts on 200 games
    before = {"a": [20000, 12000], "b": [20000, 8000], **base}  # a still leads; b trailed (changed)
    p = ah.pool([now, before])
    assert p["a"][2] == 2 and p["a"][1] > 10000  # pooled: worth thousands of games
    assert p["b"][2] == 1 and p["b"][1] == 200  # dropped: this patch alone
    assert abs(p["a"][0] - 0.6) < 0.02


def test_pool_needs_an_unbroken_chain():
    now = {"a": [500, 260], "z": [50000, 25000]}
    gap = {"z": [50000, 25000]}
    old = {"a": [50000, 26000], "z": [50000, 25000]}
    assert ah.pool([now, gap, old])["a"][2] == 1


def test_builds_carry_pooled_augments():
    with open(os.path.join(ROOT, "data", "cn", "builds", "202.json")) as f:
        b = json.load(f)
    rows = b["augments"]["all"]
    live = ah.live_patch()
    if not ah.has(live, "augments"):
        # A new patch's first days (patch-day rehearsal 2026-11-28): 101 has opened the patch, AramHex hasn't published
        # it yet (it updates every 2-4 days). Since 2026-12-10 (Nico: "Last patch's AramHex lists") merge.py carries
        # AramHex's latest patch over, marked by aramhex_patch, pooled with the patches before that one.
        carry = max((p for p in ah.patches() if ah.has(p, "heroes") and p != live), key=lambda p: [int(x) for x in p.split(".")])
        assert b.get("aramhex_patch") == carry
    pooled = [r for r in rows if "pooled" in r]
    assert pooled, "no pooled augment rows on Jhin"
    for r in pooled:
        assert 2 <= r["pooled"]["patches"] <= ah.POOL_DEPTH + 1
        assert r["pooled"]["games"] >= r["games"]
        assert 0 < r["pooled"]["win_rate"] < 1


def test_augment_list_carries_pooled_win_rates():
    """The Augments list's win rates pool earlier patches like the champion pages' augments (Nico 2026-12-11: "Want
    most things to use patch+ system"), so a new patch's first days don't stand alone."""
    with open(os.path.join(ROOT, "data", "cn", "augments.json")) as f:
        rows = json.load(f)["augments"]
    pooled = [r for r in rows if "pooled" in r]
    assert len(pooled) > len(rows) / 2
    for r in pooled:
        assert 2 <= r["pooled"]["patches"] <= ah.POOL_DEPTH + 1
        assert r["pooled"]["games"] >= r["games"]
        assert 0 < r["pooled"]["win_rate"] < 1


def test_builds_carry_pooled_items_and_cores():
    """Single items and cores pool earlier patches with drift weights (2026-12-11), so the live patch leads as its
    games grow; a core row pools only with the same items in the same order."""
    with open(os.path.join(ROOT, "data", "cn", "builds", "157.json")) as f:
        it = json.load(f)["items"]
    for name in ("other", "core"):
        pooled = [r for r in it[name] if "pooled" in r]
        assert pooled, name
        for r in pooled:
            assert 2 <= r["pooled"]["patches"] <= ah.POOL_DEPTH + 1
            assert r["pooled"]["games"] >= r["games"]
            assert 0 < r["pooled"]["win_rate"] < 1


def test_partner_history_saves_pair_games():
    """Each saved patch of teammate pairs carries the pairs' games, so the Duos list can pool earlier patches weighted
    by their samples (web/src/lib/duos.ts poolSynergy)."""
    folder = os.path.join(ROOT, "data", "cn", "history", "partners")
    for name in sorted(os.listdir(folder)):
        with open(os.path.join(folder, name)) as f:
            d = json.load(f)
        assert set(d["games"]) == set(d["pairs"]), name
        assert all(g > 0 for g in d["games"].values()), name


def test_drift_weights_keep_the_live_patch_in_charge():
    """Drift weights (Nico 2026-11-27): a huge earlier sample counts as a bounded prior, and an augment the Mayhem notes
    changed fades faster than one they didn't."""
    now = {"a": [2000, 1100], "z": [100000, 50000]}  # +5 pts on 2,000 live games
    before = {"a": [200000, 104000], "z": [100000, 50000]}  # +2 pts on 200,000 earlier games
    fixed = ah.pool([now, before])["a"][0]
    drift = ah.pool([now, before], drift=ah.POOL_DRIFT)["a"][0]
    changed = ah.pool([now, before], drift=ah.POOL_DRIFT, changed=[set(), {"a"}])["a"][0]
    assert fixed < drift < changed < 0.55  # the live +5 counts for more with drift, more again when changed
    assert ah.pool([now, before], drift=ah.POOL_DRIFT)["a"][2] == 2


def test_notes_name_changed_augments():
    names = json.load(open(os.path.join(ROOT, "web", "src", "data", "augment-names.json")))
    got = {names[i] for i in ah.notes_changed_augments("16.23")}
    assert {"Bouncing Bees", "Salvation", "The Boom and the Bass"} <= got
    by_age = ah.changed_by_age("16.23")
    assert by_age[0] == set() and by_age[1] == ah.notes_changed_augments("16.23")


def test_patch_notes_reader_parses_the_mayhem_section():
    pn = load_module("data/official/patch_notes.py", "patch_notes_reader")
    page = ('<h2 id="patch-champions">Champions</h2><h3>Annie</h3>'
            '<h2 id="patch-aram:-mayhem">ARAM: Mayhem</h2><blockquote class="blockquote context"><p>Hi.</p></blockquote>'
            '<h4 class="change-detail-title">Champions</h4><p><strong>Ziggs</strong></p>'
            '<ul><li><strong>Damage Taken</strong>: 120% &rArr; <strong>110%</strong></li></ul>'
            '<h4>Augments</h4><p><span><strong>&nbsp; NEW &nbsp;</strong></span><strong>&nbsp;Fortified</strong></p>'
            '<blockquote class="blockquote context"><p>Gain 20 Armor.</p></blockquote>'
            '<p><strong>Bouncing Bees</strong></p><ul><li>Damage: 50 - 100% &rArr; 60%</li></ul>'
            '<h2 id="patch-arena">Arena</h2>')
    e = pn.parse(page, "16.23.1", "https://www.leagueoflegends.com/x", "2026-11-18")
    assert e["patch"] == "26.23" and e["gameVersion"] == "16.23" and e["date"] == "2026-11-18" and e["intro"] == "Hi."
    assert e["champions"] == [{"name": "Ziggs", "changes": ["Damage Taken: 120% ⇒ 110%"]}]
    assert e["augments"][0] == {"name": "Fortified", "changes": ["NEW Effect: Gain 20 Armor."]}
    assert e["augments"][1]["name"] == "Bouncing Bees"
    assert pn.schedule_date("16.23") == "2026-11-18"


def test_touched_rows_fade_faster_with_decay_weights():
    """A row the patch touched (changed=...) pools its earlier patch at a lower weight, but still pools (2026-12-11)."""
    now = {"a": [400, 240], "x": [100000, 50000]}
    before = {"a": [20000, 12000], "x": [100000, 50000]}
    plain = ah.pool([now, before])
    faded = ah.pool([now, before], changed=[set(), {"a"}])
    assert faded["a"][2] == 2  # still pooled
    assert faded["a"][1] < plain["a"][1]  # worth fewer games


def test_patch_touches_name_interaction_pairs():
    """data/official/touches.py: 16.24's touches carry the Mayhem bug fix naming Yuumi and Fey Magic, the augments its
    notes changed as system lines (One Hit Wonder), and Akshan's on-hit kit change paired with on-hit items."""
    t = ah.touches("16.24")
    assert ["350", "1194"] in t["pairs"]["augments"]  # Yuumi + Fey Magic
    assert any(a == "166" for a, _ in t["pairs"]["items"])  # Akshan + his on-hit items
    assert ah.notes_changed_augments("16.24") & {"194", "3060"}  # One Hit Wonder
    per_age = ah.changed_for("16.24", "350", "augments")
    assert per_age[0] == set() and "1194" in per_age[1]
    assert "1194" not in ah.changed_for("16.24", "103", "augments")[1] or "1194" in ah.notes_changed_augments("16.24")


def test_a_start_most_of_whose_buyers_took_an_augment_is_the_augments(monkeypatch):
    """Cloth Armor + Chain Vest is Armored Impact's: Thresh's games alone explained a third of the row, though most of
    the start's archive buyers took that augment first (research/starts-2026-12-24)."""
    monkeypatch.setitem(sys.modules, "common", ah)  # other scripts have a common.py of their own
    merge = load_module("data/aramhex/merge.py", "aramhex_merge")
    est = {"buyers": [[[1029, 1031], 12], [[1011, 1028], 1400], [[3067], 6]], "augments": {
        "1": {"first_share": 0.3, "first_pickers": 36, "starts": [[[1029, 1031], 8, 0.1], [[1011, 1028], 10, 15.0]]},
        "2": {"first_share": 0.3, "first_pickers": 30, "starts": [[[3067], 4, 0.1]]}}}
    augs = {1: {"games": 900000}, 2: {"games": 900000}}
    row = lambda items, games, **k: {"items": items, "games": games, "pick_rate": 0.03, **k}
    rows = [row([1029, 1031], 150000), row([1011, 1028], 400000), row([3067], 150000), row([1031], 9000, earlier="16.23")]
    est["buyers"].append([[1031], 20])
    est["augments"]["1"]["starts"].append([[1031], 9, 0.1])
    merge.mark_augment_starts(rows, augs, est)
    assert rows[0]["augment"] == 1 and rows[0]["augment_share"] >= 0.5
    assert "augment" not in rows[1]
    assert "augment" not in rows[2]  # too few buyers to tell
    assert rows[3]["augment"] == 1  # an earlier patch's row is marked too
    # a champion who hardly takes the augment can't owe the start to it
    few = [row([1029, 1031], 150000)]
    merge.mark_augment_starts(few, {1: {"games": 9000}}, est)
    assert "augment" not in few[0]
