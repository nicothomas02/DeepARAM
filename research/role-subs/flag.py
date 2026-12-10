"""Role substitutes from real purchases + engine paths that hold both (Nico 12-10).

Pair test (archive, all 10 players, final legendaries): observed players holding both A and B vs expected under
independence WITHIN each champion (sum over champions of n_c * p(A|c) * p(B|c)). A substitute pair: expected >= 8,
observed/expected <= MAX_LIFT. A champion is exempt when its own players combine them (>= 2 holders and lift >= 0.8).
Then counts engine paths (paths.ts dump) and site card paths holding both members.

    python3 flag.py archive-players.json paths.jsonl card.json item.json champion-ids.json out.json
"""
import json, sys, math, glob, os
from collections import defaultdict, Counter
arch, paths_glob, card_path, dd_path, ids_path, out = sys.argv[1:7]
MAX_LIFT = 0.35
dd = json.load(open(dd_path))['data']
nm = lambda i: dd.get(str(i), {}).get('name', str(i))
alias = {v: k for k, v in json.load(open(ids_path)).items()}
def legendary(i):
    it = dd.get(str(i)); return bool(it) and it.get('gold', {}).get('total', 0) >= 2000 and 'Boots' not in it.get('tags', [])
rows = [r for r in json.load(open(arch)) if r.get('items_in_order')]
by_c = defaultdict(list)
for r in rows:
    s = {i % 10000 for i in r['items_in_order'] if legendary(i % 10000)}
    if len(s) >= 3: by_c[r['champion_id']].append((s, r['win'], [i % 10000 for i in r['items_in_order'] if legendary(i % 10000)]))
O = Counter(); E = defaultdict(float); Oc = defaultdict(Counter); Ec = defaultdict(lambda: defaultdict(float))
for c, ps in by_c.items():
    n = len(ps); cnt = Counter(i for s, _, _ in ps for i in s)
    items = [i for i in cnt if cnt[i] >= 2]
    for s, _, _ in ps:
        its = sorted(i for i in s if i in cnt)
        for x in range(len(its)):
            for y in range(x + 1, len(its)): O[(its[x], its[y])] += 1; Oc[c][(its[x], its[y])] += 1
    for x in range(len(items)):
        for y in range(x + 1, len(items)):
            a, b = sorted((items[x], items[y])); e = cnt[a] * cnt[b] / n
            E[(a, b)] += e; Ec[c][(a, b)] = e
slot = defaultdict(list)
for ps in by_c.values():
    for _, _, order in ps:
        for k, i in enumerate(order): slot[i].append(k + 1)
med = lambda i: sorted(slot[i])[len(slot[i]) // 2] if slot[i] else None
subs = {}
for p, e in E.items():
    if e >= 8 and O[p] / e <= MAX_LIFT:
        subs[p] = dict(obs=O[p], exp=round(e, 1), lift=round(O[p] / e, 2), z=round((O[p] - e) / math.sqrt(e), 1), slots=(med(p[0]), med(p[1])))
def exempt(cid, p):
    o, e = Oc[cid].get(p, 0), Ec[cid].get(p, 0)
    return o >= 2 and e > 0 and o / e >= 0.8
def kind(i):
    st = dd.get(str(i), {}).get('stats', {})
    if 'FlatMagicDamageMod' in st: return 'AP'
    if 'FlatCritChanceMod' in st: return 'crit'
    if 'PercentAttackSpeedMod' in st: return 'AS'
    if 'FlatPhysicalDamageMod' in st: return 'AD'
    return 'tank'
ROLE = os.environ.get('ROLE', 'same')
for p in list(subs):
    same = kind(p[0]) == kind(p[1]) and None not in subs[p]['slots'] and abs(subs[p]['slots'][0] - subs[p]['slots'][1]) <= 1
    subs[p]['same_role'] = same
    if (ROLE == 'same') != same: del subs[p]
print(f'ROLE={ROLE}')
print(f'{len(subs)} substitute pairs (pooled within-champion lift <= {MAX_LIFT}, expected >= 8)')
for p, v in sorted(subs.items(), key=lambda kv: kv[1]['z'])[:25]:
    print(f'  {nm(p[0])} / {nm(p[1])}: {v["obs"]} vs {v["exp"]} expected (lift {v["lift"]}), median slots {v["slots"]}')
cid_of = {a: c for c, a in alias.items()}
# site card paths
card = json.load(open(card_path))
card_flags = []
for a, path in card.items():
    s = sorted(set(path))
    for x in range(len(s)):
        for y in range(x + 1, len(s)):
            p = (s[x], s[y])
            if p in subs and not exempt(cid_of.get(a), p): card_flags.append((a, nm(p[0]), nm(p[1])))
print(f'\nsite card paths holding a pair: {len(card_flags)} / {len(card)} champions'); print(' ', card_flags[:40])
# engine paths in game
flags = defaultdict(lambda: Counter()); states = Counter(); owned_case = Counter(); fresh_case = Counter()
for f in glob.glob(paths_glob):
    for l in open(f):
        r = json.loads(l); states[r['champ']] += 1
        s = sorted(set(r['path']))
        for x in range(len(s)):
            for y in range(x + 1, len(s)):
                p = (s[x], s[y])
                if p not in subs or exempt(r['cid'], p): continue
                flags[r['champ']][p] += 1
                ow = set(r['owned'])
                if (p[0] in ow) != (p[1] in ow): owned_case[(r['champ'], p)] += 1
                elif not (p[0] in ow or p[1] in ow): fresh_case[(r['champ'], p)] += 1
tot = sum(states.values()); hit = sum(sum(c.values()) for c in flags.values())
print(f'\nin-game engine paths holding a pair: {hit} of {tot} states ({100*hit/tot:.1f}%), {len(flags)} champions')
print(' owned one, path adds the other (top):', [(a, nm(p[0]), nm(p[1]), n) for (a, p), n in owned_case.most_common(20)])
print(' path plans both from scratch (top):', [(a, nm(p[0]), nm(p[1]), n) for (a, p), n in fresh_case.most_common(20)])
# real games: players who end with both vs one, same champion
d_both = []
for c, ps in by_c.items():
    for p in subs:
        if exempt(c, p): continue
        both = [w for s, w, _ in ps if p[0] in s and p[1] in s]; one = [w for s, w, _ in ps if (p[0] in s) != (p[1] in s)]
        if both and one: d_both.append((len(both), sum(both) / len(both) - sum(one) / len(one)))
if d_both:
    w = sum(n for n, _ in d_both); m = sum(n * d for n, d in d_both) / w
    print(f'\nreal games: holders of both vs one, within champion: {100*m:+.1f} pts over {w} both-holders')
json.dump(dict(subs={f'{a}-{b}': v for (a, b), v in subs.items()}, card=card_flags,
               owned=[[a, p[0], p[1], n] for (a, p), n in owned_case.most_common()],
               fresh=[[a, p[0], p[1], n] for (a, p), n in fresh_case.most_common()]), open(out, 'w'), indent=1)
# Engine data (rule rolePairs, Nico's card 2026-12-10 "Block unless clearly better"): EMIT=path/role-pairs.json
if os.environ.get('EMIT'):
    import re
    key = lambda a: re.sub(r'[^a-z]', '', a.lower())
    ex = defaultdict(list)
    for c in by_c:
        a = alias.get(c)
        if not a: continue
        for p in subs:
            if exempt(c, p): ex[key(a)].append(list(p))
    json.dump(dict(about="Same-role item pairs: bought in about the same slot, same stat kind, and built together by a champion's players under 35% as often as chance (archive, all 10 players, pooled within champion; research/role-subs/flag.py). exempt: champions whose own players combine a pair (2+ holders, 80%+ of chance).",
                   pairs=[list(p) for p in sorted(subs)], exempt=dict(sorted(ex.items()))), open(os.environ['EMIT'], 'w'), indent=None, separators=(',', ':'))
    print('wrote', os.environ['EMIT'], len(subs), 'pairs,', sum(len(v) for v in ex.values()), 'exemptions')
