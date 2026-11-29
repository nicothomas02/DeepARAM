#!/usr/bin/env python3
"""La Ilusion: candle shields, Serpent's Fang against them, and Karthus (archive data + wiki math, estimated).

Wiki (ARAM: Mayhem, read 2026-11-28): a dying ally drops a candle (10 s) near the closest ally. Picking it up
shields the picker for 250 + 35% max Health and allies within 1,500 for 150 + 15% max Health, decaying over 4 s.
Serpent's Fang (wiki): damaging an enemy champion cuts its active shields, and shields it gains in the next 3 s,
by 50% (melee) / 35% (ranged); not magic-only shields.
Archive (owner's lobbies, all ten players): max Health by minute (timelines), deaths per minute per champion
(takedown_rates.json). Nico 2026-11-29: candles do get picked up, by whoever is closest (usually a melee champion),
and teammates get the reduced shield. So the picker uses the melee median max Health. Assumptions, not data:
ALLIES_NEAR allies get the small shield; HALF of a decaying shield would have absorbed damage.

    python3 research/headliners/la_ilusion.py /path/to/DeepARAM-PC/archive
"""
import gzip, json, os, statistics, sys
import sim_common as C

ALLIES_NEAR = 2
ABSORBED = 0.5


def main(archive):
    ranged = {c["champion_id"]: c["ranged"] for c in json.load(open(os.path.join(C.SIM, "data", "champions.json")))["champions"]}
    hp, mhp = {}, {}
    fs = sorted(os.listdir(os.path.join(archive, "timelines")))[-500:]
    for f in fs:
        t = json.load(gzip.open(os.path.join(archive, "timelines", f))); t = t.get("info", t)
        g = json.load(gzip.open(os.path.join(archive, "games", f))); g = g.get("info", g)
        melee = {str(p["participantId"]) for p in g["participants"] if not ranged.get(p["championId"], True)}
        for m in (6, 10, 14, 18):
            if m < len(t["frames"]):
                pf = t["frames"][m]["participantFrames"]
                hp.setdefault(m, []).extend(p["championStats"]["healthMax"] for p in pf.values())
                mhp.setdefault(m, []).extend(p["championStats"]["healthMax"] for k, p in pf.items() if k in melee)
    hp = {m: statistics.median(v) for m, v in hp.items()}
    mhp = {m: statistics.median(v) for m, v in mhp.items()}
    td = json.load(open(os.path.join(C.HERE, "takedown_rates.json")))
    deaths = statistics.mean(v["deaths_pm"] for v in td["champions"].values())
    lines = ["| Minute | Median max Health (melee picker / all) | Picker's shield | Each nearby ally | Shield per candle (picker + 2 allies) | Candles per minute per team | Shield per minute per team | Serpent's Fang cuts (melee, you hit the picker + 1 ally, half absorbs) |",
             "|---|---|---|---|---|---|---|---|"]
    out = {"hp": hp, "melee_hp": mhp, "deaths_pm_avg": deaths}
    for m, h in sorted(hp.items()):
        pick, ally = 250 + 0.35 * mhp[m], 150 + 0.15 * h
        per = pick + ALLIES_NEAR * ally
        cpm = 5 * deaths
        sf = 0.5 * ABSORBED * (pick + ally) * cpm
        lines.append(f"| {m} | {mhp[m]:,.0f} / {h:,.0f} | {pick:,.0f} | {ally:,.0f} | {per:,.0f} | {cpm:.1f} | {per * cpm:,.0f} | {sf:,.0f} per minute |")
        out[m] = {"pick": pick, "ally": ally, "per_candle": per, "sf_cut_pm": sf}
    k = td["champions"]["Karthus"]
    extra = (k["deaths_pm"] - deaths)
    h = hp[14]
    per = 250 + 0.35 * mhp[14] + ALLIES_NEAR * (150 + 0.15 * h)
    lines.append("")
    lines.append(f"Karthus dies {k['deaths_pm']:.2f} times a minute vs {deaths:.2f} for the average champion ({k['deaths_pm'] / deaths - 1:+.0%}), "
                 f"so his team gets {extra * 17.8:.1f} more candles in a median 17.8-minute game, about {extra * 17.8 * per:,.0f} more shield at minute-14 Health.")
    print("\n".join(lines))
    json.dump(out, open(os.path.join(C.HERE, "la_ilusion.json"), "w"), indent=1)


if __name__ == "__main__":
    main(sys.argv[1])
