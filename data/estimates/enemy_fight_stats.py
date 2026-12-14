"""What enemies have in a fight beyond their champion and printed item stats (hidden-issue sweep 2026-12-14, Nico: "Fix
all these"; enemy augments come from the app's Tab-scoreboard reads during death timers).

The build engine's breakpoints and penSecond (enemyStats) counted each enemy's armor, magic resist and health from
champion base stats plus printed item stats only. This adds, from the simulator's own data:
  - items that raise resists in a fight (items.json, built from the game's item bin: Jak'Sho's resist_boost, +30% bonus
    armor and magic resist after 5 s of combat; Force of Nature's steadfast_mr, +70 magic resist once 8 stacks of
    magic damage have landed, one a second), weighted by the share of an average fight they are active (scenario
    fight_mean);
  - augments an enemy holds (augments.json): flat stats (Celestial Body, Lonely Warrior, stat anvils), stats that grow
    with level (interpolated level 1 to 18), % bonus armor or magic resist (Fortified, Mystic Guard), % max health
    (Goliath, Tank Engine at its assumed stacks, Glass Cannon) and adaptive resists (split evenly).
Only the stats the engine's breakpoints read (health, armor, magic resist). Augments the simulator marks "approx" keep
its assumption (its note says which).

Writes web/src/data/enemy-fight-stats.json. Standard library only; built from committed files only, so
tools/ci/freshness.py rebuilds it to spot drift.
Run: python3 data/estimates/enemy_fight_stats.py
"""
import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SIM = os.path.join(ROOT, "simulator", "data")
OUT = os.path.join(ROOT, "web", "src", "data", "enemy-fight-stats.json")


def build():
    rules = json.load(open(os.path.join(SIM, "mayhem_rules.json")))
    fight = float(rules["scenario"]["fight_mean"])
    items = {}
    for v in json.load(open(os.path.join(SIM, "items.json")))["items"].values():
        e = v.get("effects") or {}
        if e.get("resist_boost"):
            items[str(v["id"])] = {"resistBoost": e["resist_boost"], "after": e.get("resist_boost_after", 5)}
        elif e.get("steadfast_mr"):
            items[str(v["id"])] = {"mr": e["steadfast_mr"], "after": e.get("steadfast_stacks", 0) * e.get("steadfast_every", 1)}
    items = dict(sorted(items.items(), key=lambda kv: int(kv[0])))
    augs = {}
    for v in json.load(open(os.path.join(SIM, "augments.json")))["augments"].values():
        if not isinstance(v, dict) or "id" not in v:
            continue
        st, e = v.get("stats") or {}, v.get("effects") or {}
        row = {}
        for k, out in (("hp", "hp"), ("armor", "armor"), ("mr", "mr")):
            if st.get(k):
                row[out] = st[k]
            if st.get(k + "_l1") or st.get(k + "_l18"):
                row[out + "L1"] = st.get(k + "_l1", 0)
                row[out + "L18"] = st.get(k + "_l18", 0)
        if e.get("bonus_armor_pct"):
            row["armorPct"] = e["bonus_armor_pct"]
        if e.get("bonus_mr_pct"):
            row["mrPct"] = e["bonus_mr_pct"]
        hp_pct = (1 + e.get("hp_pct", 0)) * (1 + e.get("hp_mult", 0)) - 1
        if abs(hp_pct) > 1e-9:
            row["hpPct"] = round(hp_pct, 4)
        if e.get("adaptive_resist"):
            row["adaptive"] = e["adaptive_resist"]
        if row:
            augs[str(v["id"])] = row
    return {"about": __doc__.split("\n\n")[0].replace("\n", " "), "fightSeconds": fight, "items": items,
            "augments": dict(sorted(augs.items(), key=lambda kv: int(kv[0])))}


if __name__ == "__main__":
    d = build()
    with open(OUT, "w") as f:
        json.dump(d, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(d['items'])} items, {len(d['augments'])} augments -> {OUT}")
