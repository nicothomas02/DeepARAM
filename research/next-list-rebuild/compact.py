import gzip, json, os, sys
A = sys.argv[1]; out = gzip.open(sys.argv[2], "wt")
for f in sorted(os.listdir(f"{A}/games")):
    try: g = json.load(gzip.open(f"{A}/games/{f}")); t = json.load(gzip.open(f"{A}/timelines/{f}"))
    except Exception: continue
    items = {}
    for fr in t.get("frames", []):
        for e in fr.get("events", []):
            if e.get("type") == "ITEM_PURCHASED": items.setdefault(e["participantId"], []).append([e["timestamp"] / 1000, "purchased", e["itemId"]])
    out.write(json.dumps({"game": g["gameId"], "duration": g.get("gameDuration"), "players": [
        {"champ": p["championId"], "win": bool(p["stats"]["win"]), "items": items.get(p["participantId"], [])} for p in g["participants"]]}) + "\n")
