import json, glob, gzip, collections
dd = json.load(open(glob.glob('/tmp/vy/web/public/assets/dd/16.24*/data/en_US/item.json')[-1]))['data']
cost=lambda i: dd.get(str(i),{}).get('gold',{}).get('total',0)
nm=lambda i: dd.get(str(i),{}).get('name',i)
boots={int(k) for k,v in dd.items() if 'Boots' in v.get('tags',[])}
def tree(i, acc=None):
    acc = set() if acc is None else acc
    for c in dd.get(str(i), {}).get('from', []): acc.add(int(c)); tree(c, acc)
    return acc
isPart=lambda i: 0<cost(i)<2000 and i not in boots and i not in (3070,1001) and bool(dd.get(str(i),{}).get('into'))
rows=[json.loads(l) for l in open('mom2.jsonl')]
mom={ (m['g'], m['min']): m for m in json.load(open('/tmp/rv/all.json'))}
A='/home/user/deeparam-pc/archive'; meta=json.load(open(A+'/meta.json')); me=meta.get('puuid')
# --- reading check: app items vs timeline inventory
def inv_at(g, champ, t):
    G=json.load(gzip.open(f'{A}/games/{g}.json.gz')); T=json.load(gzip.open(f'{A}/timelines/{g}.json.gz'))
    pid=None
    for p, idn in zip(G['participants'], G.get('participantIdentities', [])):
        if (idn.get('player') or {}).get('puuid')==me: pid=p['participantId']
    inv=[]
    for fr in T['frames']:
        for e in fr.get('events',[]):
            if e.get('participantId')!=pid or e['timestamp']>t*60000: continue
            ty=e.get('type')
            if ty=='ITEM_PURCHASED':
                inv.append(e['itemId'])
                for c in dd.get(str(e['itemId']),{}).get('from',[]):
                    # components consumed (approx: remove direct parts held)
                    pass
            elif ty in ('ITEM_SOLD','ITEM_DESTROYED'):
                if e['itemId'] in inv: inv.remove(e['itemId'])
            elif ty=='ITEM_UNDO':
                if e.get('beforeId') in inv: inv.remove(e['beforeId'])
                if e.get('afterId'): inv.append(e['afterId'])
    return set(i%10000 for i in inv if isPart(i%10000))
cache={}
agree=tot=0; miss_read=collections.Counter(); extra_read=collections.Counter()
for r in rows[::3]:
    if r['min']<1: continue
    try: tl=inv_at(r['g'], None, r['min']-0.25)
    except Exception as e: continue
    app=set(i%10000 for i in r["items"] if isPart(i%10000))
    tot+=1; agree+= app==tl
    for i in tl-app: miss_read[nm(i)]+=1
    for i in app-tl: extra_read[nm(i)]+=1
print('reading check moments', tot, 'exact match', agree)
print('in timeline not app:', miss_read.most_common(8)); print('in app not timeline:', extra_read.most_common(8))
# --- miss classification
cls=collections.Counter(); ex=collections.defaultdict(list)
for r in rows:
    held=[i%10000 for i in r['items'] if isPart(i%10000)]
    nx=(r['lists']['engine'] or [None])[0]
    if not held or nx is None or nx in boots or any(h in tree(nx) for h in held): continue
    m=mom.get((r['g'], r['min'])) or {}
    path=m.get('appPath') or []
    owned={i%10000 for i in r['items']}
    inpath=[p for p in path if p%10000 not in owned and any(h in tree(p%10000) for h in held)]
    if inpath: c='sticky skipped: ' + ('reason/lead' if any(x in r['rules'] for x in ('provenCounters','breakpoints','augmentRush','clearLeadBar','swapsInPath','augmentShift')) else 'other')
    else: c='part not toward any path item'
    cls[c]+=1; ex[c].append((r['g'], round(r['min'],1), [nm(h) for h in held], nm(nx), [x for x in r['rules'] if x in ('provenCounters','breakpoints','augmentRush','clearLeadBar','swapsInPath','augmentShift','heldPartSticky','pathOrder','ownedReplan')]))
print(cls)
for c,v in ex.items():
    print(c); [print('  ',x) for x in v[:6]]
