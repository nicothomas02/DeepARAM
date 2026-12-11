"""Nico batch 12-06: CotC+Visage, Dawnbringer+CoD, Critical Healing+RoR, Cruelty items. Solo frame, seeds 7-10, state 3."""
import json, os, sys, math
from multiprocessing import Pool
sys.path.insert(0, '/home/user/DeepARAM/research/augment-interactions')
import combo as cb
ut = cb.ut
ST = ut.STATE[3]
L = {c['id'].lower(): c for c in cb.LIST['champions']}
M = ut.METRIC
def key(n): return L[n.lower()]
def summ(job): return cb.summ(job)
cache = {}
def need(jobs):
    todo = [j for j in jobs if j not in cache]
    todo = list(dict.fromkeys(todo))
    res = POOL.map(summ, [(c, list(it), ST, a, s) for c, it, a, s in todo])
    for j, r in zip(todo, res): cache[j] = r
def S(c, it, a): return [cache[(c, tuple(it), a, s)] for s in cb.SEEDS]
def lead(c, it1, a1, it2, a2):
    return cb.lead(S(c, it1, a1), S(c, it2, a2), c)
def mchg(c, it1, a1, it2, a2, m):
    v = [(p[M[m]] - q[M[m]]) / max(q[M[m]], 1e-9) * 100 for q, p in zip(S(c, it1, a1), S(c, it2, a2)) if q and p and q[M[m]] > 0]
    return round(sum(v) / len(v), 1) if v else None
lg = lambda x: 100 * math.log(1 + x / 100) if x is not None and x > -100 else None
def build(cname):
    c = key(cname); b, u, _ = cb.usual_path(c['key']); return c['id'], b, u
def jobsfor(c, builds, augsets):
    return [(c, tuple(it), a, s) for it in builds for a in augsets for s in cb.SEEDS]
out = {}
which = sys.argv[1]
POOL = Pool(4)
if which == 'cotc':
    VIS = 3065
    for n in ['Leona', 'Nautilus', 'Rell', 'Thresh', 'Alistar', 'Galio', 'Maokai', 'Sejuani']:
        c, b, u = build(n)
        U = b + u
        V = b + (u[:2] + [VIS] + [x for x in u[2:] if x != VIS])[:len(u)] if VIS not in u[:3] else None
        if V is None: print(n, 'Visage already in first 3'); continue
        if VIS in u[2:] and VIS not in u[:3]: pass
        A = 'courage_of_the_colossus'
        need(jobsfor(c, [U, V], [None, A]))
        r = {'visage_no_aug': lead(c, U, None, V, None), 'visage_with_cotc': lead(c, U, A, V, A),
             'cotc_on_usual': lead(c, U, None, U, A), 'cotc_on_visage': lead(c, V, None, V, A),
             'shield_chg_cotc': mchg(c, U, None, U, A, 'shielding'), 'alive_chg_visage_with_cotc': mchg(c, U, A, V, A, 'alive'),
             'replaced': cb.nm(u[2])}
        out[n] = r; print(n, r, flush=True)
elif which == 'dawn':
    for n in ['DrMundo', 'Zac', 'Swain', 'Warwick', 'Nunu', 'Vladimir', 'Taric', 'Aatrox']:
        c, b, u = build(n); U = b + u
        A, D = 'circle_of_death', 'dawnbringers_resolve'
        need(jobsfor(c, [U], [None, A, D, A + ',' + D]))
        sa, sd, sp = lead(c, U, None, U, A), lead(c, U, None, U, D), lead(c, U, None, U, A + ',' + D)
        r = {'cod': sa, 'dawn': sd, 'pair': sp, 'synergy': round(lg(sp[0]) - lg(sa[0]) - lg(sd[0]), 1),
             'dmg_dawn_alone': mchg(c, U, None, U, D, 'damage'), 'dmg_dawn_given_cod': mchg(c, U, A, U, A + ',' + D, 'damage'),
             'heal_dawn_alone': mchg(c, U, None, U, D, 'healing')}
        out[n] = r; print(n, r, flush=True)
elif which == 'critheal':
    ROR = 123430
    for c0 in cb.LIST['champions']:
        if 'critical_healing' not in (c0.get('augments') or []): continue
        try: b, u, _ = cb.usual_path(c0['key'])
        except Exception as e: print(c0['id'], e); continue
        c = c0['id']; U = b + u
        if ROR in u: R = U; print(c, 'RoR already in usual path')
        R = b + ([ROR] + [x for x in u if x != ROR])[:len(u)]
        A = 'critical_healing'
        need(jobsfor(c, [U, R], [None, A]))
        r = {'role': ut.CROLE.get(c.lower()), 'ror_first_no_aug': lead(c, U, None, R, None), 'ror_first_with_ch': lead(c, U, A, R, A),
             'ch_on_usual': lead(c, U, None, U, A), 'ch_on_ror': lead(c, R, None, R, A), 'replaced_first': cb.nm(u[0]),
             'hso_chg_ror_with_ch': mchg(c, U, A, R, A, 'heal_shield_out')}
        out[c] = r; print(c, r, flush=True)
elif which == 'cruelty':
    ITEMS = {'Riftmaker': 4633, 'Liandry': 6653, 'RoA': 6657, 'Cosmic': 4629, 'Heartsteel': 3084, 'Rabadon': 3089, 'Sunfire': 3068}
    for n in ['Rell', 'Alistar', 'Leona', 'Nautilus', 'Galio', 'Neeko', 'Lissandra', 'Amumu', 'Maokai', 'Zac']:
        c, b, u = build(n); A = 'cruelty'
        r = {'slot2_usual': cb.nm(u[1])}
        for slot in (2,):
            for nm_, it in ITEMS.items():
                if it in u[:slot - 1]: continue
                X = b + (u[:slot - 1] + [it] + [x for x in u[slot - 1:] if x != it])[:len(u)]
                need(jobsfor(c, [b + u, X], [None, A]))
                r[nm_] = {'no_aug': lead(c, b + u, None, X, None), 'with_cruelty': lead(c, b + u, A, X, A),
                          'dmg_no_aug': mchg(c, b + u, None, X, None, 'damage'), 'dmg_with': mchg(c, b + u, A, X, A, 'damage')}
        out[n] = r; print(n, json.dumps(r), flush=True)
json.dump(out, open(f'/tmp/rc/{which}-{os.path.basename(ut.SIM)}-{os.environ.get("TAG","cur")}.json', 'w'), indent=1)
