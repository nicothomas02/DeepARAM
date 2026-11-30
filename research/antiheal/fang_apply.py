# Serpent's Fang application from real archive games, counting the form each hit was dealt in.
# Shield Reaver (item 6695) cuts shields 50% for melee and 35% for ranged champions, and any damage applies it
# (abilities included, wiki). What counts is the champion's attack type at the moment of the hit:
#  - Gnar, Jayce, Nidalee, Elise switch forms: each death-recap entry tells the form by its spell name.
#  - Kayle is ranged from level 6 (wiki), so her level at the kill decides.
#  - Draw Your Sword (augment 1134 / 134) makes a ranged champion melee once it is picked
#    (pick order = playerAugment slot, rounds at levels 1, 7, 11, 15).
# For every enemy death, each enemy champion in the victim's recap gets credit 1.0 if it hit in melee form and
# 0.7 (35/50) if ranged, split by entries when it hit in both forms. Draw Your Sword hits are counted apart
# (dys_*): it is a per-game pick, so the champion ranking uses the champion's own forms only.
# Also counted: hits that were abilities only (no basic attack, e.g. Kha'Zix W poke) and hits that came only from
# augment damage.
import json, gzip, glob, collections, os
A = os.environ.get("AH_ARCHIVE", "archive")
OUT = os.environ.get("AH_WORK", ".")
AUGMENT_LEVELS = (1, 7, 11, 15)
DRAW_YOUR_SWORD = {1134, 134}
RANGED_FACTOR = 0.35 / 0.50
SWITCHERS = {150, 126, 76, 60, 10}  # Gnar, Jayce, Nidalee, Elise, Kayle

def form(champ, spell, level):
    """'melee', 'ranged' or None (form not told by this entry) for champions whose attack type changes."""
    s = spell.lower()
    if champ == "Gnar":
        if not s.startswith("gnar"): return None
        return "melee" if s.startswith("gnarbig") or s == "gnarr" else "ranged"
    if champ == "Jayce":
        if s in ("jaycetotheskies", "jaycestaticfield", "jaycethunderingblow", "jaycestancegth"): return "melee"
        if s in ("jayceshockblast", "jaycestancehtg"): return "ranged"
        return None
    if champ == "Nidalee":
        if s in ("takedown", "swipe", "pounce") or s.startswith("nidaleecougar"): return "melee"
        if s in ("javelintoss", "bushwhack") or s.startswith("nidaleebasic") or s.startswith("nidaleecrit"): return "ranged"
        return None
    if champ == "Elise":
        if s.startswith("elisespider"): return "melee"
        if s.startswith("elisehuman") or s.startswith("elisebasic") or s.startswith("elisecrit"): return "ranged"
        return None
    if champ == "Kayle":
        return "ranged" if level >= 6 else "melee"
    return None

def main():
    base_ranged = {}
    sim = json.load(open(os.path.join(OUT, "sim_stats.json")))
    for k, v in sim.items(): base_ranged[int(v["champion_id"])] = bool(v["ranged"])
    st = collections.defaultdict(collections.Counter); PG = collections.defaultdict(list)
    aug = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0, 0.0]))  # champ -> augment -> [hits, deaths, credit]
    for g in sorted(glob.glob(A + "/games/*.json.gz")):
        gid = os.path.basename(g).split(".")[0]
        t = A + f"/timelines/{gid}.json.gz"
        if not os.path.exists(t): continue
        d = json.load(gzip.open(g)); tl = json.load(gzip.open(t))
        parts = {p["participantId"]: p for p in d["participants"]}
        team = {pid: p["teamId"] for pid, p in parts.items()}
        champ = {pid: p["championId"] for pid, p in parts.items()}
        augs = {pid: [a for a in (p["stats"].get(f"playerAugment{i}") for i in range(1, 7)) if a] for pid, p in parts.items()}
        dys_level = {}
        for pid, L in augs.items():
            for n, a in enumerate(L[:len(AUGMENT_LEVELS)]):
                if a in DRAW_YOUR_SWORD: dys_level[pid] = AUGMENT_LEVELS[n]
        level = {pid: 3 for pid in parts}  # ARAM starts at level 3
        deaths = collections.Counter(); rec = collections.defaultdict(collections.Counter)
        for f in tl.get("info", tl)["frames"]:
            for e in f["events"]:
                if e["type"] == "LEVEL_UP" and e.get("participantId") in level:
                    level[e["participantId"]] = max(level[e["participantId"]], e.get("level", 0))
                if e["type"] != "CHAMPION_KILL": continue
                v = e["victimId"]; vt = team.get(v)
                if vt is None: continue
                deaths[vt] += 1
                seen = collections.defaultdict(lambda: collections.Counter())
                for x in e.get("victimDamageReceived", []):
                    pid = x.get("participantId")
                    if pid not in team or team[pid] == vt or x.get("type") != "OTHER": continue
                    s = seen[pid]; sp = x.get("spellName", "") or ""
                    s["n"] += 1
                    nm = x.get("name", "")
                    if x.get("basic"): s["basic"] += 1
                    own = sp.lower().startswith(nm.lower()[:4]) and not x.get("basic")
                    if own: s["ability"] += 1
                    if sp.lower().startswith("augment"): s["augment"] += 1
                    fm = form(nm, sp, level[pid])
                    if fm: s[fm] += 1
                for pid, s in seen.items():
                    if s["melee"] + s["ranged"] > 0: mel = s["melee"] / (s["melee"] + s["ranged"])
                    elif champ[pid] in SWITCHERS: mel = None  # filled with the champion's own share below
                    else: mel = 0.0 if base_ranged.get(champ[pid]) else 1.0
                    r = rec[pid]; r["hit"] += 1
                    if pid in dys_level and level[pid] >= dys_level[pid]:  # melee for this hit; kept apart from the ranking
                        r["dys_hit"] += 1; r["dys_gain"] += 1.0 - (mel or 0.0)
                    if mel is None: r["unknown"] += 1
                    else: r["mel_known"] += mel; r["known"] += 1
                    if s["basic"] == 0: r["no_basic"] += 1
                    if s["basic"] == 0 and s["ability"] > 0: r["ability_only"] += 1
                    if s["augment"] == s["n"]: r["augment_only"] += 1
        for pid, p in parts.items():
            ed = sum(n for tt, n in deaths.items() if tt != team[pid])
            if ed < 5: continue
            c = st[champ[pid]]; r = rec[pid]; c["games"] += 1; c["enemy_deaths"] += ed
            for k in ("hit", "unknown", "known", "mel_known", "no_basic", "ability_only", "augment_only", "dys_hit", "dys_gain"): c[k] += r[k]
            if pid in dys_level: c["dys_games"] += 1; c["dys_deaths"] += ed; c["dys_all_hit"] += r["hit"]
            PG[champ[pid]].append((r["hit"], ed, r["mel_known"], r["known"], r["unknown"]))
            for a in set(augs[pid]):
                x = aug[champ[pid]][a]; x[0] += r["hit"]; x[1] += ed
    out = {}
    for cid, c in st.items():
        known_share = c["mel_known"] / c["known"] if c["known"] else (0.0 if base_ranged.get(cid) else 1.0)
        mel_hits = c["mel_known"] + c["unknown"] * known_share
        melee_share = mel_hits / c["hit"] if c["hit"] else (0.0 if base_ranged.get(cid) else 1.0)
        factor = melee_share + (1 - melee_share) * RANGED_FACTOR  # without Draw Your Sword: a per-game pick, reported apart
        dys_share = c["dys_gain"] / c["hit"] if c["hit"] else 0.0
        out[cid] = dict(games=c["games"], reach=c["hit"] / c["enemy_deaths"], melee_share=round(melee_share, 3),
                        factor=round(factor, 3), fang_reach=c["hit"] * factor / c["enemy_deaths"],
                        ability_only=c["ability_only"] / max(1, c["hit"]), no_basic=c["no_basic"] / max(1, c["hit"]),
                        augment_only=c["augment_only"] / max(1, c["hit"]),
                        dys_share=round(dys_share, 4), dys_games=c["dys_games"], dys_hit=c["dys_hit"], dys_all_hit=c["dys_all_hit"], dys_deaths=c["dys_deaths"])
    json.dump(out, open(os.path.join(OUT, "fang_apply.json"), "w"), indent=1)
    json.dump({str(k): {str(a): v for a, v in d.items()} for k, d in aug.items()}, open(os.path.join(OUT, "fang_aug_reach.json"), "w"))
    json.dump(PG, open(os.path.join(OUT, "fang_pergame.json"), "w"))
    print(len(out), sum(v["games"] for v in out.values()))

if __name__ == "__main__":
    main()
