# Within-champion reach lift of each item / augment: does owning it go with reaching more dying enemies?
import json, gzip, glob, collections, os, statistics, math, random
A = os.environ.get("AH_ARCHIVE", "archive")
recs = []
for g in sorted(glob.glob(A + "/games/*.json.gz")):
    gid = os.path.basename(g).split(".")[0]; t = A + f"/timelines/{gid}.json.gz"
    if not os.path.exists(t): continue
    d = json.load(gzip.open(g)); tl = json.load(gzip.open(t))
    parts = {p["participantId"]: p for p in d["participants"]}; team = {k: p["teamId"] for k, p in parts.items()}
    deaths = collections.Counter(); hit = collections.Counter()
    for f in tl.get("info", tl)["frames"]:
        for e in f["events"]:
            if e["type"] != "CHAMPION_KILL": continue
            v = e["victimId"]; vt = team.get(v)
            if vt is None: continue
            deaths[vt] += 1
            for pid in {x.get("participantId") for x in e.get("victimDamageReceived", []) if x.get("type") == "OTHER"}:
                if pid in team and team[pid] != vt: hit[pid] += 1
    for pid, p in parts.items():
        ed = sum(n for tt, n in deaths.items() if tt != team[pid])
        if ed < 5: continue
        s = p["stats"]
        items = set()
        for i in range(7):
            it = s.get(f"item{i}", 0)
            if it >= 100000: it %= 10000
            if it: items.add(it)
        augs = {s.get(f"playerAugment{i}", 0) for i in range(1, 7)} - {0}
        recs.append((p["championId"], hit[pid], ed, items, augs, gid))
json.dump([(c, h, e, sorted(i), sorted(a), g) for c, h, e, i, a, g in recs], open(os.environ.get("AH_WORK", "/tmp/antiheal") + "/recs.json", "w"))
print(len(recs))
