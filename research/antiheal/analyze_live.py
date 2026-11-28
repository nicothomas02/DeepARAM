import os
import json, statistics, collections
runs = json.load(open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/runs_live.json"))
s = json.load(open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/sim_stats.json"))
W, END = 3.0, 18.0
def union(ts):
    tot = 0; ce = None; cs = None
    for t in sorted(ts):
        a, b = t, min(t + W, END)
        if a >= END: break
        if ce is None or a > ce:
            if ce is not None: tot += ce - cs
            cs, ce = a, b
        else: ce = max(ce, b)
    if ce is not None: tot += ce - cs
    return tot
out = {}
for name, r in runs.items():
    vals = []; alive = []
    for p in r["traces"]:
        if not isinstance(p, str): continue
        t = json.load(open(p)); ev = t["events"]
        src = t["sources"].index("Items and augments")
        per = collections.defaultdict(list)
        for e in ev:
            if e["k"] == "damage" and e.get("a", 0) > 0 and e["src"] != src: per[e["u"]].append(e["t"])
        vals.append(sum(union(per.get(u, [])) for u in range(5)) / END)
        alive.append(min(END, t["fight"]["time_alive"]))
    out[name] = dict(uptime=statistics.mean(vals), alive=statistics.mean(alive), ranged=s[name]["ranged"], name=s[name]["name"], pq=s[name]["parse_quality"])
json.dump(out, open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/live_stats.json", "w"), indent=1)
for lab, rg in (("melee", False), ("ranged", True)):
    g = [v for v in out.values() if v["ranged"] == rg and v["pq"] == "good"]
    print(lab, len(g), "uptime (enemies wounded at once, first 18 s)", round(statistics.mean(v["uptime"] for v in g), 2), "alive s", round(statistics.mean(v["alive"] for v in g), 1))
for v in sorted(out.values(), key=lambda v: -v["uptime"]): print(f'{v["name"]:13} {"R" if v["ranged"] else "M"} {v["uptime"]:.2f} x{0.7 if v["ranged"] else 1.0} = {v["uptime"]*(0.7 if v["ranged"] else 1):.2f} alive {v["alive"]:.1f} {v["pq"]}')
