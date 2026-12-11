"""Simulator check for the enemy-answer items (circumstances.py screen, slot_swaps_rare.py 'conditional' and 'kept_old'):
the card build with the item in place of the card item, against the card build, vs usual enemies and vs the team the
item answers (five mages / five marksmen / five tanks), in calibrated win-rate points (calibration.predict). 400 trials.

    python3 cond_sim.py <slot-swaps-rare-log.json> <rare-items-all-judged.json> > cond-sim.txt
"""
import json, os, sys, glob
from concurrent.futures import ThreadPoolExecutor
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(R, 'simulator', 'tools'))
import calibration as cal
items = json.load(open(os.path.join(R, 'simulator', 'data', 'items.json')))['items']
key = {v['id'] % 10000: k for k, v in items.items() if v.get('id')}
champs = {c['id'].lower(): c for c in json.load(open(os.path.join(R, 'simulator', 'data', 'champions.json')))['champions']}
ids = json.load(open(os.path.join(R, 'web', 'src', 'data', 'champion-ids.json'))); alias = {str(v): k.lower() for k, v in ids.items()}
dd = json.load(open(sorted(glob.glob(os.path.join(R, 'web/public/assets/dd/*/data/en_US/item.json')))[-1]))['data']
byname = {}
for k in sorted(dd, key=int, reverse=True): byname[dd[k]['name'].lower()] = int(k) % 10000
log = json.load(open(sys.argv[1])); judged = json.load(open(sys.argv[2]))
TEAMS = {'vs magic damage': 'Lux,Brand,Syndra,Veigar,Annie', 'vs marksmen': 'Ashe,Caitlyn,Jinx,Draven,MissFortune', 'vs tanks': 'Malphite,Ornn,Sion,Leona,Chogath'}
jobs = []
for a, frm, to, why in log['conditional']:
    if why in TEAMS: jobs.append((a, byname[frm.lower()], byname[to.lower()], why))
for cid, card_item, old_swap, why in log['kept_old']:
    jobs.append((alias.get(cid, cid), old_swap, card_item, why))  # the card shows old_swap; the answer is the card item
def run(j):
    a, frm, to, why = j
    c = champs.get(a); v = judged.get(a)
    if not c or not v: return j, None, None, 'no champion'
    path = v['card_ids']
    if frm not in path: path = [frm if i == path[-1] else i for i in path]
    if to not in key or any(i not in key for i in path): return j, None, None, 'not modeled'
    base = [key[i] for i in path]; swap = [key[to] if i == frm else key[i] for i in path]
    out = []
    for extra in ([], ['--team', TEAMS[why]]):
        w = cal.sim(c['id'], swap, [], 400, extra); o = cal.sim(c['id'], base, [], 400, extra)
        out.append(cal.predict(c['id'], c['role'], w, o) if w and o else None)
    return j, out[0], out[1], ''
with ThreadPoolExecutor(8) as ex:
    res = list(ex.map(run, jobs))
nm = lambda i: dd.get(str(i), {}).get('name', i)
for (a, frm, to, why), u, t, note in res:
    f = lambda x: '%+.1f' % x if x is not None else '-'
    print(f"{a:<12} {nm(to):<24} for {nm(frm):<26} {why:<16} sim usual {f(u)}  vs that team {f(t)} {note}")
json.dump([dict(champ=a, item=to, card=frm, why=why, usual=u, team=t) for (a, frm, to, why), u, t, _ in res], open(os.path.join(os.path.dirname(sys.argv[1]), 'cond-sim.json'), 'w'), indent=1)
