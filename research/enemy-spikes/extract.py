"""Enemy spikes + duo study, step 1 (private; never public): one compact record per player-game from the owner archive
(DeepARAM-PC archive/games + timelines, all ten players). Per minute: level, damage to champions (physical, magic, true),
damage taken (physical, magic, true), armor, MR, max health. Deaths / takedowns with times, item events, augments (time =
pick level reached, as export_timelines_compact.py), and who the owner and his regular partners are (rank by games
together; puuids are not written out).

  python3 extract.py <archive dir> <owner puuid> <out.json.gz>
"""
import collections, glob, gzip, json, os, sys

A, ME, OUT = sys.argv[1:4]
PICK_LEVELS = (1, 7, 11, 15, 15, 15)
games = []
mates = collections.Counter()
for gp in sorted(glob.glob(os.path.join(A, "games", "*.json.gz"))):
    g = json.load(gzip.open(gp))
    tp = os.path.join(A, "timelines", f"{g['gameId']}.json.gz")
    if g.get("gameMode") != "KIWI" or not os.path.exists(tp):
        continue
    ids = {x["participantId"]: x["player"].get("puuid") for x in g["participantIdentities"]}
    me = next((k for k, v in ids.items() if v == ME), None)
    if me is None:
        continue
    team = {p["participantId"]: p["teamId"] for p in g["participants"]}
    for k, v in ids.items():
        if k != me and team[k] == team[me]:
            mates[v] += 1
    games.append((gp, tp, g, ids, me))
rank = {pu: i + 1 for i, (pu, n) in enumerate(mates.most_common()) if n >= 50}
print("games", len(games), "partners with 50+ games", [(i, n) for pu, i in rank.items() for p2, n in mates.items() if p2 == pu], file=sys.stderr)

out = gzip.open(OUT, "wt", encoding="utf-8")
for gp, tp, g, ids, me in games:
    t = json.load(gzip.open(tp))
    dur = g.get("gameDuration") or 0
    dur = dur / 1000 if dur > 10000 else dur
    lvl_t, items, deaths, tks = {}, collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(list)
    for fr in t["frames"]:
        for e in fr.get("events") or []:
            ty, pid, ts = e["type"], e.get("participantId"), e["timestamp"] / 1000
            if ty == "LEVEL_UP":
                lvl_t.setdefault((pid, e["level"]), ts)
            elif ty in ("ITEM_PURCHASED", "ITEM_SOLD", "ITEM_DESTROYED"):
                items[pid].append([round(ts, 1), ty.split("_")[1][0], e["itemId"]])
            elif ty == "ITEM_UNDO":
                items[pid].append([round(ts, 1), "u", e.get("beforeId") or 0, e.get("afterId") or 0])
            elif ty == "CHAMPION_KILL":
                deaths[e.get("victimId")].append(round(ts, 1))
                for k in {e.get("killerId")} | set(e.get("assistingParticipantIds") or []):
                    tks[k].append(round(ts, 1))
    players = []
    for p in g["participants"]:
        pid, s = p["participantId"], p["stats"]
        fr = []
        for f in t["frames"]:
            pf = f["participantFrames"].get(str(pid)) or {}
            ds, cs = pf.get("damageStats") or {}, pf.get("championStats") or {}
            fr.append([pf.get("level"), ds.get("physicalDamageDoneToChampions"), ds.get("magicDamageDoneToChampions"),
                       ds.get("trueDamageDoneToChampions"), ds.get("physicalDamageTaken"), ds.get("magicDamageTaken"),
                       ds.get("trueDamageTaken"), cs.get("armor"), cs.get("magicResist"), cs.get("healthMax"),
                       pf.get("totalGold")])
        augs = [s.get(f"playerAugment{i}") for i in range(1, 7)]
        players.append({"pid": pid, "champ": p["championId"], "team": p["teamId"], "win": s.get("win") in (True, "Win"),
                        "who": "me" if pid == me else ("p%d" % rank[ids[pid]] if ids[pid] in rank and p["teamId"] == next(q["teamId"] for q in g["participants"] if q["participantId"] == me) else ""),
                        "augs": [[a, 0.0 if PICK_LEVELS[i] == 1 else lvl_t.get((pid, PICK_LEVELS[i]))] for i, a in enumerate(augs) if a],
                        "items": items.get(pid, []), "deaths": deaths.get(pid, []), "tk": tks.get(pid, []), "f": fr,
                        "heal": s.get("totalHeal"), "shield": s.get("totalDamageShieldedOnTeammates"), "dmg": s.get("totalDamageDealtToChampions")})
    out.write(json.dumps({"game": g["gameId"], "patch": ".".join(g.get("gameVersion", "").split(".")[:2]), "dur": dur, "players": players}) + "\n")
out.close()
