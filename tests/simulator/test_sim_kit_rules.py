"""Kit rules from the game data that change how an ability's parts land (checked 2026-12-06).

Yasuo's Steel Tempest and Yone's Mortal Steel knock up only on their third cast (YasuoQ3Wrapper, YoneQ3): cc_every 3."""
from __future__ import annotations

from sim_paths import DATA_DIR, load_json


def _q(champ):
    c = next(c for c in load_json(DATA_DIR / "champions.json")["champions"] if c["id"] == champ)
    return next(a for a in c["abilities"] if a["slot"] == "Q")


def test_third_q_knocks_up():
    for champ in ("Yasuo", "Yone"):
        q = _q(champ)
        assert q["cc"]["type"] == "knockup" and q["cc_every"] == 3, champ
