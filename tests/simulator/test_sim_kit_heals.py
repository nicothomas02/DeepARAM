"""Kit heals and attack shapes from the game files that Circle of Death and Draw Your Sword depend on (Nico 2026-12-12:
"Circle of death Mundo works on r regen and w while zac passive and blobs also count"; "graves guarantees all
pellets hit", "Graves pellets become one instance"). Each test turns its kit effect off in a --game-data copy of
champions.json and checks the effect is what moves the number."""
from __future__ import annotations

import json
import shutil

from sim_paths import DATA_DIR, load_json


def _summary(run_sim, tmp_path, champ, items, augs="", drop=()):
    data = load_json(DATA_DIR / "champions.json")
    c = next(x for x in data["champions"] if x["name"] == champ)
    for k in drop:
        c["kit"]["effects"].pop(k)
    d = tmp_path / ("-".join(drop) or "base")
    d.mkdir()
    for f in DATA_DIR.glob("*.json"):  # the rest of the game data beside the changed champions.json
        shutil.copy(f, d / f.name)
    (d / "champions.json").write_text(json.dumps(data))
    args = ["--game-data", d, "--champ", champ, "--items", items, "--set", "team_size=5", "--trials", 300, "--seed", 7, "--json"]
    if augs:
        args += ["--augs", augs]
    return json.loads(run_sim("mayhem_sim", args, check=True).stdout)["builds"][0]["summary"]


def test_zac_goo_chunks_heal_and_feed_circle_of_death(run_sim, tmp_path):
    """Cell Division (bin ZacPassiveChunkDrop HealPercent): each Goo chunk restores 4-8% max Health by level."""
    items = "heartsteel,sunfire,warmogs"
    on = _summary(run_sim, tmp_path, "Zac", items, "circle_of_death")
    off = _summary(run_sim, tmp_path, "Zac", items, "circle_of_death", ("goo_heal_max_hp_l1", "goo_heal_max_hp_l18"))
    assert on["healing"] > 5 * off["healing"]
    assert on["mean_dps"] > 1.1 * off["mean_dps"]


def test_mundo_heart_zapper_restores_gray_health(run_sim, tmp_path):
    """Heart Zapper (bin DrMundoW): damage taken while it charges is stored as gray health, restored by the recast."""
    items = "heartsteel,sunfire,warmogs"
    on = _summary(run_sim, tmp_path, "Dr. Mundo", items)
    off = _summary(run_sim, tmp_path, "Dr. Mundo", items, drop=("w_gray_window",))
    assert on["healing"] > 1.15 * off["healing"]


def test_graves_bullets_all_land_with_draw_your_sword(run_sim, tmp_path):
    """New Destiny (bin GravesPassive): 4 bullets, later ones a third of the first; all land in melee range as one hit."""
    items = "eclipse,youmuus,seryldas"
    on = _summary(run_sim, tmp_path, "Graves", items, "draw_your_sword")
    off = _summary(run_sim, tmp_path, "Graves", items, "draw_your_sword", ("sword_attack_mult",))
    assert on["mean_dps"] > 1.1 * off["mean_dps"]
