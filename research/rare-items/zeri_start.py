"""Zeri (Nico 12-11): Guardian's Hammer start into Stormrazor vs Guardian's Blade start into Yun Tal, in the simulator
at the level each is held (start alone at 3 and 6; start + first item at 9 and 11), 400 trials seed 7, no augments,
turned into points by the shared calibration (built on full builds, so early-game points are rough)."""
import os, sys, json
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(R, 'simulator', 'tools'))
import calibration as cal
M = ('damage', 'alive', 'healing')
def show(lv, items):
    r = cal.sim('Zeri', items, [], 400, ['--set', f'level={lv}'])
    return r
for lv, sets in [(3, [['long_sword', 'guardians_blade'], ['long_sword', 'guardians_hammer'], ['dagger', 'vampiric_scepter'], ['bf_sword']]),
                 (6, [['long_sword', 'guardians_blade'], ['long_sword', 'guardians_hammer'], ['dagger', 'vampiric_scepter'], ['bf_sword']]),
                 (9, [['guardians_blade', 'yuntal'], ['guardians_hammer', 'yuntal'], ['guardians_blade', 'stormrazor'], ['guardians_hammer', 'stormrazor']]),
                 (11, [['guardians_blade', 'yuntal'], ['guardians_hammer', 'yuntal'], ['guardians_blade', 'stormrazor'], ['guardians_hammer', 'stormrazor']])]:
    base = show(lv, sets[0])
    print(f'level {lv}: base {"+".join(sets[0])}  ' + ' '.join(f'{k}={base.get(k, 0):.0f}' for k in base if k in ('damage', 'alive', 'healing', 'taken')))
    for s in sets[1:]:
        r = show(lv, s)
        print(f'   {"+".join(s):<32} vs base: ' + ' '.join(f'{k} {100 * (r[k] / base[k] - 1):+.1f}%' for k in r if k in ('damage', 'alive', 'healing', 'taken') and base.get(k)) +
              f'   calibrated {cal.predict("Zeri", "marksman", r, base):+.1f} pts')
