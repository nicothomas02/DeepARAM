"""Circumstances behind rare high-win-rate items (Nico 2026-12-11: "look at circumstances for high wr low PR items on
champs starting with Zeri; see if any patterns indicate something influencing certain items being built").

For each rare item and the card item it would replace, from the owner archive (all ten players of every recorded game,
match + minute timeline), pooled over every champion that bought it and measured against that champion's own players:
  - enemy magic share: the enemy team's real magic damage to champions / all its damage to champions
  - enemy tanks / marksmen: enemy champions with the Tank / Marksman tag
  - ally magic share: the holder's four allies' magic damage share
  - game length (min)
  - buy slot: which legendary it was (timeline purchase order)
  - gold state: own team's gold minus the enemy team's (k) at the minute it was bought
  - augments held: lift over the champion's own players' rate (obs / expected), z
And whether the item's win rate depends on the circumstance: holders' win % above vs below the champion's usual value,
minus the same split for the card item (a difference in differences).

    python3 circumstances.py <archive dir> <dd item.json> <dd champion.json> <judged.json> <swap log.json> <out.json>
"""
import json, gzip, os, sys, statistics, math
from collections import defaultdict, Counter
A, DDI, DDC, JUDGED, LOG, OUT = sys.argv[1:7]
dd = json.load(open(DDI))['data']; ch = json.load(open(DDC))['data']
tags = {int(v['key']): v['tags'] for v in ch.values()}
cname = {int(v['key']): v['id'] for v in ch.values()}; ckey = {v['id'].lower(): int(v['key']) for v in ch.values()}
iname = lambda i: dd.get(str(i), {}).get('name', str(i))
legend = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
augn = {int(k): v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/src/data/augment-names.json'))).items()}
def load(p):
    with (gzip.open(p) if p.endswith('.gz') else open(p)) as f: return json.load(f)
dmg = lambda st, k: st.get(f'{k}DamageDealtToChampions', 0)
# Nico 2026-12-11 (no class generalizations): enemy tanks and marksmen are judged by what they built, and buyers are
# pooled by their champion's measured build style, not Riot's tags. BY=class keeps the old tag-based counts.
BY_CLASS = os.environ.get('BY') == 'class'
DMG_STATS = ('FlatPhysicalDamageMod', 'FlatMagicDamageMod', 'PercentAttackSpeedMod', 'FlatCritChanceMod')
def kinds_of(i):
    st = dd.get(str(i), {}).get('stats', {})
    return {k for k in DMG_STATS if st.get(k)}
def legs_of(st):
    return [i for i in ({st.get(f'item{k}', 0) % 10000 for k in range(7)} - {0}) if legend(i)]
def defensive(st):  # half or more finished legendaries without a damage stat; None with no legendary
    l = legs_of(st)
    return None if not l else 2 * sum(1 for i in l if not kinds_of(i)) >= len(l)
def attacker(st):  # more than half of the finished legendaries carry attack speed or crit; None with no legendary
    l = legs_of(st)
    return None if not l else 2 * sum(1 for i in l if kinds_of(i) & {'PercentAttackSpeedMod', 'FlatCritChanceMod'}) > len(l)
def is_tank(q):
    d = None if BY_CLASS else defensive(q.get('stats', {}))
    return ('Tank' in tags.get(q['championId'], [])) if d is None else d
def is_mark(q):
    d = None if BY_CLASS else attacker(q.get('stats', {}))
    return ('Marksman' in tags.get(q['championId'], [])) if d is None else d
rows = []
for fn in sorted(os.listdir(os.path.join(A, 'games'))):
    gid = fn.split('.')[0]
    try: g = load(os.path.join(A, 'games', fn))
    except Exception: continue
    tp = os.path.join(A, 'timelines', gid + '.json.gz')
    tl = load(tp) if os.path.exists(tp) else None
    ps = g['participants']; team = {p['participantId']: p['teamId'] for p in ps}
    buys = defaultdict(list); gold = []
    if tl:
        for fr in tl['frames']:
            gt = defaultdict(int)
            for pid, pf in fr['participantFrames'].items(): gt[team.get(int(pid))] += pf.get('totalGold', 0)
            gold.append(gt)
            for e in fr['events']:
                if e.get('type') == 'ITEM_PURCHASED' and e.get('participantId'):
                    buys[e['participantId']].append((e['timestamp'] / 60000, e['itemId'] % 10000))
    dur = g.get('gameDuration', 0); dur = dur / 60 if dur > 200 else dur
    for p in ps:
        st = p.get('stats', {})
        foes = [q for q in ps if q['teamId'] != p['teamId']]; mates = [q for q in ps if q['teamId'] == p['teamId'] and q is not p]
        share = lambda qs: sum(dmg(q['stats'], 'magic') for q in qs) / max(1, sum(dmg(q['stats'], 'magic') + dmg(q['stats'], 'physical') + dmg(q['stats'], 'true') for q in qs))
        legs = [(t, i) for t, i in buys.get(p['participantId'], []) if legend(i)]
        first = {}
        for k, (t, i) in enumerate(legs):
            if i not in first: first[i] = (k + 1, t)
        at = {}
        for i, (k, t) in first.items():
            m = min(int(t), len(gold) - 1) if gold else None
            at[i] = (k, None if m is None else (gold[m][p['teamId']] - sum(v for tm, v in gold[m].items() if tm != p['teamId'])) / 1000)
        rows.append(dict(champ=p['championId'], win=bool(st.get('win')), items={st.get(f'item{k}', 0) % 10000 for k in range(7)} - {0},
                         augs={st.get(f'playerAugment{k}', 0) for k in range(1, 7)} - {0}, at=at,
                         c=dict(emag=share(foes), amag=share(mates), etank=sum(is_tank(q) for q in foes),
                                emark=sum(is_mark(q) for q in foes), len=dur),
                         defensive=defensive(st), mag=dmg(st, 'magic') / max(1, dmg(st, 'magic') + dmg(st, 'physical') + dmg(st, 'true'))))
by = defaultdict(list)
for r in rows: by[r['champ']].append(r)
# a champion's style, measured on its own players: Tank when most of them finish a defensive build, else AP or AD by
# the magic share of their damage to champions (BY=class: Riot's first tag, as before)
def style_of(c):
    rs = by.get(c, [])
    if BY_CLASS or not rs: return tags.get(c, [''])[0]
    d = [r['defensive'] for r in rs if r['defensive'] is not None]
    if d and sum(d) * 2 > len(d): return 'Tank'
    return 'AP' if statistics.mean(r['mag'] for r in rs) > 0.5 else 'AD'
STYLE = {c: style_of(c) for c in set(tags) | set(by)}
base = {c: {k: statistics.mean(r['c'][k] for r in rs) for k in rs[0]['c']} for c, rs in by.items()}
arate = {c: Counter(a for r in rs for a in r['augs']) for c, rs in by.items()}
KEYS = ('emag', 'amag', 'etank', 'emark', 'len')
def ms(x):
    return (statistics.mean(x), statistics.stdev(x) / len(x) ** .5) if len(x) > 1 else ((x[0], float('nan')) if x else (float('nan'), float('nan')))
def profile(item, role=None):
    h = [r for r in rows if item in r['items'] and (role is None or STYLE.get(r['champ'], '') == role)]
    out = dict(n=len(h), wins=sum(r['win'] for r in h))
    for k in KEYS:
        d = [r['c'][k] - base[r['champ']][k] for r in h]
        out[k] = ms(d)
        hi = [r['win'] for r, x in zip(h, d) if x > 0]; lo = [r['win'] for r, x in zip(h, d) if x <= 0]
        out[k + '_split'] = (len(hi), 100 * statistics.mean(hi) if hi else float('nan'), len(lo), 100 * statistics.mean(lo) if lo else float('nan'))
    s = [r['at'][item] for r in h if item in r['at']]
    out['slot'] = ms([x[0] for x in s]); out['gold'] = ms([x[1] for x in s if x[1] is not None])
    exp = Counter(); obs = Counter()
    for r in h:
        n = len(by[r['champ']])
        for a, c in arate[r['champ']].items(): exp[a] += c / n
        for a in r['augs']: obs[a] += 1
    out['augs'] = sorted(((augn.get(a, str(a)), a, obs[a], round(exp[a], 1), round(obs[a] / max(exp[a], .01), 1), round((obs[a] - exp[a]) / math.sqrt(max(exp[a], .5)), 1))
                          for a in obs if obs[a] >= 3 and (obs[a] - exp[a]) / math.sqrt(max(exp[a], .5)) >= 2.5), key=lambda x: -x[5])[:5]
    return out
def did(p, q, k):
    a, b = p[k + '_split'], q[k + '_split']
    if min(a[0], a[2], b[0], b[2]) < 5: return None
    se = lambda s: math.sqrt(sum(w * (100 - w) / max(n, 1) for n, w in ((s[0], s[1]), (s[2], s[3]))))
    return round((a[1] - a[3]) - (b[1] - b[3]), 1), round(math.sqrt(se(a) ** 2 + se(b) ** 2), 1)
judged = json.load(open(JUDGED)); log = json.load(open(LOG))
pairs = []
order = ['zeri'] + [c for c in judged if c != 'zeri']
for c in order:
    for r in judged[c]['rare']:
        if r.get('rep_id') and r.get('clear'): pairs.append((c, r['id'], r['rep_id'], 'top15'))
ids = {}
for k in sorted(dd, key=int, reverse=True): ids[iname(int(k)).lower()] = int(k) % 10000
for c, frm, to, *_ in log['added']:
    f, t = ids.get(frm.lower()), ids.get(to.lower())
    if f and t and (c, t, f, 'top15') not in pairs: pairs.append((c, t, f, 'card swap'))
res = []
seen = {}
for c, rare, card, src in pairs:
    role = STYLE.get(ckey.get(c, -1), '')
    for it in (rare, card):
        if (it, role) not in seen: seen[it, role] = profile(it, role)
    p, q = seen[rare, role], seen[card, role]
    own = [r for r in by.get(ckey.get(c, -1), [])]
    own_n = (sum(rare in r['items'] for r in own), sum(r['win'] for r in own if rare in r['items']), sum(card in r['items'] for r in own), sum(r['win'] for r in own if card in r['items']))
    flags = []
    for k in KEYS + ('slot', 'gold'):
        (m1, s1), (m2, s2) = p[k], q[k]
        if math.isnan(s1) or math.isnan(s2): continue
        z = (m1 - m2) / math.sqrt(s1 ** 2 + s2 ** 2 + 1e-9)
        if abs(z) >= 3: flags.append((k, round(m1 - m2, 3), round(z, 1)))
    wins = {k: did(p, q, k) for k in KEYS}
    res.append(dict(champ=c, src=src, role=role, own=own_n, rare=iname(rare), card=iname(card), rare_n=p['n'], card_n=q['n'], flags=flags,
                    win_split={k: v for k, v in wins.items() if v and abs(v[0]) >= 2 * v[1]}, rare_augs=p['augs'], card_augs=q['augs'],
                    rare_prof={k: [round(x, 3) for x in p[k]] for k in KEYS + ('slot', 'gold')},
                    card_prof={k: [round(x, 3) for x in q[k]] for k in KEYS + ('slot', 'gold')}))
json.dump(res, open(OUT, 'w'), indent=1)
# every (role, item) with 20+ holders, for the card-swap screen (research/card-slots/slot_swaps_rare.py)
allp = {}
for role in sorted({v for v in STYLE.values() if v}) + [None]:
    for it in sorted({i for r in rows if role is None or STYLE.get(r['champ'], '') == role for i in r['items'] if legend(i)}):
        p = profile(it, role)
        if p['n'] >= 20: allp[f'{role or "All"}:{it}'] = {k: p[k] for k in ('n', 'emag', 'emark', 'etank', 'augs')}
json.dump(allp, open(os.path.join(os.path.dirname(OUT), 'item-circumstances.json'), 'w'))
json.dump({str(c): v for c, v in STYLE.items()}, open(os.path.join(os.path.dirname(OUT), 'champion-styles.json'), 'w'), indent=0)
LBL = dict(emag='enemy magic share', amag='ally magic share', etank='enemy tanks', emark='enemy marksmen', len='game min', slot='buy slot', gold='team gold lead k')
for r in res:
    if r['champ'] != 'zeri' and r['src'] == 'card swap' and not r['flags'] and not r['win_split'] and not r['rare_augs']: continue
    o = r['own']; print(f"{r['champ']:12s} {r['rare']} ({r['rare_n']} {r['role']} holders; this champ {o[0]}, {o[1]} wins) vs {r['card']} ({r['card_n']}; this champ {o[2]}, {o[3]} wins) [{r['src']}]")
    for k, d, z in r['flags']: print(f"    holders differ: {LBL[k]} {d:+.2f} (z {z:+.1f})")
    for k, (d, se) in r['win_split'].items(): print(f"    win lead depends on {LBL[k]}: high minus low {d:+.1f} +- {se:.1f} pts vs card item")
    for a in r['rare_augs']: print(f"    augment {a[0]}: {a[2]} holders vs {a[3]} expected (x{a[4]}, z {a[5]})")
