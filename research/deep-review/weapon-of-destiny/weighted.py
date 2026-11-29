"""Weapon of Destiny items ranked by Nico's stat weights (2026-11-29 draft, for his review; nothing on the site).

Nico's order (thread "Model unmodeled augments' build effects", 2026-11-29): the data ranking from stat_rank.py
with Omnivamp moved to the top, Lethality level with flat Magic Pen, Mana higher on Ryze and Kassadin (their
abilities scale with mana, simulator kits), Heal and Shield Power highest on Enchanters (Riot subclass,
champions/classes.py), % penetration higher against tanks. The augment splits each takedown's gold equally between
the item's upgradeable stats, so an item's value is the average weight of its stats.

    python3 research/deep-review/weapon-of-destiny/weighted.py
"""
import json, os, sys, importlib.util
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "estimates"))
import weapon_of_destiny as wod  # noqa: E402

WEIGHTS = {  # 1-5, DRAFT: Nico's order mapped to numbers
    "omnivamp": 5, "lifesteal": 4.5, "as": 4, "ms_pct": 3.5, "lethality": 3.5, "magic_pen": 3.5, "ap": 3,
    "ad": 2.5, "mana": 2.5, "magic_pen_pct": 2.5, "armor_pen": 2.5, "heal_shield_power": 2, "hp": 2,
    "armor": 1.5, "mr": 1.5, "crit": 1.5, "crit_damage": 1.5, "ah": 1,
}
CASES = {
    "Mana scalers (Ryze, Kassadin)": {"mana": 5},
    "Enchanters": {"heal_shield_power": 5},
    "Against tanks": {"magic_pen_pct": 4.5, "armor_pen": 4.5},
}
NAMES = {"omnivamp": "Omnivamp", "lifesteal": "Life Steal", "as": "Attack Speed", "ms_pct": "Move Speed",
         "lethality": "Lethality", "magic_pen": "Magic Pen", "ap": "AP", "ad": "AD", "mana": "Mana",
         "magic_pen_pct": "Magic Pen %", "armor_pen": "Armor Pen", "heal_shield_power": "Heal and Shield Power",
         "hp": "Health", "armor": "Armor", "mr": "Magic Resist", "crit": "Crit", "crit_damage": "Crit Damage", "ah": "Haste"}

bins = wod.fetch("game/items.cdtb.bin.json")
it = json.load(open(os.path.join(R, "simulator", "data", "items.json")))["items"]
groups = json.load(open(os.path.join(R, "web", "src", "data", "item-groups.json")))
legendary = {v["id"] for v in it.values() if v.get("slot") == "legendary"}
legendary |= {int(k) for k, g in groups.items() if g.get("e") == 5 and g.get("m") == 1}
names = json.load(open(os.path.join(R, "web", "src", "data", "item-names.json"))) if os.path.exists(os.path.join(R, "web", "src", "data", "item-names.json")) else {}
name = {v["id"]: v["name"] for v in it.values()}
P = os.path.join(R, "data", "aramhex", "patches")
v = json.load(open(os.path.join(P, "index.json")))["latest"]
des = json.load(open(os.path.join(P, v, "destiny.json")))
games = {}
for c, d in des.items():
    for i, (n, _) in d["items"].items(): games[int(i)] = games.get(int(i), 0) + n
stats = {i: [k for k, (_, f) in wod.UPGRADES.items() if bins.get(f"Items/{i}", {}).get(f)] for i in legendary}
stats = {i: s for i, s in stats.items() if s and games.get(i, 0) >= 500}


def rank(w):
    return sorted(((sum(w[s] for s in st) / len(st), i) for i, st in stats.items()), reverse=True)


base = rank(WEIGHTS)
pos = {i: n for n, (_, i) in enumerate(base, 1)}
print(f"Items taken as Weapon of Destiny in 500+ AramHex {v} games: {len(stats)}\n")
print("General")
for n, (val, i) in enumerate(base, 1):
    print(f"{n:2d}. {name.get(i, i):28s} {val:.2f}  ({', '.join(NAMES[s] for s in stats[i])})  {games[i]} games")
ids = json.load(open(os.path.join(R, "web", "src", "data", "champion-ids.json")))
spec = importlib.util.spec_from_file_location("classes", os.path.join(R, "champions", "classes.py"))
cls = importlib.util.module_from_spec(spec); spec.loader.exec_module(cls)
sub = lambda a: cls.SUBCLASS[a] if isinstance(cls.SUBCLASS[a], tuple) else (cls.SUBCLASS[a],)
WHO = {"Mana scalers (Ryze, Kassadin)": ["Ryze", "Kassadin"],
       "Enchanters": [a for a in cls.SUBCLASS if "Enchanter" in sub(a)], "Against tanks": None}


def own(champs):
    """Items these champions' Weapon of Destiny holders take, with their games (None: every champion)."""
    out = {}
    for a in champs or []:
        for i, (n, _) in des.get(str(ids.get(a)), {"items": {}})["items"].items():
            out[int(i)] = out.get(int(i), 0) + n
    return out


for case, over in CASES.items():
    mine = own(WHO[case]); tot = sum(mine.values())
    keep = lambda i: WHO[case] is None or mine.get(i, 0) >= 0.02 * tot
    before = [i for _, i in base if keep(i)]
    r = [(val, i) for val, i in rank({**WEIGHTS, **over}) if keep(i)]
    print(f"\n{case}" + (f" ({len(WHO[case])} champions, their items with 2%+ of their WoD games)" if WHO[case] else ""))
    for n, (val, i) in enumerate(r[:10], 1):
        was = before.index(i) + 1
        print(f"  {n:2d}. {name.get(i, i):28s} {val:.2f}" + (f"  (general weights: {was})" if was != n else ""))
