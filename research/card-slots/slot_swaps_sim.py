"""Card slot swaps, step 2 of 3: each real-data candidate in the simulator (level 15, the card build vs the same
build with the swap; 600 fights x 2 seeds): first in the default fight mix (fight sizes weighted by how often they
happen, the scale the shared calibration is fitted on), then in full 5v5 fights against a mixed team, five tanks and
five mages. dmg/alive/heal (heal and shield given) list the mix first, then the three teams.

    python research/card-slots/slot_swaps_sim.py pairs.json sim.jsonl   (run from the repo root; needs simulator/mayhem_sim)
"""
import json,subprocess,sys
from multiprocessing import Pool
import os
SIM=os.environ.get('MAYHEM_SIM', os.path.abspath('simulator/mayhem_sim')); CWD=os.path.abspath('simulator')
lst=json.loads(subprocess.run([SIM,'--list','--json'],capture_output=True,text=True,cwd=CWD).stdout)
KEY={i['id']:i['key'] for i in lst['items']}
def k(i):
    for x in (i, i%10000, i//100, 120000+i%10000, 220000+i%10000, 1220000+i%10000): 
        if x in KEY: return KEY[x]
    return None
TEAMS=["","Ahri,Lux,Garen,Jinx,Leona","Malphite,Sion,Ornn,Braum,Alistar","Lux,Brand,Syndra,Annie,Veigar"]  # "" = default fight mix
def run(champ,items,team):
    r=[]
    for seed in (7,8):
        o=subprocess.run([SIM,'--champ',champ,'--items',','.join(items),*(['--team',team] if team else []),'--set','level=15','--trials','600','--seed',str(seed),'--json'],capture_output=True,text=True,cwd=CWD)
        try: s=json.loads(o.stdout)['builds'][0]['summary']; r.append((s['damage_per_fight'],s['time_alive'],s.get('heal_shield_out',0)))
        except Exception: return None
    return tuple(sum(x[j] for x in r)/2 for j in range(3))
def job(p):
    card=p['core']+p['full']; alt=[p['l'] if i==p['f'] else i for i in card]
    a=[k(i) for i in card]; b=[k(i) for i in alt]
    if None in a or None in b: return dict(p,skip='unmodeled')
    res=[]
    for t in TEAMS:
        t=','.join(('Syndra' if p['champ']!='Syndra' else 'Orianna') if m==p['champ'] else m for m in t.split(','))
        x=run(p['champ'],a,t); y=run(p['champ'],b,t)
        if not x or not y: return dict(p,skip='simfail')
        res.append(((y[0]/x[0]-1)*100,(y[1]/x[1]-1)*100,(y[2]/x[2]-1)*100 if x[2] else 0))
    return dict(p,dmg=[round(r[0],1) for r in res],alive=[round(r[1],1) for r in res],heal=[round(r[2],1) for r in res])
if __name__=='__main__':
    P=json.load(open(sys.argv[1]))
    with Pool(4) as pool, open(sys.argv[2],'w') as f:
        for r in pool.imap_unordered(job,P): f.write(json.dumps(r)+'\n'); f.flush()
