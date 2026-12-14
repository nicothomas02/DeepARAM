import json,os,sys,time
sys.path.insert(0,'/tmp/cb/research/augment-interactions')
import combo as cb, team_mirror as tm
from multiprocessing import Pool
sel=json.load(open('/tmp/bs/sel.json')); out='/tmp/bs/confirm.jsonl'
done=set()
if os.path.exists(out):
    for l in open(out): r=json.loads(l); done.add((r['champ'],tuple(r['items']),r['aug'] or '',r['seed']))
scr={}
for a in sel:
    for l in open(f'/tmp/bs/{a}.jsonl'):
        r=json.loads(l); scr[(a,r['champ'],r['tag'])]=r['items']
jobs=[]
for a,cs in sel.items():
    for c,t in cs.items():
        for tag in ('usual',t):
            items=scr[(a,c,tag)]
            for aug in (a,None):
                for s in (7,8,9,10):
                    if (c,tuple(items),aug or '',s) not in done: jobs.append((c,items,aug,s,800,a,tag))
print(len(jobs),flush=True)
def job(j):
    c,items,aug,s,tr,a,tag=j
    return {'champ':c,'items':items,'aug':aug,'seed':s,'trials':tr,'for':a,'tag':tag,'res':tm.run((c,list(items),aug,s,tr))}
with Pool(os.cpu_count()) as p, open(out,'a') as f:
    for r in p.imap_unordered(job,jobs):
        f.write(json.dumps(r)+'\n'); f.flush()
print('DONE',flush=True)
