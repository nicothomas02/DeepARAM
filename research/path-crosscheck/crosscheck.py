"""Cross-check every champion's live build path against public reference builds (research only, never on the site).

Ours: the build engine's opening plan for each champion (empty inventory, no augment), i.e. what the apps show at the
start of a game, plus the feed's start and skill order. Dumped by web/tests/unit/path-crosscheck-dump.test.ts.

References (comparison only, Nico's rule: no third-party numbers on the site):
  AH  AramHex 16.22 + 16.23 pooled (data/aramhex/patches): ordered 3-item cores (16.23 carries 16.22's), single
      items held at game end, boots.
  CN  101 six-item builds, starts and skill orders (data/cn/builds), the feed our path is built from.
  AK  ARAMKit 16.22 champion details (purchase-order routes, starters, boots, later items, skill orders), cached
      by --fetch-ak into a git-ignored folder.

Each mismatch gets a reason: 'method' (ours is a real, well-followed option the reference ranks lower: DeepScore vs
popularity, order vs set), 'data' (a source lacks the item or the table), or 'check' (ours has under a tenth of the
reference's top share in every source that has data: a possible real bug, read by hand).

  python3 research/path-crosscheck/crosscheck.py --plans PLANS.json --ak AKDIR [--out OUT.json] [--md OUT.md]
"""
import argparse, json, os, sys, urllib.request, time
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
AK_URL = "https://data.aramkit.com/data/16.22-20261115-1574a0cb06d7/stats/all/champion-details/{}.json"
UPGRADED = {2530: 2526, 3040: 3003, 3042: 3004, 3121: 3119}  # held form -> bought form (same build)


def norm(i):
    i = int(i)
    if i >= 100000:
        i %= 10000
    return UPGRADED.get(i, i)


def load_items():
    d = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"]
    names, boots = {}, set()
    for k, v in sorted(d.items(), key=lambda kv: int(kv[0])):  # base ids first: their names win
        n = norm(k)
        names.setdefault(n, v["name"])
        if "Boots" in v.get("tags", []) and n != 1001:
            boots.add(n)
    boots.add(0)
    return names, boots


def ah_tables():
    out = {}
    for p in ("16.22", "16.23"):
        base = os.path.join(ROOT, "data/aramhex/patches", p)
        out[p] = {t: json.load(open(os.path.join(base, t + ".json"))) for t in ("heroes", "items", "boots", "cores")}
        out[p]["meta"] = json.load(open(os.path.join(base, "meta.json")))
    return out


def pooled_singles(ah, key, table):
    games, counts = 0, defaultdict(int)
    for p in ah.values():
        row = p[table].get(key)
        if not row:
            continue
        games += row["all"][0]
        for i, (g, _w) in row["items"].items():
            counts[norm(i)] += g
    return games, counts


def fetch_ak(ids, folder):
    os.makedirs(folder, exist_ok=True)
    for n in ids:
        path = os.path.join(folder, f"{n}.json")
        if os.path.exists(path):
            continue
        req = urllib.request.Request(AK_URL.format(n), headers={"User-Agent": "Mozilla/5.0"})
        open(path, "wb").write(urllib.request.urlopen(req, timeout=60).read())
        time.sleep(0.2)


def ak_view(d):
    """Routes (ordered cores) with their starters, boots and later items; skill orders by players."""
    b = d["builds"]["filtered"]
    total = b["sampleCount"] or 1
    routes, profiles = [], []
    for a in b["archetypes"]:
        for pr in a["profiles"]:
            s = frozenset(norm(x["id"]) for x in pr["itemSet"])
            profiles.append({"set": s, "share": pr["sampleCount"] / total, "arch": a["key"]})
            for r in pr["routes"]:
                routes.append({
                    "order": [norm(x["id"]) for x in r["purchaseOrder"]],
                    "set": s, "arch": a["key"], "n": r["sampleCount"], "share": r["sampleCount"] / total,
                    "starters": sorted(r.get("starters", []), key=lambda x: -x["sampleCount"]),
                    "boots": sorted(r.get("boots", []), key=lambda x: -x["sampleCount"]),
                    "later": sorted(r.get("laterItems", []), key=lambda x: -x["sampleCount"]),
                })
    profiles.sort(key=lambda x: -x["share"])
    routes.sort(key=lambda x: -x["n"])
    skills = sorted(d.get("skills", []), key=lambda x: -x["sampleCount"])
    return {"profiles": profiles, "routes": routes, "skills": skills}


def agg(rows, key):
    """Sum sampleCount by key over a list of AK rows."""
    c = defaultdict(int)
    for r in rows:
        c[key(r)] += r["sampleCount"]
    return c


def top(c):
    return max(c.items(), key=lambda kv: kv[1]) if c else (None, 0)


def verdict(ours_share, top_share, have_data):
    if not have_data:
        return "data"
    if top_share <= 0:
        return "data"
    r = ours_share / top_share
    return "method" if r >= 0.25 else ("check" if r < 0.1 else "method-weak")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--plans", required=True)
    ap.add_argument("--ak", required=True)
    ap.add_argument("--fetch-ak", action="store_true")
    ap.add_argument("--out")
    a = ap.parse_args()

    names, BOOTS = load_items()
    nm = lambda i: names.get(i, str(i)) if i else "no boots"
    P = json.load(open(a.plans))
    idx = {c["name"].lower(): c["id"] for c in json.load(open(os.path.join(ROOT, "data/cn/builds/index.json")))["champions"]}
    feed = {c["id"]: c for c in P["overlay"]["champions"]}
    num = {cid: idx[cid.lower()] for cid in feed}
    if a.fetch_ak:
        fetch_ak(num.values(), a.ak)
    ah = ah_tables()
    rows = []
    for cid, c in feed.items():
        n = num[cid]
        key = str(n)
        plan = P["out"][cid]
        path = [norm(i) for i in plan["path"]]
        leg = [i for i in path if i not in BOOTS]
        boots = next((i for i in path if i in BOOTS), 0)
        core = leg[:3]
        later = leg[3:6]
        start = sorted(norm(i["id"]) for i in c.get("start", []))
        skills = ">".join(plan.get("skills") or c.get("skills") or [])
        cn = json.load(open(os.path.join(ROOT, "data/cn/builds", f"{n}.json")))
        akd = ak_view(json.load(open(os.path.join(a.ak, f"{n}.json"))))
        r = {"champion": cid, "path": [nm(i) for i in path], "core": [nm(i) for i in core], "later": [nm(i) for i in later],
             "boots": nm(boots), "start": [nm(i) for i in start], "skills": skills, "checks": {}}

        # --- core -------------------------------------------------------------------------------------------
        hero_g = sum(p["heroes"].get(key, [0])[0] for p in ah.values())
        ah_cores = ah["16.22"]["cores"].get(key, [])  # 16.23 carries 16.22's cores
        ah22 = ah["16.22"]["heroes"].get(key, [1])[0] or 1
        ahc = sorted(([[norm(i) for i in cc[0]], cc[1] / ah22] for cc in ah_cores), key=lambda x: -x[1])
        ak_top = akd["profiles"][0] if akd["profiles"] else None
        ak_match = next((p for p in akd["profiles"] if p["set"] == frozenset(core)), None)
        ah_match = next((x for x in ahc if set(x[0]) == set(core)), None)
        ah_top = ahc[0] if ahc else None
        cc = {
            "ak_top": [nm(i) for i in sorted(ak_top["set"])] if ak_top else None,
            "ak_top_share": round(ak_top["share"], 3) if ak_top else None,
            "ours_ak_share": round(ak_match["share"], 3) if ak_match else 0,
            "ours_ak_arch": ak_match["arch"] if ak_match else None,
            "ah_top": [nm(i) for i in ah_top[0]] if ah_top else None,
            "ah_top_share": round(ah_top[1], 3) if ah_top else None,
            "ours_ah_share": round(ah_match[1], 3) if ah_match else 0,
            "exact_ak": bool(ak_top and ak_top["set"] == frozenset(core)),
            "exact_ah": bool(ah_top and set(ah_top[0]) == set(core)),
            "in_ak": bool(ak_match), "in_ah3": bool(ah_match),
            "first_ak": bool(akd["routes"] and akd["routes"][0]["order"][0] == (core[0] if core else None)),
            "first_ah": bool(ah_top and ah_top[0][0] == (core[0] if core else None)),
        }
        # one item off: which item of ours is not in the AK top set
        if ak_top and not cc["exact_ak"]:
            cc["ours_not_in_ak_top"] = [nm(i) for i in core if i not in ak_top["set"]]
            cc["ak_top_not_ours"] = [nm(i) for i in ak_top["set"] if i not in core]
        # core reason
        if cc["exact_ak"] and (cc["exact_ah"] or not ah_top):
            cc["verdict"] = "match"
        elif cc["in_ak"] or cc["in_ah3"]:
            # shares only compare within one source (AK profiles merge orders, AH cores are ordered)
            ratios = []
            if ak_match and ak_top:
                ratios.append(ak_match["share"] / ak_top["share"])
            if ah_match and ah_top:
                ratios.append(ah_match[1] / ah_top[1])
            cc["ratio"] = round(max(ratios), 3)
            cc["verdict"] = "match" if (cc["exact_ak"] or cc["exact_ah"]) else verdict(max(ratios), 1, True)
        else:
            # not a listed AK profile or AH top-3 core: does it at least exist as a real 101 core / full build?
            cn_core = any(set(norm(i) for i in x["items"]) == set(core) for x in cn["items"].get("core", []))
            cn_full = sum(x["pick_rate"] for x in cn["items"].get("full_builds", []) if set(core) <= set(norm(i) for i in x["items"]))
            cc["cn_core"] = cn_core
            cc["cn_full_share"] = round(cn_full, 4)
            cc["verdict"] = "check" if not (cn_core or cn_full > 0) else "method-weak"
        r["checks"]["core"] = cc

        # --- items 4-6 --------------------------------------------------------------------------------------
        ah_g, ah_items = pooled_singles(ah, key, "items")
        ah_share = {i: g / ah_g for i, g in ah_items.items()} if ah_g else {}
        route = next((x for x in akd["routes"] if x["set"] == frozenset(core)), None)
        ak_later = {}
        if route:
            tot = route["n"] or 1
            for x in route["later"]:
                ak_later[norm(x["item"]["id"])] = ak_later.get(norm(x["item"]["id"]), 0) + x["sampleCount"] / tot
        # pool later items over every route when our core has no AK route
        if not ak_later:
            pool, tot = defaultdict(float), 0
            for x in akd["routes"]:
                tot += x["n"]
                for y in x["later"]:
                    pool[norm(y["item"]["id"])] += y["sampleCount"]
            ak_later = {i: v / (tot or 1) for i, v in pool.items()}
        excl = set(core) | BOOTS
        ah_rank = [i for i, _ in sorted(ah_share.items(), key=lambda kv: -kv[1]) if i not in excl and i in names and i >= 2000]
        ak_rank = [i for i, _ in sorted(ak_later.items(), key=lambda kv: -kv[1]) if i not in excl]
        later_checks = []
        for i in later:
            s_ah, s_ak = ah_share.get(i, 0), ak_later.get(i, 0)
            top_ah = ah_share.get(ah_rank[0], 0) if ah_rank else 0
            top_ak = ak_later.get(ak_rank[0], 0) if ak_rank else 0
            v = "match" if (i in ah_rank[:4] or i in ak_rank[:4]) else None
            if not v:
                va = verdict(s_ah, top_ah, i in ah_items or not ah_items) if ah_rank else "data"
                vk = verdict(s_ak, top_ak, True) if ak_rank else "data"
                order = ["check", "method-weak", "method", "data"]
                # 'check' only when every source with data agrees it's rare
                vs = [x for x in (va, vk) if x != "data"]
                v = "data" if not vs else ("check" if all(x == "check" for x in vs) else max(vs, key=order.index) if "method" not in vs else "method")
            later_checks.append({"item": nm(i), "ah_share": round(s_ah, 3), "ah_rank": (ah_rank.index(i) + 1) if i in ah_rank else None,
                                 "ak_share": round(s_ak, 3), "ak_rank": (ak_rank.index(i) + 1) if i in ak_rank else None, "verdict": v})
        r["checks"]["later"] = {"items": later_checks, "ah_top4": [nm(i) for i in ah_rank[:4]], "ak_top4": [nm(i) for i in ak_rank[:4]],
                                "ak_route": bool(route)}

        # --- boots ------------------------------------------------------------------------------------------
        bg, bc = pooled_singles(ah, key, "boots")
        ah_boot_none = max(0, bg - sum(bc.values()))
        # Held at game end: 'no boots' mixes never bought and sold late (Mayhem sells boots for a 6th item), so the
        # tops compare boots players hold; the no-boots share is kept for reading.
        b_ah_top = top(bc)
        akb = defaultdict(int)
        for x in (route["boots"] if route else []) or [y for rr in akd["routes"] for y in rr["boots"]]:
            akb[norm(x["item"]["id"])] += x["sampleCount"]
        ak_none = akb.pop(0, 0)
        b_ak_top = top(akb)
        bv = {"ours": nm(boots), "ah_top": nm(b_ah_top[0]), "ak_top": nm(b_ak_top[0]),
              "ours_ah_share": round(bc.get(boots, 0) / bg, 3) if bg else None,
              "ah_top_share": round(b_ah_top[1] / bg, 3) if bg else None,
              "ours_ak_share": round(akb.get(boots, 0) / (sum(akb.values()) or 1), 3),
              "ak_top_share": round(b_ak_top[1] / (sum(akb.values()) or 1), 3),
              "ah_none_share": round(ah_boot_none / bg, 3) if bg else None, "ak_none_share": round(ak_none / ((sum(akb.values()) + ak_none) or 1), 3),
              "ours_ah_games": bc.get(boots, 0)}
        bg_b = sum(bc.values()) or 1
        bv["ours_ah_share"] = round(bc.get(boots, 0) / bg_b, 3)
        bv["ah_top_share"] = round(b_ah_top[1] / bg_b, 3)
        if boots == 0:
            bv["verdict"] = "match" if (bv["ah_none_share"] or 0) > 0.5 else "check"
        elif boots in (b_ah_top[0], b_ak_top[0]):
            bv["verdict"] = "match"
        elif bc.get(boots, 0) >= 1000:
            bv["verdict"] = "method"  # leads by DeepScore from 1,000+ real games (card-score MIN_GAMES, Nico 2026-11-24)
        else:
            bv["verdict"] = (
            "check" if max(bv["ours_ah_share"] or 0, bv["ours_ak_share"]) < 0.1 * max(bv["ah_top_share"] or 0, bv["ak_top_share"]) else
            verdict(max(bv["ours_ah_share"] or 0, bv["ours_ak_share"]), max(bv["ah_top_share"] or 0, bv["ak_top_share"]), True))
        r["checks"]["boots"] = bv

        # --- starters ---------------------------------------------------------------------------------------
        aks = agg([y for rr in akd["routes"] for y in rr["starters"]], lambda y: tuple(sorted(norm(z["id"]) for z in y["items"] if norm(z["id"]) not in (2003, 2010, 2031, 2033, 2055, 3340, 3364, 3363))))
        akr = agg(route["starters"], lambda y: tuple(sorted(norm(z["id"]) for z in y["items"] if norm(z["id"]) not in (2003, 2010, 2031, 2033, 2055, 3340, 3364, 3363)))) if route else {}
        cns = defaultdict(float)
        for x in cn["items"].get("starting", []):
            cns[tuple(sorted(norm(i) for i in x["items"] if norm(i) not in (2003, 2010, 2031, 2033, 2055)))] += x.get("pick_rate", 0)
        s_t = tuple(i for i in start if i not in (2003, 2010, 2031, 2033, 2055))
        tot_ak = sum(aks.values()) or 1
        sv = {"ours": [nm(i) for i in s_t], "ak_top": [nm(i) for i in top(aks)[0] or ()], "ak_route_top": [nm(i) for i in (top(akr)[0] or ())] if akr else None,
              "cn_top": [nm(i) for i in (top(cns)[0] or ())], "ours_ak_share": round(aks.get(s_t, 0) / tot_ak, 3), "ak_top_share": round(top(aks)[1] / tot_ak, 3),
              "ours_cn_pick": round(cns.get(s_t, 0), 4), "cn_top_pick": round(top(cns)[1], 4)}
        if s_t in (top(aks)[0], top(akr)[0] if akr else None, top(cns)[0]):
            sv["verdict"] = "match"
        elif not s_t:
            sv["verdict"] = "data"
        else:
            sv["verdict"] = verdict(max(sv["ours_ak_share"] / (sv["ak_top_share"] or 1), sv["ours_cn_pick"] / (sv["cn_top_pick"] or 1)), 1, True)
        r["checks"]["start"] = sv

        # --- skills -----------------------------------------------------------------------------------------
        sk = akd["skills"]
        ktot = sum(x["sampleCount"] for x in sk) or 1
        mine = next((x for x in sk if x["order"] == skills), None)
        cnk = sorted(cn.get("skills", []), key=lambda x: -x.get("pick_rate", 0))
        kv = {"ours": skills, "ak_top": sk[0]["order"] if sk else None, "ak_top_share": round(sk[0]["sampleCount"] / ktot, 3) if sk else None,
              "ours_ak_share": round(mine["sampleCount"] / ktot, 3) if mine else 0,
              "cn_top": ">".join(cnk[0]["max_order"]) if cnk else None}
        kv["verdict"] = "match" if skills in (kv["ak_top"], kv["cn_top"]) else verdict(kv["ours_ak_share"], kv["ak_top_share"] or 0, bool(sk))
        r["checks"]["skills"] = kv
        rows.append(r)

    # --- summary ---------------------------------------------------------------------------------------------
    summ = {}
    for part in ("core", "boots", "start", "skills"):
        c = defaultdict(int)
        for r in rows:
            c[r["checks"][part]["verdict"]] += 1
        summ[part] = dict(c)
    c = defaultdict(int)
    for r in rows:
        for x in r["checks"]["later"]["items"]:
            c[x["verdict"]] += 1
    summ["later_items"] = dict(c)
    for k in ("exact_ak", "exact_ah", "in_ak", "in_ah3", "first_ak", "first_ah"):
        summ["core_" + k] = sum(1 for r in rows if r["checks"]["core"][k])
    out = {"patch": P.get("patch"), "champions": len(rows), "summary": summ, "rows": rows}
    if a.out:
        json.dump(out, open(a.out, "w"), indent=1)
    json.dump(summ, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
