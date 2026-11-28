"""Average crit chance a champion gets from augments (not items), AramHex 16.23.

expected crit = sum over crit augments of (pick share x crit the augment gives, simulator/data/augments.json stats.crit).
Anvil crit shards aren't in AramHex (no shard choice recorded), so they are left out here.
Writes augment_crit.json: champion -> [crit items held per game, expected augment crit %, games with a crit augment %,
It's Critical %]. Only champions holding >= 1 crit legendary per game on average."""
import json, os
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
P = f"{R}/data/aramhex/patches/16.23"
augs = json.load(open(f"{P}/augments.json")); items = json.load(open(f"{P}/items.json")); heroes = json.load(open(f"{P}/heroes.json"))
sim = json.load(open(f"{R}/simulator/data/augments.json")); sim = sim.get("augments", sim)
crit = {int(v["id"]): v["stats"]["crit"] for v in sim.values() if (v.get("stats") or {}).get("crit") and v.get("id")}
ch = json.load(open(f"{R}/web/public/assets/dd/16.23.1/data/en_US/champion.json"))["data"]; nm = {v["key"]: v["name"] for v in ch.values()}
dd = json.load(open(f"{R}/web/public/assets/dd/16.23.1/data/en_US/item.json"))["data"]
critItem = {int(k) % 10000 for k, v in dd.items() if v["stats"].get("FlatCritChanceMod", 0) >= 0.2 and v["gold"]["total"] >= 2000}
out = {}
for c, row in items.items():
    g = row["all"][0]
    if g < 5000: continue
    ci = sum(gi for i, (gi, _) in row["items"].items() if int(i) % 10000 in critItem) / g
    if ci < 1.0: continue
    a = augs.get(c, {}); ga = heroes[c][0]  # augment counts cover all of the champion's games (~4 per game); items cover a smaller sample
    pk = lambda i: (a.get(str(i)) or [0])[0] / ga
    out[nm.get(c, c)] = [round(ci, 2), round(100 * sum(pk(i) * crit[i] for i in crit), 1), round(100 * sum(pk(i) for i in crit), 1), round(100 * pk(1047), 1)]
out = dict(sorted(out.items(), key=lambda kv: -kv[1][1]))
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "augment_crit.json"), "w"), indent=0)
for k, v in out.items(): print(k, v)
print(len(out))
