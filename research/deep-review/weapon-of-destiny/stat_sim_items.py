"""Each champion's Weapon of Destiny item choices ranked by stat_sim.py's per-stat gains (draft for Nico).

Candidates: Legendary items the champion builds in 300+ AramHex games that Weapon of Destiny can upgrade. An
item's score = the average simulator gain of its upgradeable stats (the augment splits its gold equally), so it
ranks items by what their Destiny stats do for that champion, not by win rate.

    python3 stat_sim_items.py stat_sim_T10_N4.json [--site web/src/data/destiny-stat-sim.json] > stat_sim_items.txt
Site data (Nico chose 2026-11-29: a "Simulated pick" column on the Tier List's Weapon of Destiny By champion view,
order unchanged): {"patch", "champions": {champion id: best item id}}.
"""
import json, os, sys, statistics as st
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
D = os.path.dirname(os.path.abspath(__file__))
sim = json.load(open(os.path.join(D, sys.argv[1])))["champions"]
latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
gen = json.load(open(os.path.join(R, "data/aramhex/patches", latest, "items.json")))
des = json.load(open(os.path.join(R, "data/aramhex/patches", latest, "destiny.json")))
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
ids = {int(v): k for k, v in json.load(open(os.path.join(R, "web/src/data/champion-ids.json"))).items()}
it = json.load(open(os.path.join(R, "simulator/data/items.json")))["items"]
name = {v["id"]: v["name"] for v in it.values() if isinstance(v.get("id"), int)}
moved = 0
site = {}
for c, v in sorted(sim.items(), key=lambda kv: ids.get(int(kv[0]), "")):
    cand = [(st.mean(v["gains"][s] for s in wod[i]["per_takedown"]), int(i)) for i, (g, _) in gen.get(c, {"items": {}})["items"].items()
            if i in wod and g >= 300]
    if len(cand) < 2: continue
    cand.sort(reverse=True)
    real = max(des.get(c, {"items": {}})["items"].items(), key=lambda kv: kv[1][0], default=(None, None))[0]
    top = cand[0][1]
    site[c] = top
    if real and int(real) != top: moved += 1
    print(f"{ids.get(int(c), c):13s} ({v['kind']}): " + ", ".join(f"{name.get(i, i)} {100 * x:+.1f}" for x, i in cand[:4])
          + (f"   | players' usual Weapon: {name.get(int(real), real)}" if real else ""))
if "--site" in sys.argv:
    path = os.path.join(R, sys.argv[sys.argv.index("--site") + 1])
    json.dump({"patch": latest, "note": "research/deep-review/weapon-of-destiny/stat_sim_items.py (simulator, estimated)",
               "champions": dict(sorted(site.items(), key=lambda kv: int(kv[0])))}, open(path, "w"), indent=1)
    open(path, "a").write("\n")
print(f"\nChampions whose top pick differs from players' most-used Weapon of Destiny item: {moved}")
