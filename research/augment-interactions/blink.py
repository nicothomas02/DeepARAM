import sys, json, os
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb
ut = cb.ut; ST = ut.STATE[3]; A = 'dont_blink'; M = ut.METRIC
ITEMS = {'Swiftness': 3009, 'Phantom Dancer': 3046, 'Trinity': 3078, 'Stridebreaker': 6631, "Dead Man's": 3742, 'Rocketbelt': 3152,
         "Youmuu's": 3142, 'Lich Bane': 3100, "Rylai's": 3116, "Randuin's": 3143, 'Black Cleaver': 3071, "Shurelya's": 2065}
CH = ['Lillia', 'Zeri', 'Jhin', 'Singed', 'Aurora', 'MasterYi', 'Hecarim', 'MissFortune', 'Evelynn', 'Ekko']
jobs = []; plan = {}
BOOTS = {3006, 3009, 3020, 3047, 3111, 3158, 3117, 2422}
for n in CH:
    c = cb.CHAMPS[n.lower()]; b, u, _ = cb.usual_path(c['key']); U = b + u; plan[n] = {'usual': U}
    for k, i in ITEMS.items():
        if i not in ut.KEY or i in U: continue
        X = ([i] + u) if k == 'Swiftness' else (b + u[:1] + [i] + u[2:])
        if k == 'Swiftness' and not b: X = [i] + u
        plan[n][k] = X
    for k, it in plan[n].items():
        for a in (None, A):
            for s in cb.SEEDS: jobs.append((c['id'], it, ST, a, s))
with Pool(4) as p: res = p.map(cb.summ, jobs)
R = {}
for j, r in zip(jobs, res): R[(j[0], tuple(j[1]), j[3], j[4])] = r
def S(cid, it, a): return [R[(cid, tuple(it), a, s)] for s in cb.SEEDS]
out = {}
for n in CH:
    cid = cb.CHAMPS[n.lower()]['id']; U = plan[n]['usual']
    db = cb.lead(S(cid, U, None), S(cid, U, A), cid)
    row = {'dont_blink_alone': db}
    for k, X in plan[n].items():
        if k == 'usual': continue
        l0 = cb.lead(S(cid, U, None), S(cid, X, None), cid); l1 = cb.lead(S(cid, U, A), S(cid, X, A), cid)
        row[k] = (l0[0], l1[0], round(l1[0] - l0[0], 1) if l0[0] is not None and l1[0] is not None else None)
    out[n] = row; print(n, row, flush=True)
json.dump(out, open(f'/tmp/rc/blink-{os.environ.get("TAG","cur")}.json', 'w'), indent=1)
