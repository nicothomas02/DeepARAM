"""Commitment signal for niche-style switches (engine nicheIntent, 2026-12-11).
Does owning one of a niche style's later items (not its core, not in the main build) among the first two legendaries
mark a player who goes on to build more of that style, as an owned core item does? Archive players except owner + duo.
Inputs: augment-picks.json feed (/tmp/zz/picks.json), archive rows pickle (research lineup prep), archive timelines.
Result 2026-12-11: later item 59% (587 players), core item 62% (850), neither 10% (6,187)."""
# Does owning one item of a niche style's list (not its core) while holding the style's trigger augment mark a player
# who goes on to build that style, as an owned core item does? Archive, all players except owner + duo.
import json,gzip,os,pickle,collections
P=json.load(open('/tmp/zz/picks.json'))['builds']
cj=json.load(open('/home/user/DeepARAM/web/public/assets/dd/16.24.1/data/en_US/champion.json'))['data']; cname={int(v['key']):v['id'] for v in cj.values()}
dd=json.load(open('/home/user/DeepARAM/web/public/assets/dd/16.24.1/data/en_US/item.json'))['data']
def b(i): return i%10000 if i>=100000 else i
def leg(i):
    v=dd.get(str(b(i))); return bool(v) and v.get('gold',{}).get('total',0)>=2000 and 'Boots' not in v.get('tags',[]) and not v.get('into')
rows=pickle.load(open('/tmp/lineup/rows.pkl','rb'))
games=collections.defaultdict(list)
for r in rows: games[r['game']].append(r)
T='/home/user/deeparam-pc/archive/timelines'
stats=collections.defaultdict(lambda:[0,0]); ex=collections.Counter()
for gf,rs in games.items():
    want=[r for r in rs if not r['owner'] and not r['duo'] and cname.get(r['champ']) in P]
    if not want: continue
    try: t=json.load(gzip.open(os.path.join(T,gf)))
    except Exception: continue
    g=json.load(gzip.open('/home/user/deeparam-pc/archive/games/'+gf))
    pid={(p['championId'],p['teamId']):p['participantId'] for p in g['participants']}
    seq=collections.defaultdict(list)
    for fr in t['frames']:
        for e in fr.get('events',[]):
            if e.get('type')=='ITEM_PURCHASED' and leg(e['itemId']) and b(e['itemId']) not in seq[e['participantId']]: seq[e['participantId']].append(b(e['itemId']))
    for r in want:
        S=P[cname[r['champ']]]; main=set(S[0][3])|set(S[0][4])
        sq=seq.get(pid.get((r['champ'],r['team'])),[])
        if len(sq)<3: continue
        for st,share,boots,core,later,*tr in S[1:]:
            trig=tr[0] if tr else []
            pass
            core_s=set(core)-main; later_s=set(later)-main-set(core)
            # signal from the first 2 legendaries
            first=sq[:2]
            sig='core' if set(first)&core_s else 'later' if set(first)&later_s else 'none'
            rest=sq[2:]
            committed=len(set(rest)&(core_s|later_s))>=1
            stats[sig][0]+=1; stats[sig][1]+=committed
            if sig=='later': ex[(cname[r['champ']],st)]+=1
for s in ('core','later','none'):
    n,c=stats[s]; print(f"any player, signal in first 2 items = {s}: {n} players, {100*c/n if n else 0:.0f}% build more of that style after")
print(ex.most_common(10))
