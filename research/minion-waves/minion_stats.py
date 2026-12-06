"""Minion numbers from recorded Mayhem games (aggregates only).
Reads DeepARAM-PC/archive games + timelines. Prints JSON summary."""
import gzip, json, os, sys, statistics as st
from collections import defaultdict
A = sys.argv[1]
out = {}
games = sorted(os.listdir(os.path.join(A, 'games')))
team_cs = defaultdict(list)      # minute -> per-team CS gained that minute
champ_cs = defaultdict(list)     # championId -> cs/min per game
champ_nonchamp = defaultdict(list)  # championId -> share of damage not to champions (and not buildings)
role_nonchamp = []
n = 0
dmg_min = defaultdict(list)      # minute -> per-player non-champion damage that minute
for g in games:
    try:
        d = json.load(gzip.open(os.path.join(A, 'games', g)))
    except Exception:
        continue
    if d.get('gameMode') != 'KIWI':
        continue
    dur = d.get('gameDuration', 0)
    if dur < 600:
        continue
    n += 1
    for p in d['participants']:
        s = p['stats']
        cid = p['championId']
        champ_cs[cid].append(s.get('totalMinionsKilled', 0) / (dur / 60))
        tot = s.get('totalDamageDealt', 0)
        toc = s.get('totalDamageDealtToChampions', 0)
        bld = s.get('damageDealtToBuildings', s.get('damageDealtToTurrets', 0)) or 0
        if tot > 0:
            champ_nonchamp[cid].append(max(0, tot - toc - bld) / tot)
    tp = os.path.join(A, 'timelines', g)
    if not os.path.exists(tp):
        continue
    try:
        t = json.load(gzip.open(tp))
    except Exception:
        continue
    fr = t['frames']
    pteam = {str(p['participantId']): p['teamId'] for p in d['participants']}
    for i in range(1, len(fr)):
        a, b = fr[i - 1]['participantFrames'], fr[i]['participantFrames']
        per = defaultdict(int)
        for k, v in b.items():
            per[pteam.get(k, 0)] += v.get('minionsKilled', 0) - a[k].get('minionsKilled', 0)
            ds, dp = v.get('damageStats', {}), a[k].get('damageStats', {})
            nc = (ds.get('totalDamageDone', 0) - ds.get('totalDamageDoneToChampions', 0)) - (dp.get('totalDamageDone', 0) - dp.get('totalDamageDoneToChampions', 0))
            dmg_min[i].append(nc)
        for tm, c in per.items():
            team_cs[i].append(c)
out['games'] = n
out['team_cs_per_minute'] = {m: {'n': len(v), 'mean': round(st.mean(v), 2), 'median': st.median(v)} for m, v in sorted(team_cs.items()) if len(v) >= 30}
out['player_nonchamp_damage_per_minute'] = {m: {'mean': round(st.mean(v)), 'median': st.median(v)} for m, v in sorted(dmg_min.items()) if len(v) >= 100}
allcs = [x for v in champ_cs.values() for x in v]
out['player_cs_per_min'] = {'mean': round(st.mean(allcs), 3), 'median': round(st.median(allcs), 3)}
out['champ_cs_per_min'] = {str(c): {'n': len(v), 'median': round(st.median(v), 3), 'mean': round(st.mean(v), 3)} for c, v in champ_cs.items() if len(v) >= 15}
out['champ_nonchamp_share'] = {str(c): {'n': len(v), 'median': round(st.median(v), 3)} for c, v in champ_nonchamp.items() if len(v) >= 15}
allnc = [x for v in champ_nonchamp.values() for x in v]
out['nonchamp_share_all'] = {'median': round(st.median(allnc), 3), 'mean': round(st.mean(allnc), 3)}
json.dump(out, open(sys.argv[2], 'w'), indent=1)
print(json.dumps({k: out[k] for k in ('games', 'player_cs_per_min', 'nonchamp_share_all')}))
print(json.dumps(out['team_cs_per_minute']))
print(json.dumps(out['player_nonchamp_damage_per_minute']))
