"""Nico 2026-12-11 Zeri observations, as general augment x item and enemy-team checks in the calibrated simulator:
Hexplate x Final Form, Stormrazor x Don't Blink, Terminus over LDR x Double Tap, Hexoptics vs tanks vs squishy teams.
Card build with the item in place of the card item it would replace; calibrated win-rate points; 400 trials."""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(R, 'simulator', 'tools'))
import calibration as cal
items = json.load(open(os.path.join(R, 'simulator', 'data', 'items.json')))['items']
key = {v['id'] % 10000: k for k, v in items.items() if v.get('id')}
ch = next(c for c in json.load(open(os.path.join(R, 'simulator', 'data', 'champions.json')))['champions'] if c['id'].lower() == 'zeri')
card = [3032, 3085, 3031, 3036, 3072]
T = {'usual': [], 'tanks': ['--team', 'Malphite,Ornn,Sion,Leona,Chogath'], 'squishy': ['--team', 'Lux,Ashe,Caitlyn,Syndra,Annie']}
jobs = [('Hexplate for BT', 3073, 3072, [], 'usual'), ('Hexplate for BT', 3073, 3072, ['final_form'], 'usual'),
        ('Stormrazor for Yun Tal', 3095, 3032, [], 'usual'), ('Stormrazor for Yun Tal', 3095, 3032, ['dont_blink'], 'usual'),
        ('Terminus for LDR', 3302, 3036, [], 'usual'), ('Terminus for LDR', 3302, 3036, ['double_tap'], 'usual'),
        ('Terminus for LDR', 3302, 3036, [], 'tanks'),
        ('Hexoptics for Yun Tal', 2523, 3032, [], 'usual'), ('Hexoptics for Yun Tal', 2523, 3032, [], 'tanks'), ('Hexoptics for Yun Tal', 2523, 3032, [], 'squishy')]
def run(j):
    lab, it, rep, augs, team = j
    base = [key[i] for i in card]; swap = [key[it] if i == rep else key[i] for i in card]
    w = cal.sim(ch['id'], swap, augs, 400, T[team]); o = cal.sim(ch['id'], base, augs, 400, T[team])
    return j, (cal.predict(ch['id'], ch['role'], w, o) if w and o else None)
with ThreadPoolExecutor(8) as ex:
    for (lab, it, rep, augs, team), v in ex.map(run, jobs):
        print(f"{lab:<24} {'+'.join(augs) or 'no augment':<12} vs {team:<8} {'%+.1f' % v if v is not None else 'n/a'}")
