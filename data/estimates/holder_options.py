"""holder-options.json for the engine's holderOptions rule: per champion x augment, items few holders build (under 30%)
that those holders win clearly more with than with their five most built items, picked on one patch and still ahead on
the next (research/top-champ-findings/2026-12-24: all-champions/, 4,692 combos on 172 champions, all still ahead on 16.24;
items that lead for every player of the champion but not in its own lists are left out). Rows keep both patches'
leads; only combos ahead on both are written, best lead first, 2 per augment (the rule shows at most 2).

    python3 data/estimates/holder_options.py <rare-combos-all.json> web/src/data/holder-options.json
"""
import json, sys
from collections import defaultdict
src, out = sys.argv[1:3]
rows = json.load(open(src))
champs = defaultdict(lambda: defaultdict(list))
for r in rows:
    if r['lead23'] > 0 and r['lead24'] > 0:
        champs[r['champion']][str(r['augment'])].append([r['item'], r['lead24'], r['games24'], r['lead23']])
for c in champs.values():
    for a in c: c[a] = sorted(c[a], key=lambda x: -x[1])[:2]
json.dump({'version': '16.24', 'source': 'rare-combos-all (16.23 pick, 16.24 check)',
           'fields': ['item', 'lead 16.24 (win pts vs holders\' five most built items)', 'holder games 16.24', 'lead 16.23'],
           'champions': {c: dict(v) for c, v in sorted(champs.items())}}, open(out, 'w'), separators=(',', ':'))
print(sum(len(v) for v in champs.values()), 'champion x augment rows,', len(champs), 'champions')
