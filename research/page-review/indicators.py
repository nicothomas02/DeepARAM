"""Check the Tier List / champion page indicators Nico questioned on 2026-12-05: "augment reliance" and
"time of game strength" (early / mid / late). Run from the repo root:

  python3 research/page-review/indicators.py /tmp/page-review/pages.json game_lengths.csv

game_lengths.csv: one row per player in the owner's archived lobbies (DeepARAM-PC archive/games, extracted on the XPS):
game, version, queue, mode, duration (s), champion, win, augments (space separated ids).

What the site does today:
  reliance  lib/estimates.ts augmentSpreads: pick-weighted SD of each champion's ESTIMATED augment lifts
            (data/estimates/estimates.json `augments`, a fitted model: champion WR + lambda x augment's fair WR + grade step).
  curve     data/estimates/power_curve.py: simulated DPS vs a training dummy at level 8 / 13 / 18; `scaling` = z of
            log(late / early DPS).
Checks:
  A  reliance vs a noise-corrected spread of the champion's REAL augment win rates (AramHex, per champion x augment).
  B  do augment lifts carry over to real games? Pooled logistic in the archive: win ~ champion + quality, quality = mean
     real lift of the 4 augments the player took. Slope 1 = lifts are what you get; 0 = lifts are mostly who picks them.
     Then: is the slope steeper for champions the site calls high-reliance?
  C  does the simulated scaling predict who wins long games? win ~ champion + scaling x game-length (z), pooled.
"""
import csv
import json
import math
import statistics as st
import sys
from collections import defaultdict


def spearman(x, y):
    def rank(v):
        o = sorted(range(len(v)), key=lambda i: v[i])
        r = [0.0] * len(v)
        for k, i in enumerate(o):
            r[i] = k
        return r
    rx, ry = rank(x), rank(y)
    return st.correlation(rx, ry)


def logit_fit(rows, cols, iters=60):
    """Tiny Newton logistic regression with champion fixed effects absorbed by centering on the champion's own win
    rate (offset). rows: (offset_logit, [x...], y). Returns coefs and SEs."""
    k = len(cols)
    b = [0.0] * k
    for _ in range(iters):
        g = [0.0] * k
        H = [[0.0] * k for _ in range(k)]
        for off, x, y in rows:
            z = off + sum(bi * xi for bi, xi in zip(b, x))
            p = 1 / (1 + math.exp(-max(-30, min(30, z))))
            for i in range(k):
                g[i] += (y - p) * x[i]
                for j in range(k):
                    H[i][j] += p * (1 - p) * x[i] * x[j]
        # solve H d = g
        n = k
        A = [H[i][:] + [g[i]] for i in range(n)]
        for c in range(n):
            piv = max(range(c, n), key=lambda r: abs(A[r][c]))
            A[c], A[piv] = A[piv], A[c]
            for r in range(n):
                if r != c and A[c][c]:
                    f = A[r][c] / A[c][c]
                    A[r] = [a - f * bb for a, bb in zip(A[r], A[c])]
        d = [A[i][n] / A[i][i] for i in range(n)]
        b = [bi + di for bi, di in zip(b, d)]
        if max(abs(x) for x in d) < 1e-8:
            break
    # SE from inverse Hessian (2x2 or 1x1 enough here)
    if k == 1:
        se = [1 / math.sqrt(H[0][0])]
    else:
        det = H[0][0] * H[1][1] - H[0][1] * H[1][0]
        se = [math.sqrt(H[1][1] / det), math.sqrt(H[0][0] / det)] + [float("nan")] * (k - 2)
    return b, se


def current_reliance(pages_path):
    """lib/estimates.ts augmentSpreads().champions, reproduced (pick-weighted SD of estimated lifts, PULL 10)."""
    e = json.load(open("data/estimates/estimates.json"))
    raw = {}
    for c, lst in e["augments"].items():
        xs = [(a["pick_rate"], a["lift"]) for a in lst]
        w = sum(x for x, _ in xs)
        if len(xs) < 3 or w <= 0:
            continue
        m = sum(x * v for x, v in xs) / w
        var = sum(x * (v - m) ** 2 for x, v in xs) / w
        raw[int(c)] = (var, w * w / sum(x * x for x, _ in xs))
    typ = sorted(v for v, _ in raw.values())[len(raw) // 2]
    return {c: math.sqrt((n * v + 10 * typ) / (n + 10)) for c, (v, n) in raw.items()}


def main():
    pages = json.load(open(sys.argv[1]))["champions"]
    name = {c["id"]: c["name"] for c in pages}
    cur = current_reliance(sys.argv[1])
    out = {}

    # A: real spread, noise-corrected
    real, lift = {}, {}
    for c in pages:
        rows = [a for a in c["augments"] if a["games"] and a["games"] >= 1000 and a["winRate"] is not None]
        if len(rows) < 10:
            continue
        w = sum(a["pickRate"] for a in rows)
        m = sum(a["pickRate"] * a["winRate"] for a in rows) / w
        var = sum(a["pickRate"] * (a["winRate"] - m) ** 2 for a in rows) / w
        noise = sum(a["pickRate"] * a["winRate"] * (1 - a["winRate"]) / a["games"] for a in rows) / w
        real[c["id"]] = math.sqrt(max(var - noise, 0))
        lift[c["id"]] = {a["id"]: a["winRate"] - c["winRate"] for a in rows}
    both = [i for i in real if i in cur]
    rho = spearman([cur[i] for i in both], [real[i] for i in both])
    gap = sorted(both, key=lambda i: (real[i] - cur[i]))
    out["A"] = {"champions": len(both), "spearman_current_vs_real": round(rho, 3),
                "current_median_pts": round(100 * st.median(cur[i] for i in both), 2),
                "real_median_pts": round(100 * st.median(real[i] for i in both), 2),
                "site_too_high": [(name[i], round(100 * cur[i], 1), round(100 * real[i], 1)) for i in gap[:8]],
                "site_too_low": [(name[i], round(100 * cur[i], 1), round(100 * real[i], 1)) for i in gap[-8:][::-1]]}

    # archive rows
    games = defaultdict(list)
    for r in csv.DictReader(open(sys.argv[2])):
        if r["mode"] != "KIWI":
            continue
        games[r["game"]].append(r)
    wr = {c["id"]: c["winRate"] for c in pages}
    lg = lambda p: math.log(p / (1 - p))

    # B: do real lifts carry into these games?
    rowsB, per = [], defaultdict(list)
    for g in games.values():
        for r in g:
            cid = int(r["champion"])
            if cid not in lift:
                continue
            augs = [int(a) for a in r["augments"].split()]
            q = [lift[cid][a] for a in augs if a in lift[cid]]
            if len(q) < 3:
                continue
            x = sum(q) / len(q)
            y = int(r["win"])
            rowsB.append((lg(wr[cid]), [x * 4], y))  # x4: the four augments' combined lift on the logit-ish scale
            per[cid].append((x, y))
    b, se = logit_fit(rowsB, ["quality"])
    # convert: d(win)/d(lift) at 50% = b/4 per unit of 4x lift -> compare against 1.0 (lift fully realised)
    out["B"] = {"rows": len(rowsB), "slope_vs_1": round(b[0], 2), "se": round(se[0], 2),
                "note": "1.0 = a holder's 4-augment lift shows up fully in their games; 0 = none of it"}
    # B2: interaction with reliance (current and real), z-scored
    for label, rel in (("current", cur), ("real", real)):
        ids = [i for i in per if i in rel]
        mu, sd = st.mean(rel[i] for i in ids), st.pstdev(rel[i] for i in ids)
        rows2 = []
        for i in ids:
            z = (rel[i] - mu) / sd
            for x, y in per[i]:
                rows2.append((lg(wr[i]), [x * 4, x * 4 * z], y))
        b2, se2 = logit_fit(rows2, ["quality", "quality_x_reliance"])
        out[f"B_interaction_{label}"] = {"quality": round(b2[0], 2), "x_reliance_z": round(b2[1], 2), "se": round(se2[1], 2)}

    # C: simulated scaling vs long games
    pc = json.load(open("data/estimates/power_curve.json"))["champions"]
    durs = [int(g[0]["duration"]) for g in games.values()]
    dm, ds = st.mean(durs), st.pstdev(durs)
    rowsC, longwin = [], defaultdict(lambda: [0, 0, 0, 0])
    for g in games.values():
        dz = (int(g[0]["duration"]) - dm) / ds
        for r in g:
            cid = int(r["champion"])
            if str(cid) not in pc or cid not in wr:
                continue
            s = pc[str(cid)]["scaling"]
            y = int(r["win"])
            rowsC.append((lg(wr[cid]), [dz, s * dz], y))
            k = 0 if dz < 0 else 2
            longwin[cid][k] += y
            longwin[cid][k + 1] += 1
    bC, seC = logit_fit(rowsC, ["length", "scaling_x_length"])
    out["C"] = {"rows": len(rowsC), "games": len(games), "minutes_mean": round(dm / 60, 1), "minutes_sd": round(ds / 60, 1),
                "scaling_x_length": round(bC[1], 3), "se": round(seC[1], 3),
                "note": "positive = champions the simulator calls late-game do win more of the long games"}
    # per champion: real long-minus-short win rate (shrunk) vs sim scaling
    xs, ys = [], []
    for cid, (ws, ns, wl, nl) in longwin.items():
        if ns >= 15 and nl >= 15:
            xs.append(pc[str(cid)]["scaling"])
            ys.append(wl / nl - ws / ns)
    out["C"]["champions"] = len(xs)
    out["C"]["spearman_scaling_vs_real_long_minus_short"] = round(spearman(xs, ys), 3)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()


def realized_test(pages_path, csv_path):
    """D: per SD of a player's augment quality (within the champion), do high-reliance champions' wins swing more?
    win ~ champion + g*s + d*s*reliance_z. d > 0 means the measure tracks real dependence on augments."""
    pages = json.load(open(pages_path))["champions"]
    wr = {c["id"]: c["winRate"] for c in pages}
    lift = {c["id"]: {a["id"]: a["winRate"] - c["winRate"] for a in c["augments"] if a["games"] and a["games"] >= 1000 and a["winRate"] is not None} for c in pages}
    per = defaultdict(list)
    for r in csv.DictReader(open(csv_path)):
        if r["mode"] != "KIWI":
            continue
        cid = int(r["champion"])
        q = [lift.get(cid, {}).get(int(a)) for a in r["augments"].split()]
        q = [x for x in q if x is not None]
        if len(q) >= 3:
            per[cid].append((sum(q) / len(q), int(r["win"])))
    cur = current_reliance(pages_path)
    real = {}
    for c in pages:
        rows = [a for a in c["augments"] if a["games"] and a["games"] >= 1000 and a["winRate"] is not None]
        w = sum(a["pickRate"] for a in rows)
        if len(rows) < 10:
            continue
        m = sum(a["pickRate"] * a["winRate"] for a in rows) / w
        var = sum(a["pickRate"] * (a["winRate"] - m) ** 2 for a in rows) / w
        noise = sum(a["pickRate"] * a["winRate"] * (1 - a["winRate"]) / a["games"] for a in rows) / w
        real[c["id"]] = math.sqrt(max(var - noise, 0))
    lg = lambda p: math.log(p / (1 - p))
    res = {}
    for label, rel in (("current", cur), ("real", real)):
        ids = [i for i in per if i in rel and len(per[i]) >= 20]
        mu, sd = st.mean(rel[i] for i in ids), st.pstdev(rel[i] for i in ids)
        rows = []
        for i in ids:
            qs = [x for x, _ in per[i]]
            m, s = st.mean(qs), st.pstdev(qs) or 1
            z = (rel[i] - mu) / sd
            rows += [(lg(wr[i]), [(x - m) / s, (x - m) / s * z], y) for x, y in per[i]]
        b, se = logit_fit(rows, ["s", "s_x_rel"])
        res[label] = {"rows": len(rows), "per_sd": round(b[0], 3), "x_reliance_z": round(b[1], 3), "se": round(se[1], 3)}
    print(json.dumps({"D": res}, indent=1))


if __name__ == "__main__" and len(sys.argv) > 3 and sys.argv[3] == "--realized":
    realized_test(sys.argv[1], sys.argv[2])
