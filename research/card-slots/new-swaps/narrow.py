"""Narrow the 330 card-swap candidates (research/hidden-issues/round5/card-swap-candidates.txt, addcheck.py) to the
swaps that hold up. Research only: never writes card-slot-swaps.json.

Run from a checkout of DeepARAM (origin/main), with:
    python3 narrow.py <cards-before-swaps.json> <arch.json> <out dir>
  cards-before-swaps.json: cd web && npx vite-node --config vitest.config.ts scripts/dump-cards.ts <out> none
  arch.json: build_archive.py on the owner archive (one row per player-game, owner flag, no account data)

Steps (counts in <out>/counts.json, every candidate's fate in <out>/candidates.csv):
 0. the 330: addcheck.py's loop exactly (recheck_swaps.py check() = keep, best real gap per card item)
 1. pick floor: 2%+; 1-2% needs 3 SE and 2 pts on augment-free games (free gap / free SE >= 3 and free gap >= 2;
    recheck_swaps.py only asks all-games z >= 3 there)
 2. the generator's own gates that addcheck.py skipped (slot_swaps_rare.py): one card slot per replacement item
    (largest augment-free gap first, existing swaps' replacements taken), role pair / limit group against the card
    WITH its swaps (existing + accepted), card's damage type, crit fit, support-only items, items whose stacks the
    simulator undercounts are never swapped out
 3. who buys it / when (owner archive, Nico's own rows left out):
    a. buy slot from the champion's own buyers (8+), not the all-champion slot item-buy-slot.json falls back to:
       the replacement may not come 2+ slots later than the card item
    b. enemy-team and augment screen redone on today's archive without the owner, keyed by the champion's measured
       style (the file the gate reads is keyed AP/AD/Tank but looked up by Riot tag, so non-tanks only ever see All)
 4. archive before/after per survivor (held-out: AramHex numbers never saw these games): non-owner players of the
    champion who ended with the replacement and not the card item vs the reverse, raw and within number of finished
    legendaries (game length / when). The engine harness run (before_after.ts) is separate: run_engine.sh.
"""
import csv, json, math, os, re, statistics, sys, glob
from collections import defaultdict, Counter

CARDS, ARCH, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
R = os.getcwd()
b = lambda i: int(i) % 10000

# ---- recheck_swaps.py's check() and data, exposed the way addcheck.py does it
src = open('research/card-slots/recheck_swaps.py').read()
src = src.replace('    rows, out = [], {}\n    for cid, m in cur["champions"].items():',
                  '    globals().update(locals())\n    return\n    rows, out = [], {}\n    for cid, m in cur["champions"].items():')
src = src.replace('if __name__ == "__main__":', 'if False:')
g = {'__file__': os.path.join(R, 'research/card-slots/recheck_swaps.py'), '__name__': 'rs'}
exec(compile(src, 'rs', 'exec'), g)
# AG_CACHE=<file>: augment groups fetched for candidate pairs are kept in that file (seeded from aug-groups.json) and saved
# after each fetch, so a run cut short resumes instead of fetching every pair again (each takes ~15 s)
if os.environ.get('AG_CACHE'):
    _AG = g['AG']
    if not os.path.exists(os.environ['AG_CACHE']):
        import shutil; shutil.copy(_AG.OUT, os.environ['AG_CACHE'])
    _AG.OUT = os.environ['AG_CACHE']
    _refresh = _AG.refresh
    def _saving(pairs, by_champ, patches):
        left = _refresh(pairs, by_champ, patches); _AG.save(pairs, patches); return left
    _AG.refresh = _saving
    # AG_OFFLINE=1: no fetches; a pair with no cached groups gets no augment-group waiver (stays dropped as augment-led)
    if os.environ.get('AG_OFFLINE'): _AG.refresh = lambda pairs, by_champ, patches: list(by_champ)
g['main'](CARDS, True)
CHECK, LEAD, PICKS, CLASH, NAME, ALIAS, CARD = (g[k] for k in ('check', 'lead', 'picks', 'clash', 'name', 'alias_of', 'card_of'))
AF, SLOT, ROLE_OF = g['AF'], g['slot'], g['role_of']
cur = json.load(open('web/src/data/card-slot-swaps.json'))['champions']
dd = json.load(open(sorted(glob.glob('web/public/assets/dd/*/data/en_US/item.json'))[0]))['data']  # addcheck read 16.23.1
leg = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0) >= 2200 and not dd.get(str(i), {}).get('into')

def free_se(cid, f, l, se):
    h = AF.get(cid, {}).get('hold', {})
    A, C = h.get(str(b(l)), [0, 0]), h.get(str(b(f)), [0, 0])
    return se / max(0.3, 1 - max(A[0], C[0])) ** 0.5

# ---- step 0: addcheck.py's loop
cands = []
for cid, card in CARD.items():
    have = cur.get(cid, {})
    for f in card:
        if not leg(f) or str(f) in have: continue
        passing = []
        for l, pk in PICKS.get(cid, {}).items():
            if l in card or not leg(l) or pk < 0.01: continue
            v, why, num = CHECK(cid, f, l)
            if v != 'keep': continue
            on = [i for i in card if i != f]
            if any(CLASH(ALIAS.get(cid, cid), l, o) for o in on): continue
            passing.append((l, why, num))
        # best real gap first (max() keeps the first of equal gaps, as the old loop did); the rest wait for NEXT_BEST
        passing.sort(key=lambda x: -x[2]['gap'])
        if passing:
            l, why, num = passing[0]
            fse = free_se(cid, f, l, num['se'])
            cands.append(dict(cid=cid, champion=ALIAS.get(cid, cid), f=b(f), l=b(l), card_item=NAME(f), replacement=NAME(l),
                              pick=num['pick'], gap=num['gap'], se=num['se'], z=num['z'], free_gap=num['free_gap'],
                              free_se=round(fse, 2), free_z=round(num['free_gap'] / fse, 1) if fse else None,
                              slot_card=num['slots'][0], slot_rep=num['slots'][1], fate='', why='',
                              alts=[b(x[0]) for x in passing[1:]]))
counts = {'0 candidates (addcheck.py)': len(cands)}
print('step 0:', len(cands), 'candidates on', len({c['cid'] for c in cands}), 'champions')

def drop(c, step, why):
    c['fate'], c['why'] = step, why

# ---- step 1: pick floor + strict 1-2% bar
for c in cands:
    if c['pick'] < 2 and not (c['free_z'] >= 3 and c['free_gap'] >= 2 and c['z'] >= 3):
        drop(c, '1 pick floor', '1-2% of games without 3 SE + 2 pts augment-free')
alive = lambda: [c for c in cands if not c['fate']]
counts['1 after 2% floor / strict 1-2% bar'] = len(alive())
counts['1   of which 1-2% band'] = sum(c['pick'] < 2 for c in alive())

# ---- step 2: slot_swaps_rare.py's gates addcheck skipped
SIM_ITEMS = {v['id'] % 10000: v for v in json.load(open('simulator/data/items.json'))['items'].values() if v.get('id')}
roles = lambda i: set((SIM_ITEMS.get(b(i)) or {}).get('roles') or [])
EFFECTS = json.load(open('simulator/data/item_effects.json'))['items']
UNSTACKED = {b(k) for k, v in EFFECTS.items() if isinstance(v, dict) and re.search(r"stacks aren't counted|earlier fights aren't", v.get('note', ''))}
DD = json.load(open(sorted(glob.glob('web/public/assets/dd/*/data/en_US/item.json'))[-1]))['data']
def dmg(i):
    st = DD.get(str(b(i)), {}).get('stats', {})
    return {k for k, fl in (('ap', 'FlatMagicDamageMod'), ('ad', 'FlatPhysicalDamageMod')) if fl in st}
by_champ = defaultdict(list)
for c in alive(): by_champ[c['cid']].append(c)
for cid, cs in by_champ.items():
    card = CARD[cid]; alias = ALIAS.get(cid, cid)
    kinds = [k for i in card for k in dmg(i)]
    card_kind = {max(set(kinds), key=kinds.count)} if kinds else set()
    attack = any(roles(i) & {'crit', 'onhit', 'ap_onhit'} for i in card)
    support_card = sum(roles(i) == {'support'} for i in card) * 2 > len(card)
    have = cur.get(cid, {})
    used = {b(v) for v in have.values()}
    swapped = {int(k): b(v) for k, v in have.items()}
    for c in sorted(cs, key=lambda c: -c['free_gap']):
        f, l = c['f'], c['l']
        if f in UNSTACKED: drop(c, '2 generator gates', 'card item whose stacks the simulator undercounts'); continue
        if not support_card and roles(l) == {'support'}: drop(c, '2 generator gates', 'support-only item on a damage card'); continue
        if 'crit' in roles(l) and not attack: drop(c, '2 generator gates', 'crit item on a card without crit/on-hit'); continue
        if dmg(l) and not (dmg(l) & card_kind): drop(c, '2 generator gates', "not the card's damage type"); continue
        if l in {b(v) for v in have.values()}: drop(c, '2 generator gates', 'replacement already on the card through an existing swap'); continue
        if l in used: drop(c, '2 generator gates', 'replacement already takes another card slot (bigger augment-free gap)'); continue
        on = [swapped.get(i, i) for i in card if i != f]
        hit = next((o for o in on if CLASH(alias, l, o)), None)
        if hit is not None: drop(c, '2 generator gates', f'same role / limit as {NAME(hit)} on the card with its swaps'); continue
        used.add(l); swapped[f] = l
counts['2 after generator gates'] = len(alive())

# ---- step 3: who / when, owner archive without the owner
A = json.load(open(ARCH))
NO = [r for r in A if not r['owner']]
rows_c = defaultdict(list)
for r in NO: rows_c[r['c']].append(r)
own_rows_c = defaultdict(list)
for r in A: own_rows_c[r['c']].append(r)
pos_c, pos_all = defaultdict(lambda: defaultdict(list)), defaultdict(list)
for r in NO:
    for k, i in enumerate(r['leg']): pos_c[r['c']][i].append(k + 1); pos_all[i].append(k + 1)
med = lambda s: sorted(s)[len(s) // 2]
def own_slot(c, i):
    s = pos_c[c].get(i, [])
    return (med(s), len(s)) if len(s) >= 8 else (None, len(s))
def any_slot(c, i):
    s, n = own_slot(c, i)
    if s is not None: return s, 'own'
    return (med(pos_all[i]), 'all') if len(pos_all[i]) >= 30 else (None, None)

def style_of(c):
    rs = own_rows_c.get(c, [])
    if not rs: return ''
    if sum(r['defensive'] for r in rs) * 2 > len(rs): return 'Tank'
    return 'AP' if statistics.mean(r['mag'] for r in rs) > 0.5 else 'AD'
STYLE = {c: style_of(c) for c in own_rows_c}
base = {c: {k: statistics.mean(r[k] for r in rs) for k in ('emag', 'etank', 'emark')} for c, rs in rows_c.items() if rs}
arate = {c: Counter(a for r in rs for a in r['augs']) for c, rs in rows_c.items()}
_prof = {}
def profile(item, pool):
    if (item, pool) in _prof: return _prof[item, pool]
    h = [r for r in NO if item in r['final'] and (pool == 'All' or STYLE.get(r['c']) == pool)]
    out = {'n': len(h)}
    for k in ('emag', 'etank', 'emark'):
        d = [r[k] - base[r['c']][k] for r in h]
        out[k] = (statistics.mean(d), statistics.stdev(d) / len(d) ** .5) if len(d) > 1 else (0, 0)
    exp, obs = Counter(), Counter()
    for r in h:
        n = len(rows_c[r['c']])
        for a, cnt in arate[r['c']].items(): exp[a] += cnt / n
        for a in r['augs']: obs[a] += 1
    out['drivers'] = [(a, obs[a], round(obs[a] / max(exp[a], .01), 1), round((obs[a] - exp[a]) / math.sqrt(max(exp[a], .5)), 1))
                      for a in obs if obs[a] >= 0.14 * len(h) and obs[a] / max(exp[a], .01) >= 4 and (obs[a] - exp[a]) / math.sqrt(max(exp[a], .5)) >= 5]
    _prof[item, pool] = out
    return out
def situational(c, item):
    pool = STYLE.get(c, '')
    p = profile(item, pool) if pool else {'n': 0}
    if p['n'] < 20: pool, p = 'All', profile(item, 'All')
    if p['n'] < 20: return None, pool, p['n']
    z = lambda k: p[k][0] / p[k][1] if p[k][1] else 0
    if p['drivers']: return 'an augment drives it (14%+ of non-owner buyers)', pool, p['n']
    if z('emag') >= 3 and p['emag'][0] >= 0.03: return 'pays off vs magic damage', pool, p['n']
    if z('emark') >= 3: return 'pays off vs marksmen', pool, p['n']
    if z('etank') >= 3: return 'pays off vs tanks', pool, p['n']
    return None, pool, p['n']

def measures(c):
    ci = int(c['cid'])
    sf, nf = own_slot(ci, c['f']); sl, nl = own_slot(ci, c['l'])
    c.update(own_slot_card=sf, own_slot_rep=sl, own_n_card=nf, own_n_rep=nl)
    s_any, src = any_slot(ci, c['l']); c['rep_slot_noowner'] = s_any; c['rep_slot_src'] = src
    allbuy = [r for r in own_rows_c[ci] if c['l'] in r['final']]
    c['owner_share'] = round(sum(r['owner'] for r in allbuy) / len(allbuy), 2) if allbuy else None
    c['arch_buyers'] = len(allbuy)
    sit, pool, n = situational(ci, c['l'])
    c['situational'] = sit or ''; c['sit_pool'] = f'{pool}:{n}'
    c['late'] = (s_any or c['slot_rep'] or 0) >= 4
    gap_slots = (c['slot_card'] or 0) - (c['slot_rep'] or 0)
    c['earlier_by'] = gap_slots
    if c['fate']: return
    if sf is not None and sl is not None and sl - sf > 1:
        drop(c, '3 who/when', f"the champion's own buyers buy it later (slot {sl} vs {sf}; file slots {c['slot_rep']} vs {c['slot_card']})"); return
    if sit:
        drop(c, '3 who/when', f'{sit} (archive without the owner, {pool} pool, {n} buyers)'); return
for c in cands: measures(c)
counts['3 after who/when (own slot, situational)'] = len(alive())

# Extra candidates handed over by hand (env EXTRA="cid:card item:replacement,..."; 2026-12-24 Master Yi Essence Reaver for
# BotRK from hidden-issues round5 missed-items). The 330 and their verdicts stay as they are; each extra goes through
# recheck_swaps.py's check(), step 1, step 2 against the card with its existing swaps AND the survivors above, then step 3.
extras = []
def gate_one(cid, f, l, tag='extra'):
    v, why, num = CHECK(cid, f, l)
    fse = free_se(cid, f, l, num['se']) if 'se' in num else None
    c = dict(cid=cid, champion=ALIAS.get(cid, cid), f=f, l=l, card_item=NAME(f), replacement=NAME(l), pick=num['pick'],
             gap=num.get('gap'), se=num.get('se'), z=num.get('z'), free_gap=num.get('free_gap'), free_se=round(fse, 2) if fse else None,
             free_z=round(num['free_gap'] / fse, 1) if fse else None, slot_card=(num.get('slots') or [None, None])[0],
             slot_rep=(num.get('slots') or [None, None])[1], fate='', why='', extra=tag)
    extras.append(c)
    if v != 'keep': drop(c, '0 keep-gates (recheck_swaps.py)', why); measures(c); return c
    if c['pick'] < 2 and not (c['free_z'] >= 3 and c['free_gap'] >= 2 and c['z'] >= 3):
        drop(c, '1 pick floor', '1-2% of games without 3 SE + 2 pts augment-free'); measures(c); return c
    card = CARD[cid]; alias = ALIAS.get(cid, cid); have = cur.get(cid, {})
    kinds = [k for i in card for k in dmg(i)]
    card_kind = {max(set(kinds), key=kinds.count)} if kinds else set()
    attack = any(roles(i) & {'crit', 'onhit', 'ap_onhit'} for i in card)
    support_card = sum(roles(i) == {'support'} for i in card) * 2 > len(card)
    swapped = {int(k): b(v2) for k, v2 in have.items()}
    for k in alive() + [e for e in extras if not e['fate'] and e is not c]:
        if k['cid'] == cid: swapped[k['f']] = k['l']
    r2 = None
    if l in card or l in swapped.values(): r2 = 'replacement already on the card (card item or a swap)'
    elif f not in card: r2 = 'card item not on the card'
    elif str(f) in have or f in swapped: r2 = 'card item already swapped'
    elif f in UNSTACKED: r2 = 'card item whose stacks the simulator undercounts'
    elif not support_card and roles(l) == {'support'}: r2 = 'support-only item on a damage card'
    elif 'crit' in roles(l) and not attack: r2 = 'crit item on a card without crit/on-hit'
    elif dmg(l) and not (dmg(l) & card_kind): r2 = "not the card's damage type"
    else:
        on = [swapped.get(i, i) for i in card if i != f]
        hit = next((o for o in on if CLASH(alias, l, o)), None)
        if hit is not None: r2 = f'same role / limit as {NAME(hit)} on the card with its swaps'
    c['step2_card_with_swaps'] = [NAME(swapped.get(i, i)) for i in card]
    if r2: drop(c, '2 generator gates', r2)
    measures(c)
    print(f'{tag}:', c['champion'], c['card_item'], '->', c['replacement'], c['fate'] or 'passes 0-3', c['why'], num)
    return c
for x in filter(None, os.environ.get('EXTRA', '').split(',')):
    cid, f, l = x.split(':')
    gate_one(cid, b(f), b(l))
# NEXT_BEST=1 (2026-12-26): a card item whose best replacement failed steps 1-3 tries its next-best one, in order of real
# gap, through the same gates against the card with its swaps and every survivor so far, until one passes. Step 0 alone
# took the best gap per card item, so Annie's Rylai's Crystal Scepter for Shadowflame (+2.4, 22.6% of games) was never
# tried: Bloodletter's Curse led for Shadowflame and failed, already the replacement of Annie's Stormsurge.
# Card-item-level failures (stacks the simulator undercounts) end the search.
if os.environ.get('NEXT_BEST'):
    for c in list(cands):
        if not c['fate'] or 'stacks the simulator undercounts' in c['why']: continue
        for l in c.get('alts', []):
            if gate_one(c['cid'], c['f'], l, tag='next')['fate'] == '': break
cands += extras

# ---- step 4: held-out archive before/after
def nbin(r): return min(len(r['leg']), 6)
def h2h(c, strat):
    rs = rows_c.get(int(c['cid']), [])
    cells = defaultdict(lambda: ([], []))
    for r in rs:
        hasl, hasf = c['l'] in r['final'], c['f'] in r['final']
        if hasl == hasf: continue
        key = nbin(r) if strat else 0
        cells[key][0 if hasl else 1].append(1 if r['win'] else 0)
    return cells
def pool_cells(cell_lists):
    num = den = var = 0.0; na = nb = 0
    for cells in cell_lists:
        for L, F in cells.values():
            if not L or not F: continue
            a, bb = len(L), len(F); w = a * bb / (a + bb)
            pa, pb = sum(L) / a, sum(F) / bb; num += w * (pa - pb); den += w
            p = (sum(L) + sum(F)) / (a + bb); var += w * w * p * (1 - p) * (1 / a + 1 / bb); na += a; nb += bb
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), na, nb) if den else None
for c in cands:
    raw = h2h(c, False); st = h2h(c, True)
    L, F = raw[0] if 0 in raw else ([], [])
    c['ba_n_rep'], c['ba_win_rep'], c['ba_n_card'], c['ba_win_card'] = len(L), sum(L), len(F), sum(F)
    c['ba_raw'] = pool_cells([raw]); c['ba_strat'] = pool_cells([st])
    r = c['ba_strat']
    c['ba_flag'] = bool(r and r[0] + 2 * r[1] < 0)
surv = alive()
for nm, sel in (('survivors', surv), ('all 330', cands), ('dropped at 1-3', [c for c in cands if c['fate']]),
                ('survivors, replacement bought 2+ slots earlier', [c for c in surv if c['earlier_by'] >= 2]),
                ('survivors, late replacement (4th-6th)', [c for c in surv if c['late']]),
                ('survivors, 2%+', [c for c in surv if c['pick'] >= 2]), ('survivors, 1-2%', [c for c in surv if c['pick'] < 2]),
                ('existing shipped swaps (reference)', None)):
    if sel is None:
        ref = []
        for cid, m in cur.items():
            for f, l in m.items(): ref.append(dict(cid=cid, f=b(f), l=b(l)))
        sel = ref
    counts[f'4 before/after raw: {nm}'] = pool_cells([h2h(c, False) for c in sel])
    counts[f'4 before/after within legendary count: {nm}'] = pool_cells([h2h(c, True) for c in sel])
grp = defaultdict(list)
for c in surv: grp[c['replacement']].append(c)
counts['4 before/after by replacement item (survivors, within legendary count)'] = {k: (len(v), pool_cells([h2h(c, True) for c in v])) for k, v in sorted(grp.items(), key=lambda x: -len(x[1])) if len(v) >= 2}
counts['4 survivors with a clearly negative before/after (diff + 2 SE < 0, within legendary count)'] = sum(c['ba_flag'] for c in surv)
for c in cands: c['fate'] = c['fate'] or 'SURVIVES'
fields = ['champion', 'card_item', 'replacement', 'fate', 'why', 'pick', 'gap', 'se', 'z', 'free_gap', 'free_se', 'free_z', 'slot_card', 'slot_rep',
          'own_slot_card', 'own_n_card', 'own_slot_rep', 'own_n_rep', 'rep_slot_noowner', 'rep_slot_src', 'earlier_by', 'late', 'arch_buyers', 'owner_share',
          'situational', 'sit_pool', 'ba_n_rep', 'ba_win_rep', 'ba_n_card', 'ba_win_card', 'ba_raw', 'ba_strat', 'ba_flag', 'cid', 'f', 'l']
with open(os.path.join(OUT, 'candidates.csv'), 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=fields, extrasaction='ignore'); w.writeheader()
    for c in sorted(cands, key=lambda c: (c['fate'] != 'SURVIVES', c['champion'], c['card_item'])): w.writerow(c)
fate_why = Counter((c['fate'], re.sub(r' \(.*', '', re.sub(r'as .* on the card', 'as X on the card', c['why']))) for c in cands if c['fate'] != 'SURVIVES')
counts['drop reasons'] = {f'{k[0]}: {k[1]}': v for k, v in sorted(fate_why.items())}
counts['survivor champions'] = len({c['cid'] for c in surv})
json.dump(counts, open(os.path.join(OUT, 'counts.json'), 'w'), indent=1)
json.dump({'champions': {cid: {str(c['f']): c['l'] for c in surv if c['cid'] == cid} for cid in sorted({c['cid'] for c in surv})}},
          open(os.path.join(OUT, 'survivor-swaps.json'), 'w'), indent=0)
for k, v in counts.items(): print(k, v)
