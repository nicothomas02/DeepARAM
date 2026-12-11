"""One augment against its champions and partners (Nico 2026-12-06: "see why Big Shot is not recommended on most champs,
and see if there's any synergizing augments that can make it more viable"; "what Crimson Cobalt synergizes with").

For every champion with ANCHOR in its live pool: the anchor alone on the usual full build (seeds 7-10), its AramHex pick
and win rate vs the champion's average, then on the best TOP champions every pool partner as a pair (1 seed screen,
the best 8 confirmed on 7-10): pair score, synergy (log score minus both singles), odds both offered (fun-builds model).
    python3 research/augment-interactions/anchor_pairs.py --aug big_shot [--top 8] [--out file]
Projected (simulator) except the AramHex columns.
"""
import json, math, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
import setsearch as ss  # noqa: E402
import bis  # noqa: E402

lg = bis.lg


def real(cid, aid):
    b = json.load(open(os.path.join(cb.ROOT, "data/cn/builds", f"{cid}.json")))
    rows = (b.get("augments") or {}).get("all") or []
    tot = sum(r.get("pick_rate", 0) for r in rows) or 1
    avg = sum(r.get("pick_rate", 0) * r.get("win_rate", 0) for r in rows) / tot
    r = next((r for r in rows if r.get("id") in cb.ids_of_key(aid)), None) if hasattr(cb, "ids_of_key") else None
    if r is None:
        ids = cb.ids_of(aid)
        r = next((r for r in rows if r.get("id") in ids), None)
    return (round(r["pick_rate"] * 100, 2), round(100 * (r["win_rate"] - avg), 1)) if r else (None, None)


def main():
    a = sys.argv
    anc = cb.resolve_aug(a[a.index("--aug") + 1])
    top = int(a[a.index("--top") + 1]) if "--top" in a else 8
    out = a[a.index("--out") + 1] if "--out" in a else f"/mnt/project-files/research/augment-interactions/anchor-{anc}.json"
    champs = [c for c in cb.LIST["champions"] if anc in (c.get("augments") or [])]
    rows = []
    with Pool(os.cpu_count() or 4) as pool:
        for c in champs:
            try: b, u, _ = cb.usual_path(c["key"])
            except Exception: continue
            v = ss.Scorer(c["id"], pool, cb.SEEDS).many(b + u, [[anc]])[frozenset([anc])]
            pr, dwr = real(c["key"], anc)
            rows.append({"champ": c["id"], "role": cb.ut.CROLE.get(c["id"].lower()), "single": v[0], "se": v[1], "pick_pct": pr, "win_vs_avg": dwr})
            print(c["id"], v, pr, dwr, flush=True)
        rows.sort(key=lambda r: -(r["single"] if r["single"] is not None else -999))
        pairs = {}
        for r in rows[:top]:
            c = cb.CHAMPS[r["champ"].lower()]
            b, u, _ = cb.usual_path(c["key"])
            partners = [k for k in c["augments"] if k != anc and cb.AUGK.get(k, {}).get("modeled") and bis.ok({anc, k})]
            scr = ss.Scorer(c["id"], pool, [7])
            res = scr.many(b + u, [[anc, k] for k in partners] + [[k] for k in partners] + [[anc]])
            sa = res[frozenset([anc])][0]
            cand = sorted(partners, key=lambda k: -(res[frozenset([anc, k])][0] or -999))[:8]
            cand += [k for k in sorted(partners, key=lambda k: -(lg(res[frozenset([anc, k])][0]) - lg(sa) - lg(res[frozenset([k])][0])))[:4] if k not in cand]
            full = ss.Scorer(c["id"], pool, cb.SEEDS).many(b + u, [[anc, k] for k in cand] + [[k] for k in cand] + [[anc]])
            sa = full[frozenset([anc])][0]
            pr = []
            for k in cand:
                p, s1 = full[frozenset([anc, k])], full[frozenset([k])][0]
                pr.append({"partner": cb.AUGK[k]["name"], "key": k, "pair": p[0], "se": p[1], "partner_alone": s1,
                           "synergy": round(lg(p[0]) - lg(sa) - lg(s1), 1), "odds_both": bis.offer_odds2(c["augments"], [anc, k])})
            pr.sort(key=lambda x: -(x["pair"] or -999))
            pairs[r["champ"]] = pr
            print(r["champ"], [(x["partner"], x["pair"], x["synergy"]) for x in pr[:5]], flush=True)
    json.dump({"anchor": anc, "champions": rows, "pairs": pairs, "projected": True}, open(out, "w"), indent=1)


if __name__ == "__main__":
    main()
