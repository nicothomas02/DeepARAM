"""Archive -> players.json / teams.json for the replay harnesses (game, champion_id, win, augments, items_in_order)."""
import gzip, json, os, sys
A = sys.argv[1]; P = []; T = []
for f in sorted(os.listdir(f"{A}/games")):
    try:
        g = json.load(gzip.open(f"{A}/games/{f}")); t = json.load(gzip.open(f"{A}/timelines/{f}"))
    except Exception: continue
    if (g.get("gameDuration") or 0) < 300: continue
    buys = {}
    for fr in t.get("frames", []):
        for e in fr.get("events", []):
            if e.get("type") == "ITEM_PURCHASED": buys.setdefault(e["participantId"], []).append(e["itemId"])
            elif e.get("type") == "ITEM_UNDO" and buys.get(e["participantId"]) and buys[e["participantId"]][-1] == e.get("beforeId"):
                buys[e["participantId"]].pop()
    gid = g["gameId"]; teams = {}
    for p in g["participants"]:
        s = p["stats"]; pid = p["participantId"]
        seen = []
        for i in buys.get(pid, []):
            if i not in seen: seen.append(i)
        P.append({"game": gid, "champion_id": p["championId"], "win": bool(s["win"]),
                  "augments": [s.get(f"playerAugment{i}") for i in range(1, 7) if s.get(f"playerAugment{i}")], "items_in_order": seen})
        teams.setdefault(p["teamId"], {"game": gid, "champions": [], "win": bool(s["win"])})["champions"].append(p["championId"])
    T += list(teams.values())
json.dump(P, open(sys.argv[2], "w")); json.dump(T, open(sys.argv[3], "w"))
print(len(P), len(T))
