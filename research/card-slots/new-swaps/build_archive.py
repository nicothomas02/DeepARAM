"""Owner archive -> one row per player-game (no account data kept): champion, win, owner flag, final items,
legendary completion order (timeline ITEM_PURCHASED minus ITEM_UNDO), game minutes, enemy champions, augments.
    python3 build_archive.py <archive dir> <dd item.json> <out.json>"""
import json, gzip, os, sys
A, DD, OUT = sys.argv[1:4]
dd = json.load(open(DD))['data']
# held forms fold into the item bought (Seraph's Embrace -> Archangel's Staff, Fimbulwinter -> Winter's Approach), as the
# site's boughtForm does (web/src/data/item-transforms.json); Mayhem copies (12xxxx) into the plain id
TRANSFORMED = {int(k): v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'web', 'src', 'data', 'item-transforms.json'))).items()}
b = lambda i: TRANSFORMED.get(int(i) % 10000, int(i) % 10000)
def legend(i):
    v = dd.get(str(b(i)), {})
    # an item that only transforms (Archangel's Staff -> Seraph's Embrace) is finished too
    return v.get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in v.get('tags', []) and (not v.get('into') or b(i) in TRANSFORMED.values())
owner = json.load(open(os.path.join(A, 'meta.json'))).get('puuid')
rows = []
for fn in sorted(os.listdir(os.path.join(A, 'games'))):
    op = gzip.open if fn.endswith('.gz') else open
    try:
        g = json.load(op(os.path.join(A, 'games', fn)))
        t = json.load(op(os.path.join(A, 'timelines', fn)))
    except Exception:
        continue
    ids = {pi['participantId']: (pi.get('player') or {}).get('puuid') for pi in g.get('participantIdentities', [])}
    seq = {}
    for f in t.get('frames', []):
        for e in f.get('events', []):
            pid = e.get('participantId')
            if e['type'] == 'ITEM_PURCHASED':
                seq.setdefault(pid, []).append(b(e['itemId']))
            elif e['type'] == 'ITEM_UNDO':
                s = seq.get(pid, [])
                x = b(e.get('beforeId') or 0)
                if x and x in s: s.reverse(); s.remove(x); s.reverse()
    team = {}
    for p in g['participants']: team.setdefault(p['teamId'], []).append(p['championId'])
    ps = g['participants']
    dmg = lambda st, k: st.get(f'{k}DamageDealtToChampions', 0)
    share = lambda qs: sum(dmg(q['stats'], 'magic') for q in qs) / max(1, sum(dmg(q['stats'], k) for q in qs for k in ('magic', 'physical', 'true')))
    KS = ('FlatPhysicalDamageMod', 'FlatMagicDamageMod', 'PercentAttackSpeedMod', 'FlatCritChanceMod')
    kinds = lambda i: {k for k in KS if dd.get(str(i), {}).get('stats', {}).get(k)}
    def legs(st): return [i for i in ({b(st.get(f'item{k}', 0)) for k in range(7)} - {0}) if legend(i)]
    def tank(q):  # circumstances.py: half or more finished legendaries without a damage stat
        l = legs(q['stats']); return bool(l) and 2 * sum(1 for i in l if not kinds(i)) >= len(l)
    def mark(q):  # more than half carry attack speed or crit
        l = legs(q['stats']); return bool(l) and 2 * sum(1 for i in l if kinds(i) & {'PercentAttackSpeedMod', 'FlatCritChanceMod'}) > len(l)
    for p in g['participants']:
        st = p.get('stats', {}); pid = p['participantId']
        order = []
        for i in seq.get(pid, []):
            if legend(i) and i not in order: order.append(i)
        augs = [st.get(f'playerAugment{k}', 0) for k in range(1, 7)]
        foes = [q for q in ps if q['teamId'] != p['teamId']]
        mag = dmg(st, 'magic') / max(1, sum(dmg(st, k) for k in ('magic', 'physical', 'true')))
        rows.append(dict(emag=round(share(foes), 4), etank=sum(map(tank, foes)), emark=sum(map(mark, foes)), mag=round(mag, 3), defensive=tank(p),
                         game=g['gameId'], c=p['championId'], win=bool(st.get('win')), owner=owner is not None and ids.get(pid) == owner,
                         final=sorted({b(st.get(f'item{k}', 0)) for k in range(7)} - {0}), leg=order,
                         minutes=round(g.get('gameDuration', 0) / (60 if g.get('gameDuration', 0) > 200 else 1), 1),
                         enemies=[c for tid, cs in team.items() if tid != p['teamId'] for c in cs], augs=[a for a in augs if a]))
json.dump(rows, open(OUT, 'w'))
print(len(rows), 'player-games,', sum(r['owner'] for r in rows), 'owner rows,', len({r['game'] for r in rows}), 'games')
