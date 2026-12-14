"""Real holders' boots per augment, champion-matched: share of holders who finish boots X vs the same champion's
non-holders (expected), z; and holders' win with X vs holders' win with other boots."""
import json,collections,math,sys
import gzip
A=[]
for line in gzip.open('/mnt/project-files/private/owner-games/timelines-compact.jsonl.gz','rt'):
    g=json.loads(line)
    for p in g['players']:
        A.append({'champion_id':p['champ'],'win':p['win'],'augments':[a['augment'] for a in p['augments']],'buys':[e[2] for e in p['items'] if e[1]=='purchased']})
BOOTS={3006:'berserkers',3020:'sorcerers',3158:'ionian',3047:'plated',3111:'mercurys',3008:'gluttonous',3009:'swiftness'}
AUG={'protein_shake':1324,'one_hit_wonder':3060,'big_shot':3018,'purist_caster':2018,'with_haste':1098,'armored_impact':3049,'tap_dancer':1081}
def boots(r):
    b=[i for i in r['buys'] if i in BOOTS]
    return BOOTS[b[-1]] if b else None
byc=collections.defaultdict(lambda:collections.Counter()); nc=collections.Counter()
for r in A:
    b=boots(r)
    if b: byc[r['champion_id']][b]+=1; nc[r['champion_id']]+=1
out={}
for an,aid in AUG.items():
    hold=[r for r in A if aid in (r.get('augments') or []) and boots(r)]
    for bn in BOOTS.values():
        obs=sum(1 for r in hold if boots(r)==bn)
        exp=sum(byc[r['champion_id']][bn]/nc[r['champion_id']] for r in hold)
        var=sum((p:=byc[r['champion_id']][bn]/nc[r['champion_id']])*(1-p) for r in hold)
        z=(obs-exp)/math.sqrt(var) if var>0 else 0
        w=[r['win'] for r in hold if boots(r)==bn]; wo=[r['win'] for r in hold if boots(r)!=bn]
        out[(an,bn)]=dict(holders=len(hold),obs=obs,exp=round(exp,1),z=round(z,1),win=round(100*sum(w)/len(w),1) if w else None,win_other=round(100*sum(wo)/len(wo),1) if wo else None)
json.dump({f"{a}|{b}":v for (a,b),v in out.items()},open('/tmp/bs/real.json','w'),indent=0)
for (a,b),v in out.items():
    if v['obs']>=3 or abs(v['z'])>=2: print(a,b,v)
