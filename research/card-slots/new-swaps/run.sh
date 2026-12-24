#!/bin/bash
# Re-run the 2026-12-24 narrowing (research only; never writes the repo's card-slot-swaps.json).
# REPO = a checkout of DeepARAM origin/main with web/node_modules; ARCH = the owner archive dir (meta.json, games/, timelines/)
set -e
D=$(cd "$(dirname "$0")" && pwd); REPO=${REPO:?}; ARCH=${ARCH:?}; T=${T:-$(mktemp -d)}
cd "$REPO"
python3 "$D/build_archive.py" "$ARCH" web/public/assets/dd/16.24.1/data/en_US/item.json "$T/arch.json"
(cd web && npx vite-node --config vitest.config.ts scripts/dump-cards.ts "$T/cards.json" none)
EXTRA=11:3153:3508 python3 "$D/narrow.py" "$T/cards.json" "$T/arch.json" "$T/out"
python3 "$D/slope.py" > "$T/out/late-buy-slope.json"
# engine before/after: main vs main + survivors, only the survivors' champions, owner rows not scored
python3 - "$T" <<'PY'
import json, sys
T = sys.argv[1]; A = json.load(open(f'{T}/arch.json'))
json.dump([dict(game=r['game'], champion_id=r['c'], win=r['win'], augments=r['augs'], items_in_order=r['leg'], owner=r['owner']) for r in A], open(f'{T}/players.json', 'w'))
teams = {}
for r in A: teams.setdefault((r['game'], r['win']), dict(game=r['game'], champions=[], win=r['win']))['champions'].append(r['c'])
json.dump(list(teams.values()), open(f'{T}/teams.json', 'w'))
sv = json.load(open(f'{T}/out/survivor-swaps.json'))['champions']
cur = json.load(open('web/src/data/card-slot-swaps.json'))
m = {k: dict(v) for k, v in cur['champions'].items()}
for c, d in sv.items(): m.setdefault(c, {}).update(d)
json.dump(dict(cur, champions=m), open(f'{T}/swaps-after.json', 'w'), indent=0)
open(f'{T}/champs.txt', 'w').write(','.join(sv))
PY
cp "$D/before_after_swaps.ts" web/
export SCORE_CHAMPS=$(cat "$T/champs.txt")
(cd web && npx vite-node --config vitest.config.ts before_after_swaps.ts "$T/players.json" "$T/teams.json" "$T/before.jsonl")
cp web/src/data/card-slot-swaps.json "$T/swaps-orig.json"; cp "$T/swaps-after.json" web/src/data/card-slot-swaps.json
(cd web && npx vite-node --config vitest.config.ts before_after_swaps.ts "$T/players.json" "$T/teams.json" "$T/after.jsonl") || true
cp "$T/swaps-orig.json" web/src/data/card-slot-swaps.json; rm web/before_after_swaps.ts   # the checkout is left as it was
python3 "$D/before_after.py" "$T/before.jsonl" "$T/after.jsonl" > "$T/out/engine-before-after.txt"
python3 "$D/ba_by_swap.py" "$T/before.jsonl" "$T/after.jsonl" "$T/out/candidates.csv" "$T/out/engine-by-swap.json"
python3 "$D/make_table.py" "$T/out"
echo "outputs in $T/out"
