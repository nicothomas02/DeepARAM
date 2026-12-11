import sys, json
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb, team_mirror as tm
d = json.load(open('/mnt/project-files/research/augment-interactions/bis-Yunara.json'))
ut = cb.ut; NK = {v: k for k, v in ut.KEY.items()} if False else None
b, u, _ = cb.usual_path(cb.CHAMPS['yunara']['key'])
usual = [ut.KEY[i] for i in b + u]
dflt = ','.join(cb.resolve_aug(x) for x in ['upgrade_infinity_edge', 'soul_siphon', 'still_here', 'dual_wield'])
cases = {'usual/none': (usual, None), 'usual/default4': (usual, dflt)}
for r in d['sets'][:3]:
    cases[' + '.join(r['augs'])] = ([ut.KEY[i] for i in r['ids']], ','.join(r['keys']))
jobs = [(n, (cb.CHAMPS['yunara']['id'], it, a, s, 1000)) for n, (it, a) in cases.items() for s in (7, 8)]
with Pool(4) as p: res = p.map(lambda j: None, []) if False else p.map(tm.run, [j for _, j in jobs])
out = {}
for (n, _), r in zip(jobs, res): out.setdefault(n, []).append(r)
for n, v in out.items():
    v = [x for x in v if x]
    print(n, 'win %.1f' % (100 * sum(x['win'] for x in v) / len(v)), 'dmg %.0f' % (sum(x['dmg'] for x in v) / len(v)), 'alive %.1f' % (sum(x['alive'] for x in v) / len(v)))
