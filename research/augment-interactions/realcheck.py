import json, math, collections
P=json.load(open('/mnt/project-files/aramhex/archive-players.json'))
def ids(a): return {a, a+1000 if a<1000 else a-1000} if a<3000 else {a}
cw=collections.defaultdict(list)
for p in P: cw[p['champion_id']].append(p['win'])
base={c:sum(v)/len(v) for c,v in cw.items()}
names={}
try:
    ch=json.load(open('/home/user/DeepARAM/simulator/data/champions.json'))['champions']
    for k,v in ch.items(): names[int(v.get('id',v.get('key',0)) or 0)]=k
except Exception as e: print(e)
def has(p,a): return bool(set(p['augments'])&ids(a))
def item(p,i): return any((x==i or x%100000==i) for x in p.get('items_in_order') or [])
def rep(lbl,ps):
    n=len(ps)
    if not n: print(f'{lbl}: n=0'); return
    w=sum(p['win'] for p in ps)/n; e=sum(base[p['champion_id']] for p in ps)/n
    se=math.sqrt(w*(1-w)/n) if 0<w<1 else 0.5/math.sqrt(n)
    print(f'{lbl}: n={n} win {100*w:.1f}% vs exp {100*e:.1f}% ({100*(w-e):+.1f} pts, se {100*se:.1f})')
import sys
# Big Shot Zeri (221)
bs=[p for p in P if has(p,3018)]
rep('Big Shot all',bs); rep('Big Shot Zeri',[p for p in bs if p['champion_id']==221])
print(' champs',collections.Counter(names.get(p['champion_id'],p['champion_id']) for p in bs).most_common(10))
# Hellbent
hb=[p for p in P if has(p,2107)]; rep('Hellbent all',hb)
# CotC + Visage
co=[p for p in P if has(p,1018)]
rep('CotC with Visage',[p for p in co if item(p,3065)]); rep('CotC no Visage',[p for p in co if not item(p,3065)])
nco=[p for p in P if not has(p,1018) and p['champion_id'] in {q['champion_id'] for q in co}]
rep('same champs no CotC, Visage',[p for p in nco if item(p,3065)]); rep('same champs no CotC, no Visage',[p for p in nco if not item(p,3065)])
# Critical Healing + RoR
chh=[p for p in P if has(p,1118)]
rep('CritHeal with RoR',[p for p in chh if item(p,3430) or item(p,123430)]); rep('CritHeal no RoR',[p for p in chh if not (item(p,3430) or item(p,123430))])
print(' RoR+CH champs',collections.Counter(names.get(p['champion_id'],p['champion_id']) for p in chh if item(p,123430) or item(p,3430)).most_common(12))
nch=[p for p in P if not has(p,1118)]
rep('no CritHeal, RoR',[p for p in nch if item(p,123430) or item(p,3430)])
# Cruelty
cr=[p for p in P if has(p,1323)]; rep('Cruelty all',cr)
for nm,i in [('Riftmaker',4633),('Liandry',6653),('RoA',6657),('Cosmic',4629),('Heartsteel',3084),('Sunfire',3068),('Rabadon',3089)]:
    rep(f'  Cruelty +{nm}',[p for p in cr if item(p,i)]); rep(f'  Cruelty no {nm}',[p for p in cr if not item(p,i)])
print(' champs',collections.Counter(names.get(p['champion_id'],p['champion_id']) for p in cr).most_common(15))
# CoD + Dawnbringer
cd=[p for p in P if has(p,1015)]
rep('CoD + Dawnbringer',[p for p in cd if has(p,1020)]); rep('CoD no Dawnbringer',[p for p in cd if not has(p,1020)])
rep('Dawnbringer no CoD',[p for p in P if has(p,1020) and not has(p,1015)])
