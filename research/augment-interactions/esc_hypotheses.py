"""Nico's escAPADe item list (2026-12-06), checked against item_pass.py results (simulator, one seed while screening).
Same output as adapt_hypotheses.py. Estimated (simulator).
"""
import json, os, statistics
D = "/mnt/project-files/research/augment-interactions/item-pass"
load = lambda f: json.load(open(os.path.join(D, f))) if os.path.exists(os.path.join(D, f)) else {}
IDS = {"actualizer": 2522, "roa": 6657, "archangel": 3003, "banshee": 3102, "eon": 3814, "blackfire": 2503, "bloodletter": 8010,
       "cosmic": 4629, "gunblade": 3146, "rageblade": 3124, "horizon": 4628, "liandry": 6653, "rabadon": 3089,
       "riftmaker": 4633, "ror": 123430, "shadowflame": 4645, "shiv": 3087, "sobd": 124011, "zhonya": 3157,
       "dusk": 2510, "helia": 6620, "moonstone": 6617, "redemption": 3107, "ardent": 3504, "sofw": 6616}
HYP = [
    ("Actualizer with Overloaded / Blue Barrier / Overflow (Qiyana)", "esc_overloaded.json", "actualizer", None),
    ("Actualizer with Blue Barrier", "esc_bluebarrier.json", "actualizer", None),
    ("Actualizer with Overflow", "esc_overflow.json", "actualizer", None),
    ("Actualizer on Hecarim with Mystic Punch + Ethereal", "esc_punch_ethereal.json", "actualizer", None),
    ("Rod of Ages with Overloaded (Qiyana)", "esc_overloaded.json", "roa", None),
    ("Rod of Ages on Hecarim with Mystic Punch + Ethereal", "esc_punch_ethereal.json", "roa", None),
    ("Seraph's (Archangel's) with Overloaded", "esc_overloaded.json", "archangel", None),
    ("Seraph's (Archangel's) on Hecarim with Mystic Punch + Ethereal", "esc_punch_ethereal.json", "archangel", None),
    ("Enchanter items on Senna (Moonstone)", "escapade.json", "moonstone", ["Senna"]),
    ("Enchanter items on Senna (Redemption)", "escapade.json", "redemption", ["Senna"]),
    ("Enchanter items on Senna (Ardent)", "escapade.json", "ardent", ["Senna"]),
    ("Enchanter items on Senna (Flowing Water)", "escapade.json", "sofw", ["Senna"]),
    ("Banshee's instead of Edge of Night", "escapade.json", "banshee", None),
    ("Edge of Night (reference)", "escapade.json", "eon", None),
    ("Blackfire if it all converts", "escapade.json", "blackfire", None),
    ("Bloodletter's on AD champs with magic damage", "escapade.json", "bloodletter", None),
    ("Cosmic Drive", "escapade.json", "cosmic", None),
    ("Dusk and Dawn on 3-hit passives", "escapade.json", "dusk", None),
    ("Gunblade universally one of the best", "escapade.json", "gunblade", None),
    ("Guinsoo's concentrates stats", "escapade.json", "rageblade", None),
    ("Horizon Focus on AD poke (Jayce/Ezreal)", "escapade.json", "horizon", ["Jayce", "Ezreal", "Varus", "Corki", "Jhin", "Caitlyn"]),
    ("Liandry's vs tanky teams", "escapade.json", "liandry", None),
    ("Rabadon's needs all-AP build", "escapade.json", "rabadon", None),
    ("Riftmaker strong general option", "escapade.json", "riftmaker", None),
    ("Rite of Ruin strongest (Yasuo)", "escapade.json", "ror", None),
    ("Shadowflame on Vayne/Fiora", "escapade.json", "shadowflame", ["Vayne", "Fiora"]),
    ("Shiv concentrates stats", "escapade.json", "shiv", None),
    ("Sword of Blossoming Dawn", "escapade.json", "sobd", None),
    ("Zhonya's on ADCs (vs Zed not modeled)", "escapade.json", "zhonya", None),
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
