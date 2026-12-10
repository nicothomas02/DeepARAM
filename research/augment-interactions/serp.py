import sys, json, subprocess, os
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb
ut = cb.ut
SIM = ut.SIM
ALLIES = ['Leona', 'Jinx', 'Lux', 'Garen']
FILL = ['Nautilus', 'Caitlyn', 'Darius', 'Annie', 'Ornn']
T = 1500
def run(job):
    me, items, x, aug, seed = job
    foes = [x] + [f for f in FILL if f != x][:4]
    cmd = [SIM, '--champ', me, '--items', ','.join(items), '--augs', '', '--allies', ','.join(a + ':augs=' for a in ALLIES),
           '--team', ','.join(f + ':augs=' + (aug if f == x and aug else '') for f in foes), '--team5', '--trials', str(T), '--seed', str(seed), '--json',
           '--set', 'level=16,enemy_level=16']
    try:
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, timeout=600, cwd=os.path.dirname(SIM)).stdout)
        return d['win_rate']
    except Exception as e:
        return None
jobs, meta = [], []
for me, slot in (('Zed', 3), ('Draven', 4)):
    c = cb.CHAMPS[me.lower()]; b, u, _ = cb.usual_path(c['key'])
    U = b + u; S = b + u[:slot - 1] + [6695] + u[slot:]
    for x in ('AurelionSol', 'Xerath', 'Nunu', 'Fiddlesticks', 'Katarina'):
        for aug in (None, 'dont_change_the_channel'):
            for bn, it in (('usual', U), ('serp', S)):
                for s in (7, 8):
                    jobs.append((c['id'], [ut.KEY[i] for i in it], x, aug, s)); meta.append((me, cb.nm(u[slot - 1]), x, aug, bn))
with Pool(4) as p: res = p.map(run, jobs)
agg = {}
for m, r in zip(meta, res):
    if r is not None: agg.setdefault(m, []).append(r)
out = []
for me, repl in (('Zed', None), ('Draven', None)):
    for x in ('AurelionSol', 'Xerath', 'Nunu', 'Fiddlesticks', 'Katarina'):
        g = lambda aug, bn: 100 * sum(v for k, vs in agg.items() if k[0] == me and k[2] == x and k[3] == aug and k[4] == bn for v in vs) / max(1, sum(len(vs) for k, vs in agg.items() if k[0] == me and k[2] == x and k[3] == aug and k[4] == bn))
        s0 = g(None, 'serp') - g(None, 'usual'); s1 = g('dont_change_the_channel', 'serp') - g('dont_change_the_channel', 'usual')
        dctc = g('dont_change_the_channel', 'usual') - g(None, 'usual')
        row = {'me': me, 'enemy': x, 'dctc_enemy_gain_pts': round(-dctc, 1), 'serp_lead_no_dctc': round(s0, 1), 'serp_lead_vs_dctc': round(s1, 1), 'serp_extra_vs_dctc': round(s1 - s0, 1)}
        out.append(row); print(row, flush=True)
json.dump(out, open('/mnt/project-files/research/augment-interactions/serpents-vs-dctc.json', 'w'), indent=1)
