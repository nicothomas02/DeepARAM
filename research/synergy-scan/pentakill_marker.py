#!/usr/bin/env python3
"""How an augment's result next to Pentakill's marker (augment 3176, on every player in those games) differs from its
usual one on the same champion. READ THIS FIRST: the difference is pick timing, not Pentakill. The pair table seems to
keep a player's first four augment entries, and the marker and an Empower take two, so these pairs only see augments
taken in the first two rounds (README.md, the trap). Champion strength in these games is taken out with the champion's
average over all its augments there.

    python3 research/synergy-scan/pentakill_marker.py raw_old.json raw_new.json old new out.json
"""
import collections, json, math, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "data", "cn"))
from synergy_leads import load, logit, pool

MARK, r0, r1, v0, v1, dest = 3176, *sys.argv[1:6]
names = {int(k): v for k, v in load(os.path.join(ROOT, "web/src/data/augment-names.json")).items()}
champs = {str(v): k for k, v in load(os.path.join(ROOT, "web/src/data/champion-ids.json")).items()}
def table(raw, v):
    perf, out, means = load(os.path.join(ROOT, f"data/cn/augment_perf/{v}.json"))["champions"], collections.defaultdict(dict), []
    for cid, rows in load(raw)["champions"].items():
        base, own = perf[cid]["win_rate"], {a: l for a, _g, l, *_ in perf[cid]["augments"]}
        got = [(b if a == MARK else a, n, wr) for a, b, n, wr, *_ in rows if MARK in (a, b)]
        got = [(x, 100 * (wr - base - own[x]), 1e4 * wr * (1 - wr) / n, n) for x, n, wr in got if x in own and not 3170 <= x <= 3176]
        if len(got) < 8: continue
        m = sum(d * n for _, d, _, n in got) / sum(n for *_, n in got); means.append(m)
        for x, d, var, n in got: out[x][cid] = (d - m, var, n)
    print(v, "champions", len(means), "mean champion shift", round(sum(means) / len(means), 2))
    return out
A, B = table(r0, v0), table(r1, v1)
res = []
for x in set(A) & set(B):
    a, b = list(A[x].values()), list(B[x].values())
    if min(len(a), len(b)) < 3: continue
    (m0, s0, _), (m1, s1, _) = pool(a), pool(b); w0, w1 = s0 ** -2, s1 ** -2
    top = sorted(((d, champs.get(c, c), n) for c, (d, _, n) in A[x].items()), reverse=True)
    res.append({"id": x, "name": names.get(x), "lift": (m0 * w0 + m1 * w1) / (w0 + w1), "half": 1.96 * (w0 + w1) ** -0.5, "old": m0, "new": m1,
                "champs": len(a), "games": sum(r[2] for r in a) + sum(r[2] for r in b), "top": top[:4]})
res.sort(key=lambda r: -r["lift"]); json.dump(res, open(dest, "w"))
line = lambda r: f"{r['lift']:+.1f}±{r['half']:.1f} ({r['old']:+.1f}/{r['new']:+.1f}) ch{r['champs']} {r['games'] // 1000}k {r['name']} | " + ", ".join(f"{c} {d:+.0f}" for d, c, _ in r["top"])
print(len(res), "augments"); print("\n".join(map(line, res[:28]))); print("LOW"); print("\n".join(map(line, res[-14:])))
