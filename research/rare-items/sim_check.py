"""Simulator check for the rare items rare.py flags: the site card's build with the rare item in place of the card
item it would replace, against the card build, turned into expected win-rate points by the shared calibration
(simulator/tools/calibration.py predict). No augments, as the card. 400 trials, seed 7 (calibration's settings).

    python3 sim_check.py rare-items.json [min gap] > sim-check.txt
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(R, 'simulator', 'tools'))
import calibration as cal
items = json.load(open(os.path.join(R, 'simulator', 'data', 'items.json')))['items']
key = {v['id'] % 10000: k for k, v in items.items() if v.get('id')}
champs = {c['id'].lower(): c for c in json.load(open(os.path.join(R, 'simulator', 'data', 'champions.json')))['champions']}
data = json.load(open(sys.argv[1]))['champions']; MIN = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
extra = sys.argv[3:] if len(sys.argv) > 3 else []
jobs = []
for a, v in data.items():
    c = champs.get(a)
    if not c: continue
    path = v['card_ids']
    for r in v['rare']:
        if r['gap'] < MIN or r['z'] < 2: continue
        jobs.append((a, c, path, r))
def run(job):
    a, c, path, r = job
    if r['id'] not in key or any(i not in key for i in path): return (a, r, None, 'not modeled')
    base = [key[i] for i in path]; swap = [key[r['id']] if i == r['rep_id'] else key[i] for i in path]
    w = cal.sim(c['id'], swap, [], 400, extra); o = cal.sim(c['id'], base, [], 400, extra)
    if not w or not o: return (a, r, None, 'sim error')
    return (a, r, cal.predict(c['id'], c['role'], w, o), '')
with ThreadPoolExecutor(8) as ex:
    for a, r, p, note in ex.map(run, jobs):
        print(f"{a:<9} {r['item']:<26} for {r['replaces']:<26} real gap {r['gap']:+.1f} (z {r['z']})  sim {('%+.1f' % p) if p is not None else note}")
