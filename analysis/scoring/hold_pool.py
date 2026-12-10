"""Patch-day hold for the card (Nico 2026-12-10, "Hold on patch day only"): on a new patch's first days, keep the
previous patch's top pick (core or single item) unless the new patch's top pick leads it by more than 2 combined SE
on the new patch's own rows; judged, like items_pool.py, on patch T+1's lead (which neither saw), with patch T
thinned to a patch's first days. Also common.pool (bound+pool) for comparison.
Run: python3 analysis/scoring/hold_pool.py
"""
import math, random
from collections import defaultdict
import items_pool as ip
import common as ah
from starters_pool import lead_next, score

def run(section, frac, seed=1, z=2.0):
    rng = random.Random(seed)
    T = {p: ip.table(p, section) for p in ip.PATCHES}
    res = defaultdict(list); held = [0, 0]
    for i, (p, q) in enumerate(zip(ip.PATCHES, ip.PATCHES[1:])):
        if i == 0: continue
        prev_p = ip.PATCHES[i - 1]
        for cid, full in T[p].items():
            nxt, prev = T[q].get(cid), T[prev_p].get(cid)
            if not nxt or not prev or len(full) < 3: continue
            rows = ip.thin(full, frac, rng) if frac < 1 else full
            s, sp = score(rows), score(prev)
            Y = lead_next(nxt)
            top = max(g for g, _ in rows.values())
            ok = [k for k in rows if k in Y and (rows[k][0] >= 0.25 * top or rows[k][0] >= 2000 * frac)]
            if not ok: continue
            new = max(ok, key=lambda k: s[k]["bound"])
            ptop = max(prev.values(), key=lambda v: v[0])[0]
            pok = [k for k in prev if prev[k][0] >= 0.25 * ptop or prev[k][0] >= 2000]
            old = max(pok, key=lambda k: sp[k]["bound"]) if pok else None
            pick = new
            if old and old != new and old in rows and old in Y:
                (gn, wn), (go, wo) = rows[new], rows[old]
                pn, po = wn / gn, wo / go
                se = math.sqrt(pn * (1 - pn) / gn + po * (1 - po) / go)
                held[1] += 1
                if pn - po <= z * se:
                    pick = old; held[0] += 1
            hist = [rows] + [T[e].get(cid) or {} for e in reversed(ip.PATCHES[max(0, i - 2): i])]
            pooled = ah.pool(hist)
            sp2 = score(rows, {k: v for k, v in pooled.items() if v[2] > 1})
            res["bound"].append(Y[new]); res["hold"].append(Y[pick]); res["bound+pool"].append(Y[max(ok, key=lambda k: sp2[k]["bound"])])
            res["diff hold-bound"].append(Y[pick] - Y[new])
    return res, held

for sec in ("core", "other"):
    for f in (1.0, 0.25, 0.1):
        res, held = run(sec, f)
        line = f"{sec:5s} frac {f}: held {held[0]}/{held[1]} changed picks;"
        for k, v in res.items():
            m = sum(v) / len(v); se = math.sqrt(sum((x - m) ** 2 for x in v) / max(1, len(v) - 1) / len(v))
            line += f"  {k} {100*m:+.2f}±{100*se:.2f}"
        print(line + f" (n={len(res['bound'])})")


def run_sum(section, frac, seed=1):
    """Sum-pool: the new patch's rows plus the previous patch's rows (games and wins added), as a patch's first days."""
    rng = random.Random(seed)
    T = {p: ip.table(p, section) for p in ip.PATCHES}
    res = defaultdict(list)
    for i, (p, q) in enumerate(zip(ip.PATCHES, ip.PATCHES[1:])):
        if i == 0: continue
        prev_p = ip.PATCHES[i - 1]
        for cid, full in T[p].items():
            nxt, prev = T[q].get(cid), T[prev_p].get(cid) or {}
            if not nxt or len(full) < 3: continue
            rows = ip.thin(full, frac, rng) if frac < 1 else full
            summed = {k: [rows.get(k, [0, 0])[0] + prev.get(k, [0, 0])[0], rows.get(k, [0, 0])[1] + prev.get(k, [0, 0])[1]] for k in set(rows) | set(prev)}
            Y = lead_next(nxt)
            def top_of(r):
                s = score(r); t = max(g for g, _ in r.values())
                ok = [k for k in r if k in Y and (r[k][0] >= 0.25 * t or r[k][0] >= 2000 * frac)]
                return max(ok, key=lambda k: s[k]["bound"]) if ok else None
            a, b = top_of(rows), top_of(summed)
            if a is None or b is None: continue
            res["bound"].append(Y[a]); res["sum-pool"].append(Y[b]); res["diff"].append(Y[b] - Y[a])
    return res

if __name__ == "__main__":
    for sec in ("core", "other"):
        for f in (0.25, 0.1, 0.03):
            res = run_sum(sec, f)
            line = f"SUM {sec:5s} frac {f}:"
            for k, v in res.items():
                m = sum(v) / len(v); se = math.sqrt(sum((x - m) ** 2 for x in v) / max(1, len(v) - 1) / len(v))
                line += f"  {k} {100*m:+.2f}±{100*se:.2f}"
            print(line + f" (n={len(res['bound'])})")
