"""Enemy spikes, step 3: the same matched difference-in-differences as spikes.py on its rows, with other spike
definitions. 'items:N@S' = N+ enemy legendaries dealing X finished in the last S seconds (vs none; needs SPIKE >= S when
spikes.py ran), 'threat' = the enemy team's X damage to champions per minute over the last 3 minutes, over the archive's
median at that minute: top third vs bottom third (not visible in game: the ceiling of what a perfect trigger could get).

  python3 variants.py spikes-rows.json.gz out.json
"""
import collections, gzip, json, random, statistics as st, sys
sys.path.insert(0, __file__.rsplit("/", 1)[0])
rows = json.load(gzip.open(sys.argv[1], "rt"))
med = collections.defaultdict(list)
for d in rows:
    for X in ("physical", "magic"): med[(X, int(d["t"]))].append(d["foe_" + X])
med = {k: st.median(v) or 1 for k, v in med.items()}
for d in rows:
    for X in ("physical", "magic"): d["thr_" + X] = d["foe_" + X] / med[(X, int(d["t"]))]
cut = {X: sorted(d["thr_" + X] for d in rows) for X in ("physical", "magic")}
cut = {X: (v[len(v) // 3], v[2 * len(v) // 3]) for X, v in cut.items()}
# enemy X-damage legendaries held now over the archive's median at that minute (visible in game: Live Client Data items)
hm = collections.defaultdict(list)
for d in rows:
    for X in ("physical", "magic"): hm[(X, int(d["t"]))].append(d["held_" + X])
hm = {k: max(1, st.median(v)) for k, v in hm.items()}
for d in rows:
    for X in ("physical", "magic"): d["hrel_" + X] = d["held_" + X] / hm[(X, int(d["t"]))]
hcut = {X: sorted(d["hrel_" + X] for d in rows) for X in ("physical", "magic")}
hcut = {X: (v[len(v) // 3], v[2 * len(v) // 3]) for X, v in hcut.items()}
print("held cuts", hcut)

def boot(a, b, n=1000, seed=7):
    rnd = random.Random(seed)
    def grp(v):
        by = collections.defaultdict(list)
        for g, x in v: by[g].append(x)
        return by
    A, B = grp(a), grp(b); ga, gb = list(A), list(B)
    mean = lambda by, gs: st.mean([x for g in gs for x in by[g]])
    res = sorted(mean(A, [rnd.choice(ga) for _ in ga]) - mean(B, [rnd.choice(gb) for _ in gb]) for _ in range(n))
    return [round(st.mean(x for _, x in a) - st.mean(x for _, x in b), 3), round(res[25], 3), round(res[975], 3)]

def effects(X, pred, key):
    pool = collections.defaultdict(list)
    for d in rows:
        c = pred(d)
        if c is not None: pool[(d["cls"], d["slot"], c)].append(d)
    out = {True: [], False: []}
    for (cls, s, c), ds in pool.items():
        tr = [d for d in ds if d["def"] == X]; ot = [d for d in ds if d["def"] != X]
        for d in tr:
            if d.get(key) is None: continue
            m = [o[key] for o in ot if o["game"] != d["game"] and abs(o["t"] - d["t"]) <= 1 and abs(o["lead"] - d["lead"]) <= 1500 and o.get(key) is not None
                 and min(2, o["deaths0"]) == min(2, d["deaths0"])]
            if len(m) >= 3: out[c].append((d["game"], d[key] - st.mean(m)))
    return out

defs = {}
for X in ("physical", "magic"):
    defs[f"{X}:items2@180"] = (X, lambda d, X=X: True if d["spike_" + X] >= 2 else False if d["spike_" + X] == 0 else None)
    defs[f"{X}:held"] = (X, lambda d, X=X: True if d["hrel_" + X] >= hcut[X][1] else False if d["hrel_" + X] <= hcut[X][0] else None)
    defs[f"{X}:threat"] = (X, lambda d, X=X: True if d["thr_" + X] >= cut[X][1] else False if d["thr_" + X] <= cut[X][0] else None)
rep = {}
for name, (X, pred) in defs.items():
    r = {}
    for key in (f"taken_{X}", f"share_{X}", "deaths", "dlead", f"taken0_{X}", f"share0_{X}", "deaths0", "dlead0"):
        e = effects(X, pred, key)
        if len(e[True]) < 20 or len(e[False]) < 20: continue
        r[key] = {"n": [len(e[True]), len(e[False])], "on": round(st.mean(x for _, x in e[True]), 3), "off": round(st.mean(x for _, x in e[False]), 3), "did": boot(e[True], e[False])}
    rep[name] = r
    for k, v in r.items(): print(name, k, v)
json.dump(rep, open(sys.argv[2], "w"), indent=1)
