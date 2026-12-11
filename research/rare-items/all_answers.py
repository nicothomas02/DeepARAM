"""Enemy answers for every item (Nico 2026-12-11: "should we do this for all items?"), not just rare clear-lead ones.
For each champion: every legendary its own players hold in 0.5%+ of games (1,000+ games; no upper pick cap), not on
its card. An item is an answer when its buyers of the same role face that enemy more than their champion usually does
(circumstances.py, item-circumstances.json: magic share z 3+ and +3 pts / marksmen z 3+ / tanks z 3+) and it is not
augment-driven. It goes in game in place of the weakest card item within one buy slot when real games don't clearly put
that card item ahead (augment-free lead, 1 pt + 2 SE: the engine's dataVeto) and the calibrated simulator puts it
+0.5 pts or more ahead against five champions of that kind, real games don't put it behind the card item
(data first, Nico 2026-12-11), and either 0.5 more there than vs usual enemies or
clearly ahead in real games overall. One general screen; no champion or item cases.

    python3 all_answers.py <aramhex patches> <item-real-lead.json> <rare-items-all-judged.json> <archive-players.json> <item-circumstances.json> <out enemy-answers.json>
"""
import json, os, sys, math, glob
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
P, LEAD, JUDGED, ARCH, CIRCF, OUT = sys.argv[1:7]
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(R, 'simulator', 'tools'))
import calibration as cal
dd = json.load(open(sorted(glob.glob(os.path.join(R, 'web/public/assets/dd/*/data/en_US/item.json')))[-1]))['data']
DDC = json.load(open(sorted(glob.glob(os.path.join(R, 'web/public/assets/dd/*/data/en_US/champion.json')))[-1]))['data']
TAG = {v['key']: v['tags'][0] for v in DDC.values()}
# Nico 2026-12-11: buyers pooled by their champion's measured style (circumstances.py writes champion-styles.json beside
# item-circumstances.json), not Riot's first tag; the tag only where no style file exists
_SF = os.path.join(os.path.dirname(os.path.abspath(CIRCF)), 'champion-styles.json')
if os.path.exists(_SF): TAG = json.load(open(_SF))
name = lambda i: dd.get(str(i), {}).get('name', str(i))
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
def dmg(i):
    st = dd.get(str(i), {}).get('stats', {})
    return {k for k, f in (('ap', 'FlatMagicDamageMod'), ('ad', 'FlatPhysicalDamageMod')) if f in st}
lead = json.load(open(LEAD)); alias_of = {v: k for k, v in lead['keys'].items()}
judged = json.load(open(JUDGED)); CIRC = json.load(open(CIRCF))
AF = json.load(open(os.path.join(R, 'data/estimates/augment_free.json')))['champions']
gslot = {int(k): v for k, v in json.load(open(os.path.join(R, 'web/src/data/item-buy-slot.json')))['items'].items()}
games = defaultdict(lambda: defaultdict(int)); champ = defaultdict(int)
for p in ('16.22', '16.23'):
    for c, v in json.load(open(os.path.join(P, p, 'items.json'))).items():
        for i, (g, w) in v['items'].items(): games[c][int(i) % 10000] += g
    for c, (g, w) in json.load(open(os.path.join(P, p, 'heroes.json'))).items(): champ[c] += g
slots = defaultdict(lambda: defaultdict(list))
for r in json.load(open(ARCH)):
    leg = [i % 10000 for i in (r.get('items_in_order') or []) if legend(i % 10000)]
    for k, i in enumerate(leg): slots[str(r['champion_id'])][i].append(k + 1)
def slot(c, i):
    s = slots[c].get(i, [])
    return sorted(s)[len(s) // 2] if len(s) >= 8 else gslot.get(i)
def circ(c, i): return CIRC.get(f"{TAG.get(c, '')}:{i}") or CIRC.get(f"All:{i}")
def answer(c, i):
    p = circ(c, i)
    if not p: return None
    if any(obs >= 0.15 * p['n'] and lift >= 4 and z >= 5 for _, _, obs, _, lift, z in p['augs']): return None
    z = lambda k: p[k][0] / p[k][1] if p[k][1] else 0
    if z('emag') >= 3 and p['emag'][0] >= 0.03: return 'Vs magic damage'
    if z('emark') >= 3: return 'Vs auto attacks'
    if z('etank') >= 3: return 'Vs high health'
    return None
def free(c, i, l):  # augment-free lead: remove the points augment-driven holders carry, as the card does
    sh, pts = AF.get(c, {}).get('hold', {}).get(str(i), [0, 0]); return l - pts, sh
TEAMS = {'Vs magic damage': 'Lux,Brand,Syndra,Veigar,Annie', 'Vs auto attacks': 'Ashe,Caitlyn,Jinx,Draven,MissFortune', 'Vs high health': 'Malphite,Ornn,Sion,Leona,Chogath'}
SPARE = {'Vs magic damage': 'Xerath', 'Vs auto attacks': 'Vayne', 'Vs high health': 'Rammus'}
def team(why, me):  # no mirror: the champion itself is swapped for a spare of the same kind
    return ','.join(SPARE[why] if t.lower() == me.lower() else t for t in TEAMS[why].split(','))
items = json.load(open(os.path.join(R, 'simulator', 'data', 'items.json')))['items']
key = {v['id'] % 10000: k for k, v in items.items() if v.get('id')}
champs = {c['id'].lower(): c for c in json.load(open(os.path.join(R, 'simulator', 'data', 'champions.json')))['champions']}
cands = []
for c, L in lead['champions'].items():
    a = alias_of.get(c); j = judged.get(a); G = champ[c]
    if not j or not G: continue
    path = j['card_ids']; psl = dict(zip(path, j['card_slots'])); kind = set().union(*[dmg(i) for i in path])
    for i, (l, se) in L.items():
        i = int(i); g = games[c][i]
        if not legend(i) or i in path or g < 1000 or g / G < 0.005: continue
        why = answer(c, i); s = slot(c, i)
        if not why or s is None: continue
        if dmg(i) and not (dmg(i) & kind): continue
        peers = [k for k in path if abs(psl[k] - s) <= 1] or [min(path, key=lambda k: abs(psl[k] - s))]
        rep = min(peers, key=lambda k: free(c, k, L.get(str(k), [0, 0])[0])[0])
        lr, ser = L.get(str(rep), [0, 0]); fi, shi = free(c, i, l); fr, shr = free(c, rep, lr)
        se_g = math.hypot(se, ser) / max(0.3, 1 - max(shi, shr)) ** 0.5
        vetoed = fr - fi >= 1 + 2 * se_g
        cands.append(dict(champ=a, cid=c, item=i, card=rep, why=why, pick=round(100 * g / G, 1), gap=round(fi - fr, 1), se=round(se_g, 1), vetoed=vetoed))
def run(x):
    ch = champs.get(x['champ']); path = judged[x['champ']]['card_ids']
    if x['vetoed'] or not ch or x['item'] not in key or any(i not in key for i in path): return x, None
    base = [key[i] for i in path]; swap = [key[x['item']] if i == x['card'] else key[i] for i in path]
    r = []
    for extra in (['--team', team(x['why'], ch['id'])], []):
        w = cal.sim(ch['id'], swap, [], 400, extra); o = cal.sim(ch['id'], base, [], 400, extra)
        r.append(round(cal.predict(ch['id'], ch['role'], w, o), 1) if w and o else None)
    return x, r
with ThreadPoolExecutor(8) as ex: res = list(ex.map(run, cands))
out = defaultdict(list); log = []
# an answer: +0.5 vs that team, and either it gains 0.5+ more there than vs usual enemies or real games already put it
# clearly ahead overall (its buyers face that enemy, which is why it stays off the card)
for x, r in res:
    t, u = r or (None, None); x['sim_team'], x['sim_usual'] = t, u; log.append(x)
    # data first (Nico 2026-12-11: 'keep relying primarily on data rather than simulator'): the simulator only decides
    # where real games don't lean against the item (its augment-free lead at least the card item's)
    if t is not None and t >= 0.5 and x['gap'] >= 0 and ((u is not None and t - u >= 0.5) or x['gap'] >= 1 + 2 * x['se']): out[x['champ']].append([x['item'], x['why'], x['card']])
json.dump(log, open(os.path.join(os.path.dirname(OUT) or '.', 'all-answers-log.json'), 'w'), indent=0)
json.dump(dict(champions=dict(sorted(out.items()))), open(OUT, 'w'), indent=0)
print(f"candidates {len(cands)}, vetoed by real data {sum(x['vetoed'] for x in cands)}, not modeled {sum(1 for x, t in res if t is None and not x['vetoed'])}, "
      f"answers {sum(len(v) for v in out.values())} answers on {len(out)} champions")
