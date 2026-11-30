# Anti-heal and Serpent's Fang rankings from real archive games (reach of dying enemies); simulator uptime kept as a side column.
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
os.chdir(os.environ.get("AH_WORK", "/tmp/antiheal"))
import json, statistics, random, collections
s = json.load(open("sim_stats.json")); r = json.load(open("real.json")); PG = json.load(open("real_pergame.json"))
H = json.load(open(ROOT + "/data/aramhex/patches/16.23/items.json"))
MIN_GAMES = 40
GW = {3165: "Morellonomicon", 3033: "Mortal Reminder", 6609: "Chempunk Chainsword", 3075: "Thornmail", 3011: "Chemtech Putrifier"}
def buys(cid):
    h = H.get(str(cid))
    if not h: return collections.Counter(), 0
    c = collections.Counter()
    for k, v in h["items"].items():
        k = int(k); k = k % 10000 if k >= 100000 else k
        c[k] += v[0]
    return c, h["all"][0]
def pct(vals):
    o = sorted(vals.items(), key=lambda kv: kv[1]); n = len(o); out = {}; i = 0
    while i < n:
        j = i
        while j + 1 < n and o[j + 1][1] == o[i][1]: j += 1
        for k in range(i, j + 1): out[o[k][0]] = 100 * ((i + j) / 2) / (n - 1)
        i = j + 1
    return out
champ = {str(v["champion_id"]): dict(v, id=k) for k, v in s.items()}
keys = [cid for cid, x in r.items() if x["games"] >= MIN_GAMES and cid in champ]
low = sorted(champ[cid]["name"] for cid in champ if cid not in keys)
# Shield Reaver 35% ranged vs 50% melee (item bin). fang_apply.py counts the form each hit was dealt in (Gnar,
# Jayce, Nidalee, Elise forms, Kayle ranged from 6, Draw Your Sword); without it, the base attack type is used.
FA = json.load(open("fang_apply.json")) if os.path.exists("fang_apply.json") else {}
fac = {cid: FA[cid]["factor"] if cid in FA else (0.7 if champ[cid]["ranged"] else 1.0) for cid in keys}
reach = {cid: r[cid]["reach"] for cid in keys}
ah = pct(reach); fg = pct({cid: reach[cid] * fac[cid] for cid in keys})
sd_ah = collections.defaultdict(list); sd_fg = collections.defaultdict(list)
for rep in range(300):
    rnd = random.Random(rep); b = {}
    for cid in keys:
        L = PG[cid]; L = [L[rnd.randrange(len(L))] for _ in L]
        b[cid] = sum(g[2] for g in L) / sum(g[3] for g in L)
    p1 = pct(b); p2 = pct({cid: b[cid] * fac[cid] for cid in keys})
    for cid in keys: sd_ah[cid].append(p1[cid]); sd_fg[cid].append(p2[cid])
rows = []
for cid in keys:
    v = champ[cid]; x = r[cid]; c, n = buys(cid)
    gwb = {name: c.get(i, 0) / n for i, name in GW.items()} if n else {}
    item = max(gwb, key=gwb.get) if gwb and max(gwb.values()) > 0 else None
    rows.append(dict(name=v["name"], id=v["id"], champion_id=int(cid), role=v["role"], ranged=v["ranged"], games=x["games"],
        reach=round(x["reach"], 3), hits_per_death=round(x["entries_per_hit"], 1),
        phys_share=round(x["phys_share"], 2), magic_share=round(x["magic_share"], 2),
        antiheal=round(ah[cid]), antiheal_sd=round(statistics.pstdev(sd_ah[cid]), 1),
        fang=round(fg[cid]), fang_sd=round(statistics.pstdev(sd_fg[cid]), 1), fang_factor=round(fac[cid], 3),
        melee_share=FA[cid]["melee_share"] if cid in FA else None, ability_only=round(FA[cid]["ability_only"], 2) if cid in FA else None,
        item=item, item_buy=round(gwb.get(item, 0), 3) if item else 0, fang_buy=round(c.get(6695, 0) / n, 3) if n else 0,
        sim_uptime=round(v["any"]["team"], 2) if v["parse_quality"] == "good" else None, sim_touched=round(v["any"]["touched"], 1),
        hit_distance=round(v["dist"]) if v["dist"] else None))
rows.sort(key=lambda x: -x["antiheal"])
json.dump({"rows": rows, "low_data": low, "min_games": MIN_GAMES}, open("rankings2.json", "w"), indent=1)
print(len(rows), len(low), statistics.mean(x["antiheal_sd"] for x in rows), statistics.mean(x["fang_sd"] for x in rows))
# sim vs real agreement
def rank(v):
    o=sorted(range(len(v)),key=lambda i:v[i]); rk=[0]*len(v)
    for i,j in enumerate(o): rk[j]=i
    return rk
q=[x for x in rows if x["sim_uptime"] is not None]
print("sim-real rho", round(statistics.correlation(rank([x["sim_uptime"] for x in q]), rank([x["reach"] for x in q])),2), len(q))
print("touched-real rho", round(statistics.correlation(rank([x["sim_touched"] for x in rows]), rank([x["reach"] for x in rows])),2))
# Serpent's Fang among AD champions only (at least half their damage physical): percentile within that group
ad = sorted([x for x in rows if x["phys_share"] >= 0.5], key=lambda x: x["fang"])
for i, x in enumerate(ad): x["fang_ad"] = round(100 * i / (len(ad) - 1))
json.dump({"rows": rows, "low_data": low, "min_games": MIN_GAMES}, open("rankings2.json", "w"), indent=1)
