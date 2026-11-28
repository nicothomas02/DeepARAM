#!/usr/bin/env python3
"""When players first get back to the shop, and how much gold they hold then (archive data).

In ARAM the shop only opens on death (or on the spawn platform). Per player: time of the first death and total
gold earned by then (frame totalGold, interpolated), starting gold included. Used by the Space Groove (+1,000 gold)
check: whether a start finishes its first Legendary at the first shop visit. Writes first_shop.json.

    python3 research/headliners/first_shop.py /path/to/DeepARAM-PC/archive
"""
import gzip, json, os, statistics, sys
import sim_common as C


def main(archive):
    out = []
    for f in sorted(os.listdir(os.path.join(archive, "timelines"))):
        t = json.load(gzip.open(os.path.join(archive, "timelines", f))); t = t.get("info", t)
        fr = t["frames"]
        first = {}
        for x in fr:
            for e in x["events"]:
                if e["type"] == "CHAMPION_KILL" and e.get("victimId") and e["victimId"] not in first:
                    first[e["victimId"]] = e["timestamp"] / 1000
        for pid, ts in first.items():
            m = int(ts // 60)
            if m + 1 >= len(fr):
                continue
            a = fr[m]["participantFrames"][str(pid)]["totalGold"]; b = fr[m + 1]["participantFrames"][str(pid)]["totalGold"]
            g0 = fr[0]["participantFrames"][str(pid)]["totalGold"]
            out.append({"t": ts, "gold": a + (b - a) * (ts / 60 - m), "g0": g0})
    ts = sorted(x["t"] for x in out)
    q = lambda v, p: v[int(p * (len(v) - 1))]
    res = {"players": len(out), "first_death_s": {p: round(q(ts, p)) for p in (0.1, 0.25, 0.5, 0.75, 0.9)},
           "gold_frame0": statistics.median(x["g0"] for x in out),
           "gold_at_first_death": {p: round(q(sorted(x["gold"] for x in out), p)) for p in (0.1, 0.25, 0.5, 0.75, 0.9)},
           # share of players whose gold at the first death covers a first item, by cost and start (Space Groove check)
           "first_item_at_first_shop": {}}
    gold = [x["gold"] for x in out]
    frac = lambda f: round(sum(1 for x in gold if f(x)) / len(gold), 3)
    for cost in (2500, 2900, 3000, 3100, 3300, 3500):
        res["first_item_at_first_shop"][cost] = {
            "path_start": frac(lambda x: x >= cost), "guardian_start": frac(lambda x: x - 950 >= cost),
            "space_groove_path_start": frac(lambda x: x + 1000 >= cost), "space_groove_guardian_kept": frac(lambda x: x + 50 >= cost),
            "space_groove_guardian_sold": frac(lambda x: x + 715 >= cost)}
    json.dump(res, open(os.path.join(C.HERE, "first_shop.json"), "w"))
    print(res)


if __name__ == "__main__":
    main(sys.argv[1])
