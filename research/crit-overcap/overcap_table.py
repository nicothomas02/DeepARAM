"""Crit past 100%: keep the crit item or swap it? (Nico 2026-11-28: "allow overcapping if it's worth it, not strictly
against it if passive and stats are better".) For each crit build's path (overlay dump: champion, path legendaries,
non-crit later options), simulator mean DPS of the full path with It's Critical (+50% crit, the biggest crit augment)
vs the same path with that crit item swapped for each non-crit option. Writes web/src/data/crit-overcap.json:
champion -> crit item -> [best non-crit swap, its DPS gain %]; the engine's crit cap swaps only on a gain.
Estimated: kit math, no positioning; mean DPS, so only same-role swaps (all here are damage items).
    python3 research/crit-overcap/overcap_table.py DUMP.json    (DUMP from the overlay, see README)
"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIM = os.path.join(ROOT, "simulator")
d = json.load(open(os.path.join(SIM, "data/items.json"))); d = d.get("items", d)
key = {v["id"]: k for k, v in d.items()}
dump = json.load(open(sys.argv[1]))
def dps(champ, ids):
    ks = [key.get(i) for i in ids]
    if None in ks: return None
    r = subprocess.run(["./mayhem_sim", "--champ", champ, "--items", ",".join(ks), "--augs", "its_critical", "--trials", "300",
                        "--seed", "1", "--threads", "2", "--json"], capture_output=True, text=True, cwd=SIM)
    try: return json.loads(r.stdout)["builds"][0]["summary"]
    except Exception: return None
jobs = {}
for b in dump.values():
    p = b["path"]
    jobs[(b["champ"], tuple(p))] = None
    for c in b["crit"]:
        for alt in b["cands"]:
            jobs[(b["champ"], tuple(alt if i == c else i for i in p))] = None
with ThreadPoolExecutor(8) as ex:
    for k, v in zip(jobs, ex.map(lambda k: dps(k[0], list(k[1])), jobs)): jobs[k] = v
out = {}
# A swap must gain mean DPS AND keep burst (the simulator's short-fight DPS) and time alive within 1% (Nico 2026-11-28:
# items count for more than damage per second). Range and move speed aren't valued: the simulator has no kiting.
TOL = -1.0
MIN_GAIN = 2.0  # below this the swap is within simulator noise, and the crit item's unvalued range or speed can outweigh it
pct = lambda a, b, k: 100 * (b[k] / a[k] - 1) if a.get(k) else 0.0
for name, b in dump.items():
    p, champ = b["path"], b["champ"]
    keep = jobs[(champ, tuple(p))]
    if not keep: continue
    ck = champ.lower()
    for c in b["crit"]:
        if c in out.get(ck, {}): continue
        res = [(jobs[(champ, tuple(alt if i == c else i for i in p))], alt) for alt in b["cands"]]
        res = [(v, a) for v, a in res if v]
        if not res: continue
        ok = [(pct(keep, v, "mean_dps"), a) for v, a in res if pct(keep, v, "dps_short_fight") >= TOL and pct(keep, v, "time_alive") >= TOL]
        best = max(ok) if ok else None
        if best and best[0] >= MIN_GAIN: out.setdefault(ck, {})[str(c)] = [best[1], round(best[0], 1)]
        else:  # no swap gains without losing burst or time alive: overcap stays (largest DPS gain shown, capped at 0)
            g, a = max((pct(keep, v, "mean_dps"), a) for v, a in res)
            out.setdefault(ck, {})[str(c)] = [a, round(min(g, 0.0), 1)]
json.dump({"about": "Crit item at overcap (It's Critical, +50% crit) vs its best non-crit swap that keeps burst (short-fight DPS) and time "
           "alive within 1%: [swap item, simulator mean DPS gain %, under 2 = keep]. Estimated; research/crit-overcap/overcap_table.py.", "champions": out},
          open(os.path.join(ROOT, "web/src/data/crit-overcap.json"), "w"), separators=(",", ":"))
n = sum(len(v) for v in out.values()); keepn = sum(g <= 0 for v in out.values() for _, g in v.values())
print(len(out), "champions,", n, "crit items;", keepn, "keep their crit item at overcap")
