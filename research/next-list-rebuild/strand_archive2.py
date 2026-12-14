"""Archive: when a player holds a part (bought, not yet built) and then completes a legendary that doesn't use it
(stranding), do they win less than players in the same champion x slot who complete one that uses it?"""
import gzip, json, os, sys, glob, math, collections
A = sys.argv[1]
dd = json.load(open(glob.glob('/tmp/vy/web/public/assets/dd/16.24*/data/en_US/item.json')[-1]))['data']
def tree(i, acc=None):
    acc = set() if acc is None else acc
    for c in dd.get(str(i), {}).get('from', []): acc.add(int(c)); tree(c, acc)
    return acc
cost = lambda i: dd.get(str(i), {}).get('gold', {}).get('total', 0)
boots = {int(k) for k, v in dd.items() if 'Boots' in v.get('tags', [])}
legend = lambda i: cost(i) >= 2000 and i not in boots
part = lambda i: 0 < cost(i) < 2000 and i not in boots and dd.get(str(i), {}).get('into') and i not in (3070,)  # not Tear
rows = []
for f in sorted(os.listdir(f"{A}/games")):
    try: g = json.load(gzip.open(f"{A}/games/{f}")); t = json.load(gzip.open(f"{A}/timelines/{f}"))
    except Exception: continue
    if (g.get('gameDuration') or 0) < 300: continue
    champ = {p['participantId']: p['championId'] for p in g['participants']}
    win = {p['participantId']: bool(p['stats']['win']) for p in g['participants']}
    inv = collections.defaultdict(list); nleg = collections.Counter()
    ev = sorted((e for fr in t.get('frames', []) for e in fr.get('events', []) if e.get('type') in ('ITEM_PURCHASED', 'ITEM_UNDO')), key=lambda e: e['timestamp'])
    for e in ev:
        pid = e['participantId']
        if e['type'] == 'ITEM_UNDO':
            if e.get('beforeId') in inv[pid]: inv[pid].remove(e['beforeId'])
            continue
        i = e['itemId']
        if legend(i):
            tr = tree(i)
            held = [h for h in inv[pid] if part(h)]
            if held:
                used = any(h in tr for h in held)
                # parts held only toward a different item (none used)
                rows.append((champ[pid], nleg[pid], 0 if used else 1, win[pid], g['gameId'], e['timestamp'], len(held)))
            nleg[pid] += 1
            # parts consumed: remove parts in tree (one each)
            for h in list(inv[pid]):
                if h in tr: inv[pid].remove(h)
        elif part(i): inv[pid].append(i)
cells = collections.defaultdict(lambda: [[], []])
import statistics
tq = collections.defaultdict(list)
for r in rows: tq[r[1]].append(r[5])
cuts = {k: [sorted(v)[len(v)*j//4] for j in (1,2,3)] for k, v in tq.items()}
bucket = lambda k, t: sum(t >= c for c in cuts[k])
for c, k, s, w, _, t, nh in rows: cells[(c, k, bucket(k, t), min(nh, 2))][s].append(w)
num = den = v = 0.0; ns = sum(r[2] for r in rows)
for a, b in cells.values():
    if a and b:
        wt = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
        num += wt * (mb - ma); den += wt; v += wt * wt * (ma * (1 - ma) / len(a) + mb * (1 - mb) / len(b))
print(f"legendary completions with a held part: {len(rows)}, stranding {ns} ({100*ns/len(rows):.1f}%)")
print(f"stranders minus finishers (champion x slot): {100*num/den:+.2f} +- {100*math.sqrt(v)/den:.2f} pts")
for k in range(5):
    cl = {kk: vv for kk, vv in cells.items() if kk[1] == k}; num = den = v = 0.0
    for a, b in cl.values():
        if a and b:
            wt = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
            num += wt * (mb - ma); den += wt; v += wt * wt * (ma * (1 - ma) / len(a) + mb * (1 - mb) / len(b))
    if den: print(f"  slot {k+1}: {100*num/den:+.2f} +- {100*math.sqrt(v)/den:.2f}")
