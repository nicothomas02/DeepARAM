import json, os, sys
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb, team_mirror as tm
L = {c['id'].lower(): c for c in cb.LIST['champions']}
VIS = 3065; A = 'courage_of_the_colossus'; T = int(os.environ.get('TRIALS', 2000))
champs = ['Leona', 'Nautilus', 'Rell', 'Thresh', 'Sejuani', 'Galio']
jobs = []
for n in champs:
    c = L[n.lower()]; b, u, _ = cb.usual_path(c['key'])
    U = b + u; V = b + (u[:2] + [VIS] + [x for x in u[2:] if x != VIS])[:len(u)]
    for bn, it in (('U', U), ('V', V)):
        for a in (None, A):
            for s in (7, 8): jobs.append((n, bn, a, s, (c['id'], [cb.ut.KEY[i] for i in it], a, s, T)))
def go(j):
    n, bn, a, s, job = j
    return (n, bn, a, s, tm.run(job))
with Pool(4) as p: res = p.map(go, jobs)
out = {}
for n, bn, a, s, r in res: out.setdefault(n, {}).setdefault(f'{bn}/{a or "none"}', []).append(r)
def w(n, k):
    v = [x for x in out[n][k] if x]
    f = sum(x['win'] for x in v) / len(v)
    return f * 100 if f <= 1 else f
for n in champs:
    vis0 = w(n, 'V/none') - w(n, 'U/none'); vis1 = w(n, f'V/{A}') - w(n, f'U/{A}')
    out[n]['summary'] = {'visage_no_aug': round(vis0, 1), 'visage_with_cotc': round(vis1, 1), 'synergy': round(vis1 - vis0, 1), 'cotc_on_usual': round(w(n, f'U/{A}') - w(n, 'U/none'), 1)}
    print(n, out[n]['summary'], flush=True)
json.dump(out, open(f'/tmp/rc/teamcotc-{os.environ.get("TAG","cur")}.json', 'w'), indent=1)
