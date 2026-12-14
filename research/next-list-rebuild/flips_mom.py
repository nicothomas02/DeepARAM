"""Owner-app moments: lead changes, flip-backs (<60 s), and changes that strand a held part, today vs engine order."""
import json, sys, glob, collections
dd = json.load(open(glob.glob('/tmp/vy/web/public/assets/dd/*/data/en_US/item.json')[-1]))['data']
def tree(i, acc=None):
    acc = set() if acc is None else acc
    for c in dd.get(str(i), {}).get('from', []): acc.add(int(c)); tree(c, acc)
    return acc
rows = [json.loads(l) for l in open(sys.argv[1])]
by = collections.defaultdict(list)
for r in rows: by[r['g']].append(r)
for v in ('today', 'tiered', 'engine'):
    ch = back = orphan = 0
    for g, rs in by.items():
        rs.sort(key=lambda r: r['min']); hist = []
        for r in rs:
            top = (r['lists'][v] or [None])[0]
            if hist and top != hist[-1][1]:
                old = hist[-1][1]; ch += 1
                held = {i % 10000 for i in r['items']}
                if old and top and any(h in tree(old) and h not in tree(top) for h in held): orphan += 1
                if len(hist) >= 2 and hist[-2][1] == top and (r['min'] - hist[-1][0]) * 60 < 60: back += 1
            if not hist or top != hist[-1][1]: hist.append((r['min'], top))
    print(f"{v:8} lead changes {ch:4}  flip-backs<60s {back:3}  stranded-part changes {orphan:3}")
