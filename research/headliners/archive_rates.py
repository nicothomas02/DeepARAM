#!/usr/bin/env python3
"""Archive rates the headliner sims need (estimated inputs, not results).

Per player in the owner's archived lobbies (DeepARAM-PC archive/, every player, owner included only where noted):
gold earned per minute by game minute, level by minute, deaths / kills / assists per minute by champion and class,
time to first finished Legendary. Writes archive_rates.json next to this file.

    python3 research/headliners/archive_rates.py /path/to/DeepARAM-PC/archive
"""
import collections, gzip, json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")


def main(archive):
    groups = json.load(open(os.path.join(ROOT, "web", "src", "data", "item-groups.json")))
    champs = json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json")))
    champs = champs.get("champions", champs)
    role = {}
    for c in (champs.values() if isinstance(champs, dict) else champs):
        role[str(c["champion_id"])] = (c["id"], c.get("role", "?"))
    gold_min = collections.defaultdict(list)   # minute -> gold earned that minute
    level_min = collections.defaultdict(list)
    per = collections.defaultdict(lambda: collections.Counter())
    dur = []
    legendary = {int(k) for k, v in groups.items() if v.get("e") == 5 and "Boots" not in v.get("g", [])}
    leg_level = collections.defaultdict(list)   # n-th finished Legendary -> champion level then
    leg_minute = collections.defaultdict(list)
    for f in sorted(os.listdir(os.path.join(archive, "games"))):
        tp = os.path.join(archive, "timelines", f)
        if not os.path.exists(tp):
            continue
        g = json.load(gzip.open(os.path.join(archive, "games", f))); g = g.get("info", g)
        t = json.load(gzip.open(tp)); t = t.get("info", t)
        d = g["gameDuration"] / (1000 if g["gameDuration"] > 20000 else 1)
        if d < 600:
            continue
        dur.append(d)
        cid = {p["participantId"]: str(p["championId"]) for p in g["participants"]}
        for p in g["participants"]:
            s = p["stats"]
            c = per[cid[p["participantId"]]]
            c["games"] += 1; c["minutes"] += d / 60
            c["kills"] += s.get("kills", 0); c["deaths"] += s.get("deaths", 0); c["assists"] += s.get("assists", 0)
        prev = {}
        nleg = collections.Counter()
        lvl = collections.defaultdict(lambda: 3)
        for fr in t["frames"]:
            for e in fr["events"]:
                pid = e.get("participantId")
                if e["type"] == "LEVEL_UP":
                    lvl[pid] = e["level"]
                elif e["type"] == "ITEM_PURCHASED" and (e["itemId"] in legendary or e["itemId"] % 100000 in legendary):
                    nleg[pid] += 1
                    if nleg[pid] <= 6:
                        leg_level[nleg[pid]].append(lvl[pid]); leg_minute[nleg[pid]].append(e["timestamp"] / 60000)
        for i, fr in enumerate(t["frames"]):
            for pid, pf in fr["participantFrames"].items():
                tg = pf.get("totalGold", 0)
                if i > 0 and pid in prev:
                    gold_min[i].append(tg - prev[pid])
                prev[pid] = tg
                level_min[i].append(pf.get("level", 0))
    out = {"games": len(dur), "median_minutes": round(statistics.median(dur) / 60, 1),
           "gold_per_minute": {m: round(statistics.mean(v)) for m, v in sorted(gold_min.items()) if len(v) > 200},
           "level_at_minute": {m: round(statistics.median(v), 1) for m, v in sorted(level_min.items()) if len(v) > 200},
           "legendary_level": {n: round(statistics.median(v), 1) for n, v in sorted(leg_level.items())},
           "legendary_minute": {n: round(statistics.median(v), 1) for n, v in sorted(leg_minute.items())},
           "champions": {}}
    for c, v in per.items():
        if v["games"] < 5:
            continue
        m = v["minutes"]
        out["champions"][c] = {"games": v["games"], "name": role.get(c, ("?", "?"))[0], "role": role.get(c, ("?", "?"))[1],
                               "deaths_pm": round(v["deaths"] / m, 3), "kills_pm": round(v["kills"] / m, 3),
                               "takedowns_pm": round((v["kills"] + v["assists"]) / m, 3)}
    json.dump(out, open(os.path.join(HERE, "archive_rates.json"), "w"), indent=1)
    print(out["games"], out["median_minutes"], out["legendary_level"], out["legendary_minute"])


if __name__ == "__main__":
    main(sys.argv[1])
