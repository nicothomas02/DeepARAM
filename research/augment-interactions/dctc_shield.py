import sys, json, glob
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb
ut = cb.ut; ST = ut.STATE[3]; A = 'dont_change_the_channel'
ah = {}
for f in glob.glob('/home/user/DeepARAM/data/cn/builds/*.json'):
    b = json.load(open(f)); al = (b.get('augments') or {}).get('all', []); tot = sum(a['games'] for a in al) or 1
    avg = sum(a['win_rate'] * a['games'] for a in al) / tot
    r = next((a for a in al if a['id'] == 2131), None)
    if r: ah[b['name'].lower()] = (round(100 * r['pick_rate'], 1), round(100 * (r['win_rate'] - avg), 1), r['games'])
champs = [c for c in cb.LIST['champions'] if A in (c.get('augments') or [])]
jobs, meta = [], []
for c in champs:
    try: b, u, _ = cb.usual_path(c['key'])
    except Exception: continue
    for a in (None, A):
        for s in cb.SEEDS: jobs.append((c['id'], b + u, ST, a, s)); meta.append((c['id'], a))
with Pool(4) as p: res = p.map(cb.summ, jobs)
agg = {}
for (cid, a), r in zip(meta, res):
    if r: agg.setdefault((cid, a), []).append(r)
rows = []
M = ut.METRIC
for c in champs:
    w0, w1 = agg.get((c['id'], None)), agg.get((c['id'], A))
    if not w0 or not w1: continue
    f = lambda L, k: sum(x[M[k]] for x in L) / len(L)
    sh = f(w1, 'shielding') - f(w0, 'shielding')
    rows.append({'champ': c['id'], 'shield_per_fight': round(sh), 'shield_per_s': round(sh / max(1, f(w1, 'alive')), 1),
                 'alive_s': round(f(w1, 'alive') - f(w0, 'alive'), 2), 'dmg_pct': round(100 * (f(w1, 'damage') / max(1, f(w0, 'damage')) - 1), 1),
                 'taken': round(f(w1, 'taken')), 'aramhex': ah.get(c['id'].lower())})
rows.sort(key=lambda r: -r['shield_per_fight'])
json.dump(rows, open('/mnt/project-files/research/augment-interactions/dctc-shield-by-champ.json', 'w'), indent=1)
for r in rows: print(r)
