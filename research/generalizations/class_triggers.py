"""Class vs items (Nico 2026-12-11: "make sure generalizations aren't being made like champ classes since builds and
specific items/augments change it"). For each engine trigger that counts enemies by Riot class/subclass, compare it with
a count from what the enemies actually hold at minute M (archive purchase timelines), on what the trigger is meant to
predict (that team's real output in the game). Hybrid = items once an enemy has a legendary, else class.
    python3 class_triggers.py <archive dir> <champions/tags.json> <dd item.json> [minute]
"""
import json, gzip, os, sys, math, statistics as st
from collections import defaultdict
A, TAGS, DDI = sys.argv[1:4]; M = float(sys.argv[4]) if len(sys.argv) > 4 else 12
tags = json.load(open(TAGS)); dd = json.load(open(DDI))['data']
byid = {v['id']: v for v in tags['champions'].values()}
def arch(cid):
    t = byid.get(cid) or {}
    return set(t.get('subclasses') or t.get('classes') or [])
leg = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in dd.get(str(i), {}).get('tags', [])
stat = lambda i: dd.get(str(i), {}).get('stats', {})
attack = lambda i: any(k in stat(i) for k in ('PercentAttackSpeedMod', 'FlatCritChanceMod'))
defensive = lambda i: sum(k in stat(i) for k in ('FlatArmorMod', 'FlatSpellBlockMod', 'FlatHPPoolMod')) >= 1 and not any(k in stat(i) for k in ('FlatPhysicalDamageMod', 'FlatMagicDamageMod', 'PercentAttackSpeedMod'))
rows = []; ccmin = defaultdict(list)
for fn in os.listdir(os.path.join(A, 'games')):
    gid = fn.split('.')[0]
    tp = os.path.join(A, 'timelines', gid + '.json.gz')
    if not os.path.exists(tp): continue
    try: g = json.load(gzip.open(os.path.join(A, 'games', fn))); tl = json.load(gzip.open(tp))
    except Exception: continue
    dur = g['gameDuration'] / 60 if g['gameDuration'] > 200 else g['gameDuration']
    if dur < M + 3: continue
    held = defaultdict(list)
    for fr in tl['frames']:
        for e in fr['events']:
            if e.get('type') == 'ITEM_PURCHASED' and e['timestamp'] / 60000 <= M and leg(e['itemId'] % 10000): held[e['participantId']].append(e['itemId'] % 10000)
    for p in g['participants']: ccmin[p['championId']].append(p['stats'].get('timeCCingOthers', 0) / dur)
    for team in (100, 200):
        ps = [p for p in g['participants'] if p['teamId'] == team]
        s = lambda k: sum(p['stats'].get(k, 0) for p in ps)
        tot = s('totalDamageDealtToChampions') or 1
        rows.append(dict(ps=[(p['championId'], held[p['participantId']]) for p in ps], phys=s('physicalDamageDealtToChampions') / tot,
                         cc=s('timeCCingOthers') / dur, tank=(s('damageSelfMitigated') + s('totalDamageTaken')) / dur / 5))
cc_med = {c: st.median(v) for c, v in ccmin.items() if len(v) >= 5}
cut = sorted(cc_med.values())[int(len(cc_med) * 0.8)]
def report(name, fires, outcome):
    on = [outcome(r) for r in rows if fires(r)]; off = [outcome(r) for r in rows if not fires(r)]
    if len(on) < 5 or len(off) < 5: print(f'  {name}: fires {len(on)}'); return
    d = st.mean(on) - st.mean(off); se = math.sqrt(st.pvariance(on) / len(on) + st.pvariance(off) / len(off))
    print(f'  {name:42s} fires {len(on)/len(rows):5.1%}  outcome on {st.mean(on):.3f} off {st.mean(off):.3f}  diff {d:+.3f} +- {se:.3f} (z {d/se:.1f})')
def agree(a, b): return sum(a(r) == b(r) for r in rows) / len(rows)
print(f'{len(rows)} team-games, items as held at minute {M:g}\n')
# 1. "Vs auto attacks" (proven armor swap; enemyAnswers trigger): 2+ marksmen
cls_mk = lambda r: sum('Marksman' in arch(c) for c, _ in r['ps']) >= 2
itm_mk = lambda r: sum(sum(attack(i) for i in h) >= 1 for _, h in r['ps']) >= 2
hyb_mk = lambda r: sum((sum(attack(i) for i in h) >= 1) if h else ('Marksman' in arch(c)) for c, h in r['ps']) >= 2
print('Vs auto attacks -> outcome: team physical share of champion damage')
for n, f in (('class: 2+ Marksman', cls_mk), ('items: 2+ with an attack-speed/crit legendary', itm_mk), ('hybrid (class until first legendary)', hyb_mk)): report(n, f, lambda r: r['phys'])
print(f'  agreement class vs hybrid {agree(cls_mk, hyb_mk):.1%}\n')
# 2. "Vs heavy crowd control" (ccCounters): 3+ Catcher/Vanguard
cls_cc = lambda r: sum(bool(arch(c) & {'Catcher', 'Vanguard'}) for c, _ in r['ps']) >= 3
dat_cc = lambda r: sum(cc_med.get(c, 0) >= cut for c, _ in r['ps']) >= 2
dat_cc3 = lambda r: sum(cc_med.get(c, 0) >= cut for c, _ in r['ps']) >= 3
print(f'Vs heavy crowd control -> outcome: team CC seconds per minute (measured cut {cut:.2f} s/min per champion, top fifth)')
for n, f in (('class: 3+ Catcher/Vanguard', cls_cc), ('measured: 2+ top-fifth CC champions', dat_cc), ('measured: 3+ top-fifth CC champions', dat_cc3)): report(n, f, lambda r: r['cc'])
print(f'  agreement class vs measured(2+) {agree(cls_cc, dat_cc):.1%}\n')
# 3. Tanky enemies (Weapon of Destiny table, Knight's Vow front line): count of Vanguard/Warden/Juggernaut
cls_tk = lambda r: sum(bool(arch(c) & {'Vanguard', 'Warden', 'Juggernaut'}) for c, _ in r['ps']) >= 2
itm_tk = lambda r: sum(sum(defensive(i) for i in h) >= 1 for _, h in r['ps']) >= 2
hyb_tk = lambda r: sum((sum(defensive(i) for i in h) >= 1) if h else bool(arch(c) & {'Vanguard', 'Warden', 'Juggernaut'}) for c, h in r['ps']) >= 2
print('2+ tanky enemies -> outcome: damage taken + mitigated per minute per player')
for n, f in (('class: 2+ Vanguard/Warden/Juggernaut', cls_tk), ('items: 2+ with a defensive legendary', itm_tk), ('hybrid', hyb_tk)): report(n, f, lambda r: r['tank'])
print(f'  agreement class vs hybrid {agree(cls_tk, hyb_tk):.1%}')
print('\nWhich adds information beyond the other (outcome diff inside each cell):')
def cell(name, a, b, out):
    for av in (True, False):
        on = [out(r) for r in rows if a(r) == av and b(r)]; off = [out(r) for r in rows if a(r) == av and not b(r)]
        if len(on) > 5 and len(off) > 5:
            d = st.mean(on) - st.mean(off); se = math.sqrt(st.pvariance(on) / len(on) + st.pvariance(off) / len(off))
            print(f'  {name} | other={av}: {d:+.3f} +- {se:.3f} ({len(on)} vs {len(off)})')
# stricter item rule: an enemy's legendaries mostly attack items (first legendary an attack item)
first_atk = lambda r: sum((attack(h[0]) if h else 'Marksman' in arch(c)) for c, h in r['ps']) >= 2
report('hybrid strict (first legendary attack; class before)', first_atk, lambda r: r['phys'])
cell('class given strict-hybrid', first_atk, cls_mk, lambda r: r['phys'])
cell('strict-hybrid given class', cls_mk, first_atk, lambda r: r['phys'])
cell('class CC given measured', dat_cc, cls_cc, lambda r: r['cc'])
cell('measured CC given class', cls_cc, dat_cc, lambda r: r['cc'])
first_def = lambda r: sum((defensive(h[0]) if h else bool(arch(c) & {'Vanguard', 'Warden', 'Juggernaut'})) for c, h in r['ps']) >= 2
report('tanky strict (first legendary defensive; class before)', first_def, lambda r: r['tank'])
cell('class tank given strict', first_def, cls_tk, lambda r: r['tank'])
cell('strict tank given class', cls_tk, first_def, lambda r: r['tank'])
