"""Fit and score live win-chance models on frames.py rows, held out by game (5 folds).

M0  review.rs today (fixed WEIGHTS, towers = turrets + inhibs)
M1  same 8 inputs, refit
M2  all live inputs x (1, minute/10): comp, kills, turrets, inhibs, levels, spent, recent
GB  gradient boosting on the same inputs (ceiling only; not shippable as is)
"""
import json, sys, numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import GroupKFold
from sklearn.metrics import roc_auc_score, log_loss, brier_score_loss

R = [json.loads(l) for l in open(sys.argv[1])]
A = lambda k: np.array([r[k] for r in R], float)
t, win, game = A('t'), A('win'), A('game').astype(np.int64)
m = t / 60
comp, kills, tur, inh, lv, sp, rec = A('comp'), A('kills'), A('turrets'), A('inhibs'), A('levels'), A('spent'), A('recent')
W0 = np.array([0.0, 0.32, 0.184, 0.465, 0.254, -0.056, -0.019, 0.285])
def x0(): 
    k, tw, l = kills / 5, tur + inh, lv / 5
    return np.c_[np.ones_like(m), comp * 10, k, tw, l, k * m / 10, tw * m / 10, l * m / 10]
X0 = x0()
p0 = 1 / (1 + np.exp(-np.clip(X0 @ W0, -30, 30)))
base = np.c_[comp * 10, kills / 5, tur, inh, lv / 5, sp / 5, rec / 2]
X2 = np.c_[base, base * (m / 10)[:, None]]
names2 = ['comp10', 'kills5', 'turrets', 'inhibs', 'levels5', 'spent5k', 'recent2']
names2 = names2 + [n + '*min10' for n in names2]
oof = {k: np.zeros_like(win) for k in ('M1', 'M2', 'GB')}
for tr, te in GroupKFold(5).split(X0, win, game):
    oof['M1'][te] = LogisticRegression(C=10, fit_intercept=False, max_iter=2000).fit(X0[tr][:, 1:], win[tr]).predict_proba(X0[te][:, 1:])[:, 1]
    oof['M2'][te] = LogisticRegression(C=10, fit_intercept=False, max_iter=4000).fit(X2[tr], win[tr]).predict_proba(X2[te])[:, 1]
    gx = np.c_[base, m]
    oof['GB'][te] = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05).fit(gx[tr], win[tr]).predict_proba(gx[te])[:, 1]
oof['M0'] = p0
bands = [(0, 4), (4, 8), (8, 12), (12, 16), (16, 20), (20, 99)]
print('band     n      ' + '  '.join(f'{k:>18}' for k in ('M0', 'M1', 'M2', 'GB')) + '   (AUC / logloss / brier)')
for lo, hi in bands:
    s = (m >= lo) & (m < hi)
    print(f'{lo:>2}-{hi:<3} {s.sum():>6}  ' + '  '.join(f'{roc_auc_score(win[s], oof[k][s]):.3f}/{log_loss(win[s], oof[k][s]):.3f}/{brier_score_loss(win[s], oof[k][s]):.3f}' for k in ('M0', 'M1', 'M2', 'GB')))
s = slice(None)
print('all      ' + '  '.join(f'{k} {roc_auc_score(win, oof[k]):.3f}/{log_loss(win, oof[k]):.3f}' for k in ('M0', 'M1', 'M2', 'GB')))
# sharpness near the end: last 60 s of each game
last = (A('dur') - t) <= 60
for k in ('M0', 'M2', 'GB'):
    pw, pl = oof[k][last & (win == 1)], oof[k][last & (win == 0)]
    print(f'{k} last minute: winners median {np.median(pw):.2f}, losers median {np.median(pl):.2f}, right side of 50% {((oof[k][last] > .5) == (win[last] == 1)).mean():.2f}')
# calibration M2
print('M2 calibration (predicted -> won):')
for lo in np.arange(0, 1, .1):
    s = (oof['M2'] >= lo) & (oof['M2'] < lo + .1)
    if s.sum(): print(f'  {lo:.1f}-{lo+.1:.1f}: n {s.sum():>6}  won {win[s].mean():.2f}')
full = LogisticRegression(C=10, fit_intercept=False, max_iter=4000).fit(X2, win)
json.dump(dict(inputs=names2, weights=[round(float(w), 4) for w in full.coef_[0]]), open(sys.argv[2], 'w'), indent=1)
np.save(sys.argv[2].replace('.json', '-oof.npy'), np.c_[game, t, win, oof['M0'], oof['M2'], A('dur'), A('side')])
print(dict(zip(names2, np.round(full.coef_[0], 3))))
