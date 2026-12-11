"""Build per-team, every-30-second rows from the owner archive's timelines with only what the app can read live
from Live Client Data (12-10, thread "Replace hand rules with data and simulator"; Nico: make the surrender call
work or remove it).

Row features, ally minus enemy: comp (sum of team-fit strength - 0.5), kills, turrets, inhibs, levels (summed),
spent (item gold spent, thousands: the app sums item prices), recent (kills in the last 60 s), plus t (seconds).
Levels and spent come from the minute frames (carried forward between frames); events are exact.

    python3 frames.py <deeparam-pc/archive> <team-fit.json> <champion-ids.json> out.jsonl
"""
import gzip, json, os, sys

arch, fit_path, ids_path, out = sys.argv[1:5]
fit = {k: v[0] for k, v in json.load(open(fit_path))['champions'].items()}
ids = json.load(open(ids_path))
alias = {int(k): v for k, v in ids.items()} if isinstance(ids, dict) and all(k.isdigit() for k in ids) else {int(v): k for k, v in ids.items()}
STEP = 30
n_games = 0
with open(out, 'w') as fo:
    for f in sorted(os.listdir(os.path.join(arch, 'timelines'))):
        gid = f.split('.')[0]
        try:
            t = json.load(gzip.open(os.path.join(arch, 'timelines', f))); t = t.get('info', t)
            g = json.load(gzip.open(os.path.join(arch, 'games', f))); g = g.get('info', g)
        except (OSError, ValueError):
            continue
        if g.get('gameDuration', 0) < 300 or g.get('gameMode') not in ('KIWI', 'ARAM'):
            continue
        team_of = {p['participantId']: p['teamId'] for p in g['participants']}
        wins = {tm['teamId']: tm['win'] in (True, 'Win') for tm in g['teams']}
        if len(wins) != 2 or wins[100] == wins[200]:
            continue
        comp = {100: 0., 200: 0.}
        for p in g['participants']:
            comp[p['teamId']] += fit.get(alias.get(p['championId'], ''), .5) - .5
        events = sorted((e for fr in t['frames'] for e in fr['events']), key=lambda e: e['timestamp'])
        frames = t['frames']
        dur = g['gameDuration']
        n_games += 1
        for s in range(STEP, int(dur) - 5, STEP):
            ms = s * 1000
            fr = frames[min(len(frames) - 1, s // 60)]
            lv = {100: 0, 200: 0}; sp = {100: 0., 200: 0.}
            for pid, pf in fr['participantFrames'].items():
                tm = team_of.get(int(pid))
                if tm is None: continue
                lv[tm] += pf['level']; sp[tm] += (pf['totalGold'] - pf['currentGold']) / 1000
            k = {100: 0, 200: 0}; rk = {100: 0, 200: 0}; tw = {100: 0, 200: 0}; ih = {100: 0, 200: 0}
            for e in events:
                if e['timestamp'] > ms: break
                if e['type'] == 'CHAMPION_KILL' and e.get('killerId', 0) > 0:
                    tm = team_of[e['killerId']]
                    k[tm] += 1
                    if ms - e['timestamp'] <= 60000: rk[tm] += 1
                elif e['type'] == 'CHAMPION_KILL':  # executed: credit the victim's enemy
                    tm = 300 - team_of[e['victimId']]; k[tm] += 1
                    if ms - e['timestamp'] <= 60000: rk[tm] += 1
                elif e['type'] == 'BUILDING_KILL':
                    tm = 300 - e['teamId']  # the building's team lost it
                    if e.get('buildingType') == 'TOWER_BUILDING': tw[tm] += 1
                    elif e.get('buildingType') == 'INHIBITOR_BUILDING': ih[tm] += 1
            for side in (100, 200):
                o = 300 - side
                fo.write(json.dumps(dict(game=int(gid), side=side, t=s, win=int(wins[side]), dur=dur,
                    comp=round(comp[side] - comp[o], 4), kills=k[side] - k[o], turrets=tw[side] - tw[o],
                    inhibs=ih[side] - ih[o], levels=lv[side] - lv[o], spent=round(sp[side] - sp[o], 3),
                    recent=rk[side] - rk[o])) + '\n')
print('games', n_games, file=sys.stderr)
