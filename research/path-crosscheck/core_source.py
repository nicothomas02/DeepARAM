"""Core data source test (2026-11-28): the card's core rows vs AramHex 16.22 ordered cores, graded on ARAMKit 16.23's
five most played cores per champion (win rate where both picks are listed; share listed). Same shrunk-win-rate pick for
every source (N0 games of prior at the champion's win rate, 1,000-game lead minimum), so only the data differs.

Inputs: core-sources.json (each champion's championPage(id).core rows: items, pickRate, winRate, games) and the
ARAMKit 16.23 page summary research/build-h2h/aramkit-16.23/aramkit_ranked.json in the project files.
Result 2026-11-28: cur vs AramHex pick -1.36 pts [-1.93, -0.88] (n 47); cur in 16.23 top five 122/173, AramHex 128.
After the switch: new card vs old card +1.13 pts [0.54, 1.74] (n 46), top five 132/173.
  python3 core_source.py [N0]
"""
import json,statistics,random,sys
cs=json.load(open('core-sources.json'))
ak23=json.load(open('/mnt/project-files/research/build-h2h/aramkit-16.23/aramkit_ranked.json'))
ah=json.load(open('/home/user/DeepARAM/data/aramhex/patches/16.22/cores.json'))
idx={c['name'].lower():c['id'] for c in json.load(open('/home/user/DeepARAM/data/cn/builds/index.json'))['champions']}
heroes=json.load(open('/home/user/DeepARAM/data/aramhex/patches/16.22/heroes.json'))
UP={2530:2526,3040:3003,3042:3004,3121:3119}
def norm(i):
    i=int(i); i=i%10000 if i>=100000 else i; return UP.get(i,i)
N0=int(sys.argv[1]) if len(sys.argv)>1 else 3000
def shrink(wr,n,mu): return (wr*n+mu*N0)/(n+N0)
def pick(pool,mu,minG=1000):
    ok={s:v for s,v in pool.items() if v[0]>=minG} or {max(pool,key=lambda s:pool[s][0]):pool[max(pool,key=lambda s:pool[s][0])]}
    return max(ok, key=lambda s: shrink(ok[s][1]/ok[s][0], ok[s][0], mu))
res=[]
for cid,v in cs.items():
    num=idx[cid.lower()]; a=ak23.get(cid.lower())
    if not a or not a.get('cores') or not v['core']: continue
    truth={frozenset(norm(i) for i in c['ids']):(c['win']/100,c['pick']/100) for c in a['cores']}
    tw=sum(w*p for w,p in truth.values())/sum(p for _,p in truth.values())
    hg=heroes[str(num)]; mu=hg[1]/hg[0]
    cur=frozenset(norm(i) for i in v['core'][0]['items'])
    p0={}
    for r in v['core']:
        s=frozenset(norm(i) for i in r['items']); g=r['games'] or 0; x=p0.setdefault(s,[0,0]); x[0]+=g; x[1]+=g*r['wr']
    p1={}
    for ids,g,w in ah.get(str(num),[]):
        s=frozenset(norm(i) for i in ids); x=p1.setdefault(s,[0,0]); x[0]+=g; x[1]+=w
    p2=dict(p0); p2.update(p1)
    res.append(dict(c=cid,truth=truth,tw=tw,cur=cur,s0=pick(p0,mu) if p0 else None,s1=pick(p1,mu) if p1 else None,s2=pick(p2,mu)))
def h2h(a,b):
    both=[r for r in res if r[a] in r['truth'] and r[b] in r['truth'] and r[a]!=r[b]]
    d=[r['truth'][r[a]][0]-r['truth'][r[b]][0] for r in both]
    if not d: return (0,None)
    random.seed(1); bs=sorted(statistics.mean(random.choices(d,k=len(d))) for _ in range(2000))
    return len(d), round(statistics.mean(d)*100,2), (round(bs[50]*100,2), round(bs[1950]*100,2))
for k in ['cur','s0','s1','s2']:
    inn=[r for r in res if r[k] in r['truth']]
    print(k,'in 16.23 top5',len(inn),'of',len(res),'lift vs top5 avg',round(statistics.mean(r['truth'][r[k]][0]-r['tw'] for r in inn)*100,2))
print('cur vs s1',h2h('cur','s1')); print('s0 vs s1',h2h('s0','s1')); print('s0 vs s2',h2h('s0','s2')); print('cur vs s2',h2h('cur','s2'))
