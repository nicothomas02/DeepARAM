"""Engine Next changes that strand a held part (owner moments): which rules appear/disappear at the change, gold, examples."""
import json, sys, glob, collections
dd = json.load(open(glob.glob('/tmp/vy/web/public/assets/dd/*/data/en_US/item.json')[-1]))['data']
def tree(i, acc=None):
    acc = set() if acc is None else acc
    for c in dd.get(str(i), {}).get('from', []): acc.add(int(c)); tree(c, acc)
    return acc
nm = lambda i: dd.get(str(i), {}).get('name', i)
rows = [json.loads(l) for l in open(sys.argv[1])]
by = collections.defaultdict(list)
for r in rows: by[r['g']].append(r)
cnt = collections.Counter(); ex = []
for g, rs in by.items():
    rs.sort(key=lambda r: r['min']); prev = None
    for r in rs:
        top = (r['lists']['engine'] or [None])[0]
        if prev and top != prev['lists']['engine'][0]:
            old = prev['lists']['engine'][0]; held = {i % 10000 for i in r['items']}
            bought = old in held
            if not bought and old and top and any(h in tree(old) and h not in tree(top) for h in held):
                on = set(r['rules']) - set(prev['rules']); off = set(prev['rules']) - set(r['rules'])
                for x in on: cnt['+' + x] += 1
                for x in off: cnt['-' + x] += 1
                if not on and not off: cnt['(no rule change)'] += 1
                ex.append((g, round(r['min'], 1), nm(old), nm(top), sorted(on), sorted(off), r['why'][:90]))
        prev = r
print(len(ex), "stranding changes"); print(cnt.most_common(20))
for e in ex: print(e)
