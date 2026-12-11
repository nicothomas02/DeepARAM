"""Mayhem-only values: the simulator's game data must come from ARAM: Mayhem ("Kiwi"), never from another mode, and
every hand-set value must live in a builder so a rebuild can't silently drop it (or keep a wrong one).

Background (audit 2026-12-03, thread "Audit data for wrong-mode values"):
- The item, champion and augment bins carry per-mode overrides (ARAM, Kiwi, cherry = Arena, URF, Ruby, ...). The game
  looks them up by the mode's own name, so Mayhem gets only Kiwi's. Riot copies an ARAM value into Kiwi wherever Mayhem
  should have it too; where only ARAM is overridden, Mayhem plays the base value (the wiki's ARAM: Mayhem page lists
  Sona Q 8 s, Sona W 30% AP heal, Volibear E 14%, Karma Q 40-220 and Heartsteel 10%, all base values, not ARAM's).
- Ethereal Weapon's cooldown and Ice Cold's slow were hand edits in data/augments.json that the builder didn't know
  about, so the PBE rebuild disagreed with live and showed a change that wasn't one.
"""
from __future__ import annotations

import importlib.util
import re

import pytest

from sim_paths import DATA_DIR, PBE_DIR, SIM_DIR, load_json

TOOLS = SIM_DIR / "tools"
# Mode names as they appear in the bins' override blocks (plus plain-language names for Arena, Rift and URF).
OTHER_MODES = ("ARAM", "cherry", "Cherry", "URF", "Ruby", "RUBY", "NEXUSBLITZ", "ONEFORALL", "SWIFTPLAY", "ULTBOOK")


def _tool(name):
    spec = importlib.util.spec_from_file_location(name, TOOLS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.mark.parametrize("builder", ["build_items", "build_champion_pool"])
def test_builders_apply_only_mayhem_overrides(builder):
    """Regular ARAM's (or Arena's, URF's ...) overrides must never be layered under Mayhem's."""
    src = (TOOLS / f"{builder}.py").read_text()
    m = re.search(r"^MODE_LAYERS = (.+)$", src, re.M)
    assert m, f"{builder}.py lost MODE_LAYERS"
    assert eval(m.group(1), {"RIFT": False}) == ("Kiwi",), \
        f"{builder}.py applies {m.group(1)}; Mayhem only gets Kiwi's overrides"
    # --rift (Summoner's Rift numbers for the Practice Tool drills, data/rift) layers no mode's overrides at all
    assert eval(m.group(1), {"RIFT": True}) == (), f"{builder}.py --rift applies {m.group(1)}"


def test_builders_read_no_other_mode_files():
    """Value sources are Mayhem's (kiwi.bin), the item bin and champion bins. cherry-augments.json is the client's
    shared augment list and is read for names only; Arena's map30 / cherry.bin and other modes' bins never."""
    bad = []
    for path in sorted(TOOLS.glob("build_*.py")) + [TOOLS / "augment_effects.py"]:
        for i, line in enumerate(path.read_text().splitlines(), 1):
            code = line.split("#", 1)[0]
            if re.search(r"map30|cherry\.bin|urf\.bin|ruby\.bin|ultbook\.bin|swiftplay\.bin", code, re.I):
                bad.append(f"{path.name}:{i}: {line.strip()}")
    assert not bad, "a builder reads another mode's game file:\n" + "\n".join(bad)


@pytest.mark.parametrize("data_dir", [DATA_DIR, PBE_DIR], ids=["live", "pbe"])
def test_champion_values_use_only_mayhem_overrides(data_dir):
    bad = []
    for c in load_json(data_dir / "champions.json")["champions"]:
        for a in c.get("abilities") or []:
            for o in a.get("mode_overrides") or []:
                if not o.startswith("Kiwi:"):
                    bad.append(f"{c['id']} {a.get('slot')}: override {o}")
            for n in a.get("notes") or []:
                if re.match(r"(%s) cooldown$" % "|".join(OTHER_MODES), n):
                    bad.append(f"{c['id']} {a.get('slot')}: {n}")
    assert not bad, "rebuild champions.json with python3 simulator/tools/build_champion_pool.py:\n" + "\n".join(bad)


MODE_KEY = re.compile(r"(?:^|[_~.])(aram|arena|cherry|urf|rift|sr|classic|ruby|swiftplay)(?:$|[_~.])", re.I)


@pytest.mark.parametrize("data_dir", [DATA_DIR, PBE_DIR], ids=["live", "pbe"])
def test_no_mode_specific_value_keys(data_dir):
    """Effect and stat keys can vary by melee/ranged (~ranged) or level (_l1/_l18), never by game mode: a key like
    burn~aram or cd_arena would mean a value from another mode got into Mayhem's data."""
    bad = []
    items = load_json(data_dir / "items.json")["items"]
    augs = load_json(data_dir / "augments.json")["augments"]
    for kind, table in (("item", items), ("augment", augs)):
        for key, e in table.items():
            for group in ("stats", "effects"):
                bad += [f"{kind} {key}.{group}.{k}" for k in (e.get(group) or {}) if MODE_KEY.search(k)]
    assert not bad, bad


def _augment_effects():
    import sys
    sys.path.insert(0, str(TOOLS))
    try:
        return _tool("augment_effects")
    finally:
        sys.path.remove(str(TOOLS))


@pytest.mark.parametrize("data_dir", [DATA_DIR, PBE_DIR], ids=["live", "pbe"])
def test_augment_values_live_in_the_builder(data_dir):
    """A value typed into data/augments.json that tools/augment_effects.py doesn't produce is lost (or kept stale) at
    the next rebuild, which is how live and PBE came to disagree on Ethereal Weapon. Every augment the data models must
    be modeled by the builder, every augment the builder lists as not modeled must have no effect, and every number
    the builder sets directly must be the number in the data."""
    ae = _augment_effects()
    build = (TOOLS / "build_augments.py").read_text()
    mapped = set(re.findall(r'^    "([a-z0-9_]+)": \{', build[build.find("MAPPING = {"):], re.M))
    not_modeled = {aid for ids in ae.NOT_MODELED.values() for aid in ids}
    bad = []
    for key, a in load_json(data_dir / "augments.json")["augments"].items():
        has = bool(a.get("effects") or a.get("stats"))
        spec = ae.SPEC.get(a["id"])
        if has and spec is None and key not in mapped:
            bad.append(f"{key} ({a['id']}): has values in the data but none in augment_effects.SPEC or MAPPING")
        if has and a["id"] in not_modeled and spec is None:
            bad.append(f"{key} ({a['id']}): listed in augment_effects.NOT_MODELED but has values in the data")
        for group in ("stats", "effects"):
            for k, v in ((spec or {}).get(group) or {}).items():
                if isinstance(v, (int, float)) and not isinstance(v, bool) and k in (a.get(group) or {}):
                    if abs(a[group][k] - v) > 1e-9:
                        bad.append(f"{key}.{group}.{k}: data {a[group][k]} != builder {v}")
    assert not bad, "rebuild with python3 simulator/tools/build_augments.py (--pbe):\n" + "\n".join(bad)


def test_items_meta_says_mayhem_only():
    note = " ".join(load_json(DATA_DIR / "items.json")["meta"]["notes"])
    assert "over ARAM" not in note, "items.json was built with regular ARAM's overrides under Mayhem's; rebuild it"


def test_ethereal_weapon_reads_the_game_value():
    """Mayhem's own spell holds 1.5 s (16.23 and 16.24); a hand-set 1 s (the tooltip's written-out text) made the PBE
    preview show a fake nerf. The builder reads the value, so live and PBE agree unless Riot changes it."""
    ae = _augment_effects()
    spec = ae.SPEC[1029]["effects"]["trig_cd"]
    assert isinstance(spec, ae.dv), "Ethereal Weapon's cooldown must be read from the game (dv('Cooldown'))"
