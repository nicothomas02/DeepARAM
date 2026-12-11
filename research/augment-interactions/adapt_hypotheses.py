"""Nico's ADAPt item list (2026-12-06), checked against item_pass.py results (simulator, one seed while screening).

Reads /mnt/project-files/research/augment-interactions/item-pass/*.json and prints, per hypothesis, the item's best
decision lead over the planned item holding the set (and without it), its rank among all legendaries there, over the
champions named or all tested ones. Estimated (simulator); the archive's ADAPt holders are too few per item to confirm.
"""
import json, os, statistics
D = "/mnt/project-files/research/augment-interactions/item-pass"
load = lambda f: json.load(open(os.path.join(D, f))) if os.path.exists(os.path.join(D, f)) else {}
IDS = {"atmas": 3039, "axiom": 6696, "cleaver": 3071, "botrk": 3153, "hunger": 2517, "reaver": 3508, "hexplate": 3073,
       "rageblade": 3124, "gunblade": 3146, "hubris": 126697, "hullbreaker": 3181, "shieldbow": 6673, "ie": 3031,
       "kraken": 6672, "manamune": 3004, "navori": 6675, "overlord": 2501, "pd": 3046, "rfc": 3094, "runaans": 3085,
       "serpent": 6695, "shojin": 3161, "cutlass": 4004, "shiv": 3087, "steraks": 3053, "stormrazor": 3095,
       "sundered": 6610, "terminus": 3302, "titanic": 3748, "trinity": 3078, "umbral": 3179, "cyclosword": 6699,
       "lichbane": 3100, "dusk": 2510, "bt": 3072}
HYP = [  # (Nico's claim, file, item, champions or None = all in file)
    ("Lifesteal / AD-passive items weak with ADAPt (Bloodthirster)", "adapt.json", "bt", None),
    ("Atma's with JG on AP bruisers like Tahm Kench", "adapt_jg.json", "atmas", ["TahmKench"]),
    ("Axiom Arc on Karthus with Tooth Fairy", "adapt_toothfairy.json", "axiom", ["Karthus"]),
    ("Black Cleaver on DoT/AoE mages (own damage only; ally shred not counted)", "adapt.json", "cleaver", ["Brand", "Malzahar", "Cassiopeia", "Zyra", "Lillia", "Teemo", "Karthus"]),
    ("BotRK strong with Ethereal", "adapt_ethereal.json", "botrk", None),
    ("Endless Hunger for omnivamp + tenacity", "adapt.json", "hunger", None),
    ("Essence Reaver with Ethereal + Mystic Punch", "adapt_ethereal_punch.json", "reaver", None),
    ("Experimental Hexplate on Gwen", "adapt.json", "hexplate", ["Gwen"]),
    ("Guinsoo's on Gwen", "adapt.json", "rageblade", ["Gwen"]),
    ("Gunblade universally one of the best", "adapt.json", "gunblade", None),
    ("Hubris on AP melee as 1st item", "adapt.json", "hubris", ["Akali", "Ekko", "Fizz", "Kassadin", "Evelynn", "Gwen", "Katarina", "Elise", "Nidalee"]),
    ("Hullbreaker on Katarina", "adapt.json", "hullbreaker", ["Katarina"]),
    ("Infinity Edge with JG", "adapt_jg.json", "ie", None),
    ("Kraken Slayer with DoT champs + Purist", "adapt_purist.json", "kraken", None),
    ("Muramana (Manamune) universally one of the best", "adapt.json", "manamune", None),
    ("Navori on DoT champs with Ethereal", "adapt_ethereal.json", "navori", ["Brand", "Malzahar", "Cassiopeia", "Teemo", "Zyra", "Lillia"]),
    ("Overlord's one of the best on Tahm Kench", "adapt.json", "overlord", ["TahmKench"]),
    ("Phantom Dancer needs Purist + crit", "adapt_purist.json", "pd", None),
    ("Rapid Firecannon on TF with JG", "adapt_jg.json", "rfc", ["TwistedFate"]),
    ("Stormrazor on TF with JG", "adapt_jg.json", "stormrazor", ["TwistedFate"]),
    ("Serpent's Fang on AP champs (no enemy shields chosen here)", "adapt.json", "serpent", None),
    ("Shojin on fast stackers (DoT)", "adapt.json", "shojin", ["Brand", "Malzahar", "Cassiopeia", "Zyra", "Lillia", "Teemo"]),
    ("Statikk Shiv with Ethereal on Gwen/Ekko", "adapt_ethereal.json", "shiv", ["Gwen", "Ekko"]),
    ("Sterak's on Tahm Kench", "adapt.json", "steraks", ["TahmKench"]),
    ("Sundered Sky weak", "adapt.json", "sundered", None),
    ("Terminus with Ethereal", "adapt_ethereal.json", "terminus", None),
    ("Titanic on Tahm Kench", "adapt.json", "titanic", ["TahmKench"]),
    ("Trinity vs Lich Bane / Dusk and Dawn", "adapt.json", "trinity", None),
    ("Voltaic Cyclosword universal", "adapt.json", "cyclosword", None),
]


def main():
    for claim, f, it, champs in HYP:
        d = load(f)
        if not d: print(f"- {claim}: not run yet ({f})"); continue
        rows = []
        for c, r in d.items():
            if champs and c not in champs: continue
            x = r["items"].get(str(IDS[it]))
            if x: rows.append((c, x))
        if not rows: print(f"- {claim}: no rows"); continue
        leads = [x["lead"] for _, x in rows if x["lead"] is not None]
        wo = [x["lead_without"] for _, x in rows if x["lead_without"] is not None]
        top3 = sum(1 for _, x in rows if x["rank"] <= 3)
        best = sorted(rows, key=lambda t: -(t[1]["lead"] or -999))[:3]
        print(f"- {claim}: {len(rows)} champs, median best lead {statistics.median(leads):+.1f}% (without the set {statistics.median(wo):+.1f}%), top-3 item at its best decision on {top3}; best: "
              + ", ".join(f"{c} {x['lead']:+.1f} (slot {x['best_slot']} vs {x['vs']}, #{x['rank']})" for c, x in best))


if __name__ == "__main__":
    main()
