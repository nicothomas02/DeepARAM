"""Serpent's Fang buyers vs non-buyers, by whether the enemy team has 2+ shielders: Riot's Enchanter class + shield items
(old) vs shield-profile.json + shield items (new). Owner archive, team-games of 8+ minutes.
    python3 research/generalizations/shield_vs_serpents.py <cut> <1: sim-gap champions by class> <shielders needed> [archive dir]
"""
import json,gzip,glob,statistics,math,os,sys
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..'))
A=sys.argv[4] if len(sys.argv)>4 else '/home/user/deeparam-pc/archive'
sp=json.load(open(ROOT+'/web/src/data/shield-profile.json'))
sim=json.load(open(ROOT+'/simulator/data/champions.json'))['champions']
names={c['champion_id']:c['id'] for c in sim}
tags=json.load(open(ROOT+'/champions/tags.json'))['champions']
ench={v['id'] for k,v in tags.items() if 'Enchanter' in v['subclasses']}
kit=set(sp.get('simGaps',[]))
SHIELD_ITEMS=None
import re
src=open(ROOT+'/web/src/lib/engine/build-engine.ts').read()
m=re.search(r'const SHIELD_ITEMS = new Set\(\[([^\]]*)\]',src); SHIELD_ITEMS={int(x) for x in re.findall(r'\d+',m.group(1))} if m else set()
SF={6695}
import sys
CUT=float(sys.argv[1]); KIT=sys.argv[2]=='1'
rows=[]
for f in glob.glob(A+'/games/*.json.gz'):
  g=json.load(gzip.open(f))
  if g['gameDuration']<480: continue
  ps=g['participants']
  for team in (100,200):
    foes=[p for p in ps if p['teamId']!=team]; mine=[p for p in ps if p['teamId']==team]
    items=lambda p:{p['stats'].get(f'item{i}',0)%10000 if p['stats'].get(f'item{i}',0)>=100000 else p['stats'].get(f'item{i}',0) for i in range(7)}
    old=sum(1 for p in foes if p['championId'] in ench or items(p)&SHIELD_ITEMS)
    def new_(p):
      n=names.get(p['championId'])
      if items(p)&SHIELD_ITEMS: return True
      if KIT and n in kit: return p['championId'] in ench
      v=sp['champions'].get(n)
      return (p['championId'] in ench) if v is None else v>=CUT
    new=sum(1 for p in foes if new_(p))
    win=mine[0]['stats']['win']
    sf=any(6695 in items(p) for p in mine)
    rows.append((old>=2,new>=int(sys.argv[3]),sf,win))
n=len(rows)
print('team-games',n,'SHIELD_ITEMS',len(SHIELD_ITEMS))
print('old fires %.1f%%  new fires %.1f%%  agree %.1f%%'%(100*sum(r[0] for r in rows)/n,100*sum(r[1] for r in rows)/n,100*sum(r[0]==r[1] for r in rows)/n))
def wr(sel):
  s=[r[3] for r in rows if sel(r)];p=sum(s)/len(s) if s else 0;return len(s),round(100*p,1),round(100*math.sqrt(p*(1-p)/max(1,len(s))),1)
for lab,i in (('old',0),('new',1)):
  a=wr(lambda r:r[i] and r[2]);b=wr(lambda r:r[i] and not r[2]);c=wr(lambda r:not r[i] and r[2]);d=wr(lambda r:not r[i] and not r[2])
  print(lab,'fires: SF',a,'noSF',b,'| not: SF',c,'noSF',d)
