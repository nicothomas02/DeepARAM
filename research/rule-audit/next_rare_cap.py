# python3 research/rule-audit/next_rare_cap.py  (inputs: /tmp/inv slot-scores.json + nextb*.jsonl from next_order.ts / slot_scores.ts). Augment reasons are not in these rows, so held-augment items count as unreasoned here.
# Next-list replay (archive): slot-aware score order vs the same with rare items (<2% of champion games) capped at the
# champion's usual-item median unless they are the engine's next item.
import json,sys,math,statistics as st
sys.path.insert(0,'/home/user/DeepARAM/research/rule-audit')
sys.argv=['x','/tmp/inv/slot-scores.json']+[f'/tmp/inv/nextb{i}.jsonl' for i in range(4)]
src=open("/home/user/DeepARAM/research/rule-audit/next_variants.py").read().split('out = {"states"')[0]
exec(src)
ids=json.load(open('/home/user/DeepARAM/web/src/data/champion-ids.json'))
IT=json.load(open('/home/user/DeepARAM/data/aramhex/patches/16.23/items.json'))
tot={k:IT[str(v)]['all'][0] for k,v in ids.items() if str(v) in IT}
def rare(ch,i):
    c=IT.get(str(ids.get(ch)));
    if not c: return False
    v=c['items'].get(str(i))
    return (v[0] if v else 0)/c['all'][0]<0.02
med={}
for ch,c in S.items():
    us=sorted(v[0] for i,v in c.get('items',{}).items() if v[0] is not None and not rare(ch,i))
    med[ch]=us[len(us)//2] if us else None
def capped(x,i):
    s=slot_aware(x,i)
    if s is None: return None
    if s==plain(x,i) and rare(x['champ'],i) and i!=x['next'] and i not in x.get('lit',[]) and med.get(x['champ']) is not None:
        return min(s,med[x['champ']])
    return s
out={'states':len(rows)}
base=[order(x,slot_aware)[0] if x['site'] else None for x in rows]
new=[order(x,capped)[0] if x['site'] else None for x in rows]
out['slot_aware']=fair(base); out['capped']=fair(new)
pairs=[];differ=0;rare_base=0
for x,a,t in zip(rows,new,base):
    if t is not None and rare(x['champ'],t) and t!=x['next'] and t not in x.get('lit',[]): rare_base+=1
    if a is None or a==t: continue
    differ+=1; cell=f'{x["champ"]} {x["k"]}'
    if x['real']==a: pairs.append((cell,'a',x['win']))
    elif x['real']==t: pairs.append((cell,'b',x['win']))
out['first_differs']=differ; out['rare_unplanned_first_before']=rare_base
out['capped_vs_slot_aware_where_differs']=h2h(pairs)
# direct: players who bought a rare unplanned #1 vs those who bought what the capped list puts first
print(json.dumps(out,indent=1))
