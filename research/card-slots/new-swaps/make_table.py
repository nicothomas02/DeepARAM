"""Survivors table (markdown + csv) from narrow.py's candidates.csv and ba_by_swap.py's engine-by-swap.json.
    python3 make_table.py <out dir>"""
import csv, json, sys, os, ast
O = sys.argv[1]
rs = [r for r in csv.DictReader(open(os.path.join(O, 'candidates.csv'))) if r['fate'] == 'SURVIVES']
eng = json.load(open(os.path.join(O, 'engine-by-swap.json')))
fmt = lambda t: '—' if t in ('', 'None', None) else '{:+.0f} ± {:.0f} ({} v {})'.format(*ast.literal_eval(t) if isinstance(t, str) else t)
rows = []
for r in sorted(rs, key=lambda r: (r['champion'], r['card_item'])):
    e = eng.get(f"{r['champion']}: {r['card_item']} -> {r['replacement']}", {})
    flags = []
    if float(r['pick']) < 2: flags.append('1-2% band')
    if r['ba_n_rep'] == '0': flags.append('no archive buyers')
    if r['late'] == 'True': flags.append('late item (4th-6th)')
    if int(r['earlier_by'] or 0) >= 2: flags.append(f"bought {r['earlier_by']} slots earlier")
    if r['owner_share'] not in ('', 'None') and float(r['owner_share']) >= 0.5: flags.append(f"owner {float(r['owner_share']):.0%} of archive buyers")
    if r['ba_flag'] == 'True' or (e.get('wide') and e['wide'][0] + 2 * e['wide'][1] < 0): flags.append('CLEARLY NEGATIVE before/after')
    if e.get('states', 0) == 0: flags.append('engine path unchanged in archive states')
    slot = f"{r['slot_card']}→{r['slot_rep']}" + (f" (own {r['own_slot_card'] or '?'}→{r['own_slot_rep'] or '?'})" if r['own_slot_card'] or r['own_slot_rep'] else '')
    rows.append(dict(champion=r['champion'], card_item=r['card_item'], replacement=r['replacement'], slot=slot, pick=r['pick'],
                     lead=f"{float(r['gap']):+.1f} ± {r['se']}", free_lead=f"{float(r['free_gap']):+.1f} ± {r['free_se']}",
                     before_after_buyers=fmt(r['ba_strat']), before_after_engine=fmt(e.get('wide')), engine_states=e.get('states', 0), flags='; '.join(flags)))
with open(os.path.join(O, 'survivors.csv'), 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
H = ['Champion', 'Card item', 'Replacement', 'Buy slot card→repl.', 'Pick %', 'Lead ± SE (pts)', 'Augment-free lead ± SE', 'Before/after: buyers (archive)', 'Before/after: engine', 'Flags']
with open(os.path.join(O, 'survivors.md'), 'w') as fh:
    fh.write(f'# Survivors ({len(rows)} swaps on {len({r["champion"] for r in rows})} champions; Master Yi Essence Reaver added 2026-12-24 as a hand-over)\n\n'
             'Lead: AramHex 16.23+16.24 real lead of the replacement minus the card item (recheck_swaps.py). '
             'Before/after, buyers: owner archive without Nico\'s own rows, players of the champion who ended with the replacement and not the card item vs the reverse, within number of finished legendaries (pts, SE, n replacement v n card item). '
             'Before/after, engine: before_after.ts on main vs main + these swaps, states where the engine\'s next legendary became the replacement: buyers of it vs buyers of the old pick, within champion x item count. '
             'Slot: item-buy-slot.json as the gate reads it; "own" = the champion\'s own non-owner archive buyers (8+).\n\n')
    fh.write('| ' + ' | '.join(H) + ' |\n|' + '---|' * len(H) + '\n')
    for r in rows:
        fh.write('| ' + ' | '.join(str(r[k]) for k in ('champion', 'card_item', 'replacement', 'slot', 'pick', 'lead', 'free_lead', 'before_after_buyers', 'before_after_engine', 'flags')) + ' |\n')
print(len(rows), 'rows;', sum('CLEARLY' in r['flags'] for r in rows), 'clearly negative')
