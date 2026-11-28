# Real-game check from the archive (all ten players of 1,268 games): for every enemy death, which champions
# appear in the victim's damage recap, with which damage type, and how many separate damage entries.
import json, gzip, glob, collections, os
A = os.environ.get("AH_ARCHIVE", "archive")
st = collections.defaultdict(lambda: collections.Counter()); PG = collections.defaultdict(list)
for g in sorted(glob.glob(A + "/games/*.json.gz")):
    gid = os.path.basename(g).split(".")[0]
    t = A + f"/timelines/{gid}.json.gz"
    if not os.path.exists(t): continue
    d = json.load(gzip.open(g)); tl = json.load(gzip.open(t))
    parts = {p["participantId"]: p for p in d["participants"]}
    team = {pid: p["teamId"] for pid, p in parts.items()}
    champ = {pid: p["championId"] for pid, p in parts.items()}
    dur = d.get("gameDuration", 0)
    dur = dur / 1000 if dur > 10000 else dur
    deaths = collections.Counter(); wdeaths = collections.Counter()
    hpm = {pid: p["stats"].get("totalHeal",0)/max(1,dur/60) for pid,p in parts.items()}
    rec = collections.defaultdict(collections.Counter)
    for f in tl.get("info", tl)["frames"]:
        for e in f["events"]:
            if e["type"] != "CHAMPION_KILL": continue
            v = e["victimId"]; vt = team.get(v)
            if vt is None: continue
            deaths[vt] += 1; wdeaths[vt] += hpm[v]
            seen = collections.defaultdict(lambda: [0, 0, 0, 0])
            for x in e.get("victimDamageReceived", []):
                pid = x.get("participantId")
                if pid not in team or team[pid] == vt or x.get("type") != "OTHER": continue
                s = seen[pid]; s[0] += 1
                if x.get("magicDamage", 0) > 0: s[1] = 1
                if x.get("physicalDamage", 0) > 0: s[2] = 1
                if x.get("basic"): s[3] += 1
            for pid, s in seen.items():
                r = rec[pid]; r["hit"] += 1; r["whit"] += hpm[v]; r["wmagic"] += hpm[v]*s[1]; r["wphys"] += hpm[v]*s[2]; r["entries"] += s[0]; r["magic"] += s[1]; r["phys"] += s[2]; r["basic"] += s[3]
    for pid, p in parts.items():
        enemy_deaths = sum(n for tt, n in deaths.items() if tt != team[pid])
        if enemy_deaths < 5: continue
        c = st[champ[pid]]; r = rec[pid]
        c["games"] += 1; PG[champ[pid]].append((r["whit"], sum(n for tt, n in wdeaths.items() if tt != team[pid]), r["hit"], enemy_deaths, r["wmagic"], r["wphys"])); c["enemy_deaths"] += enemy_deaths; c["wdeaths"] += sum(n for tt, n in wdeaths.items() if tt != team[pid])
        for k in ("hit", "entries", "magic", "phys", "basic", "whit", "wmagic", "wphys"): c[k] += r[k]
        s = p["stats"]
        c["dmg"] += s["totalDamageDealtToChampions"]; c["mdmg"] += s["magicDamageDealtToChampions"]; c["pdmg"] += s["physicalDamageDealtToChampions"]
        c["cc"] += s.get("timeCCingOthers", 0); c["dur"] += dur
out = {}
for cid, c in st.items():
    if c["games"] < 1: continue
    out[cid] = {"games": c["games"], "reach": c["hit"] / c["enemy_deaths"], "reach_magic": c["magic"] / c["enemy_deaths"],
                "reach_phys": c["phys"] / c["enemy_deaths"], "entries_per_hit": c["entries"] / max(1, c["hit"]),
                "heal_reach": c["whit"]/max(1,c["wdeaths"]), "heal_reach_magic": c["wmagic"]/max(1,c["wdeaths"]), "heal_reach_phys": c["wphys"]/max(1,c["wdeaths"]), "magic_share": c["mdmg"] / max(1, c["dmg"]), "phys_share": c["pdmg"] / max(1, c["dmg"])}
json.dump(out, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/real.json", "w"), indent=1)
print(len(out), sum(v["games"] for v in out.values()))

json.dump(PG, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/real_pergame.json","w"))
