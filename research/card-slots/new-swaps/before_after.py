# Copy of the hand-rules harness comparison (research/hand-rules/before_after.py on the shared drive, 2026-12-11).
"""Compare two before_after.ts runs (same archive states): (1) where the two engines' next legendary differ, players who
bought today's pick vs the old pick, pooled within champion x k; (2) per engine, followers (bought the engine's next)
vs everyone else in the same champion x k cell."""
import json, sys, math
from collections import defaultdict
def h2h(pairs):
    cells = defaultdict(lambda: {"a": [], "b": []})
    for cell, g, w in pairs: cells[cell][g].append(1 if w else 0)
    num = den = var = 0.0; na = nb = 0
    for c in cells.values():
        a, b = c["a"], c["b"]
        if not a or not b: continue
        w = len(a) * len(b) / (len(a) + len(b)); ma, mb = sum(a) / len(a), sum(b) / len(b)
        num += w * (ma - mb); den += w; p = (sum(a) + sum(b)) / (len(a) + len(b))
        var += w * w * p * (1 - p) * (1 / len(a) + 1 / len(b)); na += len(a); nb += len(b)
    return (round(100 * num / den, 1), round(100 * math.sqrt(var) / den, 1), na, nb) if den else None
A = [json.loads(l) for l in open(sys.argv[1])]; B = [json.loads(l) for l in open(sys.argv[2])]
assert len(A) == len(B)
diff = [(a, b) for a, b in zip(A, B) if a['next'] != b['next']]
print(f"states {len(A)}; next legendary differs in {len(diff)} ({100*len(diff)/len(A):.1f}%)")
pairs = []
for a, b in diff:
    if b['real'] == b['next']: pairs.append(((b['c'], b['k']), 'a', b['win']))
    elif a['real'] == a['next']: pairs.append(((b['c'], b['k']), 'b', b['win']))
r = h2h(pairs); print(f"where they differ: bought today's pick vs the old pick: {r[0]:+.1f} +- {r[1]} pts ({r[2]} vs {r[3]} players)" if r else "no overlap")
for nm, R in (('before', A), ('after', B)):
    r = h2h([((x['c'], x['k']), 'a' if x['real'] == x['next'] else 'b', x['win']) for x in R if x['next']])
    f = sum(x['real'] == x['next'] for x in R) / len(R)
    print(f"{nm}: followers {100*f:.1f}% of states; followers vs others {r[0]:+.1f} +- {r[1]} pts")
# by champion: where the change is most negative (min 10 each side)
by = defaultdict(list)
for cell, g, w in pairs: by[cell[0]].append((cell, g, w))
rows = []
for c, ps in by.items():
    r = h2h(ps)
    if r and r[2] >= 8 and r[3] >= 8: rows.append((r[0], r[1], c, r[2], r[3]))
rows.sort()
print("champions with the biggest drop (today's pick vs old, pts, SE, n today, n old):", rows[:8])
print("biggest gains:", rows[-5:])
