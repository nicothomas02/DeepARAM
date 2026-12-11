"""Mayhem-only legendaries on every champion (Nico 2026-12-06: "examine aram-mayhem exclusive items to better understand
things like if high casting champs should go rite of ruin").

Items: Mayhem's own copies (Rite of Ruin 123430, Hubris 126697, Sword of Blossoming Dawn 124011). For each champion, at
each legendary decision on its usual path (upgrade_timing.STATE level and enemy stats), the item replaces the planned
one (no augments, seeds 7-10); best decision lead and se are kept. Cast rate proxy: Q+W+E casts per minute at their
max-rank cooldowns (no haste). Real check: owner archive players who finished the item vs that champion's usual win.
    python3 research/augment-interactions/mayhem_items.py [--out file]
Estimated (simulator) except the archive columns.
"""
import json, os, sys, collections
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
ut = cb.ut
ITEMS = {123430: "Rite of Ruin", 126697: "Hubris", 124011: "Sword of Blossoming Dawn"}
ROOT = cb.ROOT


def casts_per_min():
    d = json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))["champions"]
    out = {}
    for c in d:
        cds = [a.get("cooldown") or 0 for a in c.get("abilities", []) if a.get("slot") in ("Q", "W", "E")]
        out[c["id"]] = round(sum(60.0 / x for x in cds if x and x > 0.3), 1)
    return out


def archive():
    A = json.load(open("/mnt/project-files/aramhex/archive-players.json"))
    cw = collections.defaultdict(lambda: [0, 0])
    for r in A: cw[r["champion_id"]][0] += r["win"]; cw[r["champion_id"]][1] += 1
    agg = collections.defaultdict(lambda: [0, 0, 0.0])
    per = collections.defaultdict(lambda: [0, 0, 0.0])
    for r in A:
        e = cw[r["champion_id"]][0] / cw[r["champion_id"]][1]
        for i in set(r.get("items_in_order") or []):
            if i in ITEMS:
                agg[i][0] += 1; agg[i][1] += r["win"]; agg[i][2] += e
                per[(i, r["champion_id"])][0] += 1; per[(i, r["champion_id"])][1] += r["win"]; per[(i, r["champion_id"])][2] += e
    return agg, per


def main():
    a = sys.argv
    out = a[a.index("--out") + 1] if "--out" in a else "/mnt/project-files/research/augment-interactions/mayhem-items.json"
    cpm = casts_per_min()
    jobs, keys = [], []
    role = a[a.index("--role") + 1] if "--role" in a else None
    for c in cb.LIST["champions"]:
        if role and ut.CROLE.get(c["id"].lower()) != role: continue
        try: boots, usual, _ = cb.usual_path(c["key"])
        except Exception: continue
        for s, st in ut.STATE.items():
            if s - 1 >= len(usual): break
            base, ref = boots + usual[: s - 1], usual[s - 1]
            for x in [ref] + [i for i in ITEMS if i not in usual[: s - 1] and i != ref and not any(cb.clash(i, y) for y in base)]:
                for sd in cb.SEEDS:
                    jobs.append((c["id"], base + [x], st, None, sd)); keys.append((c["id"], s, x, ref))
    with Pool(os.cpu_count() or 4) as p: res = p.map(cb.summ, jobs, chunksize=8)
    by = collections.defaultdict(list)
    for k, r in zip(keys, res): by[k].append(r)
    agg, per = archive()
    rows = {}
    for (cid, s, x, ref) in list(by):
        if x == ref: continue
        l = cb.lead(by[(cid, s, ref, ref)], by[(cid, s, x, ref)], cid)
        cur = rows.setdefault(cid, {}).get(str(x))
        if l[0] is not None and (cur is None or l[0] > cur["lead"]):
            rows[cid][str(x)] = {"lead": l[0], "se": l[1], "slot": s, "vs": cb.nm(ref)}
    for cid, d in rows.items():
        key = cb.CHAMPS[cid.lower()]["key"]
        for x, v in d.items():
            n, w, e = per.get((int(x), key), (0, 0, 0))
            v["real_games"] = n
            if n: v["real_win"] = round(100 * w / n, 1); v["real_expected"] = round(100 * e / n, 1)
        d["casts_per_min"] = cpm.get(cid)
    summary = {ITEMS[i]: {"games": n, "win": round(100 * w / n, 1), "expected": round(100 * e / n, 1)} for i, (n, w, e) in agg.items()}
    if role and os.path.exists(out):  # merge into the full run
        old = json.load(open(out)); old["champions"].update(rows); rows = old["champions"]
    json.dump({"items": ITEMS, "archive": summary, "champions": rows, "support_scoring": "damage + heal/shield to allies (stopgap)"}, open(out, "w"), indent=0)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
