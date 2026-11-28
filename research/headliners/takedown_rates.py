#!/usr/bin/env python3
"""Arcade (Bit Rush) and La Ilusion inputs from the archive (data, correlated not causal).

Per player in the owner's archived lobbies (all ten players): takedowns (kills + assists) and deaths per minute.
- by champion role (simulator champions.json role)
- per augment: holders' takedowns/min minus the same champion's average (augments that come with more takedowns)
Writes takedown_rates.json.

    python3 research/headliners/takedown_rates.py /path/to/DeepARAM-PC/archive
"""
import collections, gzip, json, math, os, statistics, sys
import sim_common as C


def main(archive):
    champs = {c["champion_id"]: c for c in json.load(open(os.path.join(C.SIM, "data", "champions.json")))["champions"]}
    augs = json.load(open(os.path.join(C.SIM, "data", "augments.json")))["augments"]
    aug_name = {v["id"]: v["name"] for v in augs.values() if v.get("id")}
    rows = []
    for f in sorted(os.listdir(os.path.join(archive, "games"))):
        g = json.load(gzip.open(os.path.join(archive, "games", f))); g = g.get("info", g)
        d = g["gameDuration"] / (1000 if g["gameDuration"] > 20000 else 1) / 60
        if d < 10:
            continue
        for p in g["participants"]:
            s = p["stats"]
            a = [s.get(f"playerAugment{i}") for i in range(1, 7)]
            rows.append({"c": p["championId"], "td": (s["kills"] + s["assists"]) / d, "de": s["deaths"] / d,
                         "augs": [x for x in a if x], "patch": ".".join(g["gameVersion"].split(".")[:2])})
    by_c = collections.defaultdict(list)
    for r in rows:
        by_c[r["c"]].append(r)
    mean_c = {c: (statistics.mean(x["td"] for x in v), statistics.mean(x["de"] for x in v)) for c, v in by_c.items()}
    role = collections.defaultdict(list)
    for r in rows:
        role[champs.get(r["c"], {}).get("role", "?")].append(r)
    out = {"players": len(rows), "roles": {}, "augments": [], "champions": {}}
    for k, v in sorted(role.items(), key=lambda kv: -statistics.mean(x["td"] for x in kv[1])):
        out["roles"][k] = {"n": len(v), "takedowns_pm": round(statistics.mean(x["td"] for x in v), 3),
                           "deaths_pm": round(statistics.mean(x["de"] for x in v), 3)}
    for c, (td, de) in mean_c.items():
        if len(by_c[c]) >= 20 and c in champs:
            out["champions"][champs[c]["id"]] = {"n": len(by_c[c]), "takedowns_pm": round(td, 3), "deaths_pm": round(de, 3), "role": champs[c].get("role")}
    held = collections.defaultdict(list)
    for r in rows:
        for a in set(r["augs"]):
            held[a].append((r["td"] - mean_c[r["c"]][0], r["de"] - mean_c[r["c"]][1]))
    for a, v in held.items():
        if len(v) < 40:
            continue
        dt = [x[0] for x in v]
        m, se = statistics.mean(dt), statistics.pstdev(dt) / math.sqrt(len(dt))
        out["augments"].append({"id": a, "name": aug_name.get(a, str(a)), "n": len(v), "takedowns_pm_vs_champ": round(m, 3),
                                "z": round(m / se, 2) if se else None, "deaths_pm_vs_champ": round(statistics.mean(x[1] for x in v), 3)})
    out["augments"].sort(key=lambda x: -(x["z"] or 0))
    json.dump(out, open(os.path.join(C.HERE, "takedown_rates.json"), "w"), indent=1)
    print(out["players"], json.dumps(out["roles"]))
    for x in out["augments"][:15] + out["augments"][-5:]:
        print(x)
    for n in ["Sonata", "Spirit Bomb", "Tank Engine", "Circle of Death"]:
        print([x for x in out["augments"] if x["name"] == n])


if __name__ == "__main__":
    main(sys.argv[1])
