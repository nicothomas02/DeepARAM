"""App's live chance (screens.jsonl "live") vs review.rs replayed on the same game's timeline at the same second."""
import gzip, json, os, re, sys, numpy as np
arch, rows_path = sys.argv[1:3]
W0 = np.array([0.0, 0.32, 0.184, 0.465, 0.254, -0.056, -0.019, 0.285])
def p0(r):
    m = r['t'] / 60; k, tw, l = r['kills'] / 5, r['turrets'] + r['inhibs'], r['levels'] / 5
    x = np.array([1, r['comp'] * 10, k, tw, l, k * m / 10, tw * m / 10, l * m / 10]); return 1 / (1 + np.exp(-x @ W0))
rows = {}
for l in open(rows_path):
    r = json.loads(l); rows[(r['game'], r['side'], r['t'])] = r
out = []
for gid in sorted(os.listdir(os.path.join(arch, 'owner-app', 'games'))):
    p = os.path.join(arch, 'owner-app', 'games', gid, 'screens.jsonl.gz')
    gp = os.path.join(arch, 'games', gid + '.json.gz')
    if not (os.path.exists(p) and os.path.exists(gp)): continue
    g = json.load(gzip.open(gp)); g = g.get('info', g)
    owner = g.get('_ownerPuuid') or json.load(open(os.path.join(arch, 'meta.json')))['puuid']
    pid = next((pi['participantId'] for pi in g.get('participantIdentities', []) if pi.get('player', {}).get('puuid') == owner), None)
    side = next((pp['teamId'] for pp in g['participants'] if pp['participantId'] == pid), None)
    if side is None: continue
    live = []
    for l in gzip.open(p, 'rt'):
        s = json.loads(l)['js']
        mm = re.search(r'"live":\{"surrender":(true|false),"win":([0-9.e-]+)\}', s); tt = re.search(r'"stats":\[[^\]]*\],"t":([0-9.]+)', s)
        if mm and tt: live.append((float(tt.group(1)), float(mm.group(2))))
    for t_live, w in live:
        key = (int(gid), side, int(round(t_live / 30)) * 30)
        if key in rows:
            r = rows[key]; out.append((int(gid), r['t'], w, p0(r), r['win'], r['dur']))
out = np.array(out)
print('matched points', len(out), 'games', len(set(out[:, 0])))
d = out[:, 2] - out[:, 3]
print('live minus replay: median', np.round(np.median(d), 3), 'mean |diff|', np.round(np.abs(d).mean(), 3), 'corr', np.round(np.corrcoef(out[:, 2], out[:, 3])[0, 1], 2))
for g in sorted(set(out[:, 0]))[-12:]:
    s = out[out[:, 0] == g]; e = s[np.argmax(s[:, 1])]
    print(int(g), 'won' if e[4] else 'lost', f'min {e[1]/60:.1f}: live {e[2]:.2f} replay {e[3]:.2f}')
# which live input is missing? replay with one input zeroed, compare to live
def pz(r, drop):
    r = dict(r)
    for k in drop: r[k] = 0
    return p0(r)
pairs = []
for gid in sorted(set(out[:, 0])):
    pass
