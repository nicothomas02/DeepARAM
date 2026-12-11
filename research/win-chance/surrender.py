"""How the app's surrender call (review.rs FF_LINE + 60 s hold) would behave with a working feed, held out by game.
Input: fit.py's -oof.npy (game, t, win, p_M0, p_M2, dur, side)."""
import sys, numpy as np
from collections import defaultdict
D = np.load(sys.argv[1])
LINE = [(8, .20), (10, .16), (12, .12), (14, .09), (16, .055)]
def line(m):
    if m < 8: return None
    for (m0, p0), (m1, p1) in zip(LINE, LINE[1:]):
        if m <= m1: return p0 + (p1 - p0) * (m - m0) / (m1 - m0)
    return LINE[-1][1]
by = defaultdict(list)
for g, t, w, p0, p2, dur, side in D: by[(int(g), int(side))].append((t, p0, p2, w, dur))
for col, name in ((1, 'review.rs weights'), (2, 'refit M2')):
    fired = won = 0; saved = []
    for key, s in by.items():
        s.sort(); under = 0
        for t, *ps, w, dur in s:
            l = line(t / 60)
            under = under + 1 if (l is not None and ps[col - 1] < l) else 0
            if under >= 3:  # 60 s straight at 30 s steps
                fired += 1; won += w; saved.append((dur - t) / 60); break
    n = len(by)
    print(f'{name}: fires for {fired}/{n} teams ({100*fired/n:.1f}%), {won} of them won anyway ({100*won/max(fired,1):.1f}%), median minutes saved {np.median(saved) if saved else 0:.1f}')
# plain table: chance under X at minute M -> share that still won (M2)
print('M2: teams under a chance at a minute (first 30 s sample there) -> still won')
for M in (8, 10, 12, 14, 16, 18):
    row = []
    for thr in (.05, .10, .15, .20):
        s = D[(D[:, 1] == M * 60) & (D[:, 4] < thr)]
        row.append(f'<{thr:.2f}: {len(s):>4} teams, won {100*s[:,2].mean() if len(s) else 0:4.1f}%')
    print(f' min {M:>2}  ' + ' | '.join(row))
