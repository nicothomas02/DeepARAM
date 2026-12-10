import sys, json, os, subprocess
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb, team_mirror as tm
ut = cb.ut
SIM = '/tmp/fe/simulator/mayhem_sim'
RULES = {'default': '/tmp/fe/simulator/data/mayhem_rules.json', 'backoff': '/tmp/fe/simulator/data/rules_backoff.json'}
GA = 3026
def run(job):
    champ, items, aug, seed, rules = job
    allies = [a if a != champ else s for a, s in zip(tm.ALLIES, tm.SUBS)]
    foes = [s for s in tm.SUBS if s != champ and s not in allies]
    role = ut.CROLE.get(champ.lower()) or 'fighter'
    pad = tm.STAND_IN.get(role, tm.STAND_IN['fighter']) + [x for v in tm.STAND_IN.values() for x in v]
    for x in pad:
        if len(foes) == 5: break
        if x != champ and x not in allies and x not in foes: foes.append(x)
    cmd = [SIM, '--champ', champ, '--items', ','.join(items), '--augs', aug or '', '--allies', ','.join(a + ':augs=' for a in allies),
           '--team', ','.join(f + ':augs=' for f in foes), '--team5', '--trials', '1000', '--seed', str(seed), '--json',
           '--set', 'level=16,enemy_level=16', '--rules', RULES[rules]]
    try:
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, timeout=600, cwd=os.path.dirname(SIM)).stdout)
        return d['win_rate']
    except Exception: return None
hb = json.load(open('/mnt/project-files/research/augment-interactions/team-hellbent.json'))['rows']
champs = [r['champ'] for r in hb[:15]] + [r['champ'] for r in hb[len(hb)//2 - 7: len(hb)//2 + 8]]
jobs, meta = [], []
for c in champs:
    cc = cb.CHAMPS[c.lower()]; b, u, _ = cb.usual_path(cc['key'])
    U = [ut.KEY[i] for i in b + u]
    G = None
    for rules in RULES:
        for s in (7, 8):
            for lab, it, aug in (('none', U, None), ('hellbent', U, 'hellbent')) + ((('ga', G, None),) if G else ()):
                jobs.append((cc['id'], it, aug, s, rules)); meta.append((c, rules, lab))
with Pool(4) as p: res = p.map(run, jobs)
agg = {}
for m, r in zip(meta, res):
    if r is not None: agg.setdefault(m, []).append(r)
w = lambda c, r, l: 100 * sum(agg[(c, r, l)]) / len(agg[(c, r, l)]) if agg.get((c, r, l)) else None
rows = []
for c in champs:
    row = {'champ': c}
    for r in RULES:
        n = w(c, r, 'none'); h = w(c, r, 'hellbent'); g = w(c, r, 'ga')
        row[r] = {'base': round(n, 1) if n is not None else None, 'hellbent': round(h - n, 1) if h is not None and n is not None else None, 'ga': round(g - n, 1) if g is not None and n is not None else None}
    rows.append(row); print(row, flush=True)
import statistics as st
for r in RULES:
    print(r, 'median hellbent', st.median([x[r]['hellbent'] for x in rows if x[r]['hellbent'] is not None]), )
json.dump(rows, open('/mnt/project-files/research/augment-interactions/hellbent-ga-backoff.json', 'w'), indent=1)
