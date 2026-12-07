"""Test a champion + augment combo: what build do the augments call for, and do real games agree?

Nico 2026-12-06: "look more in depth at all augment build interactions starting with adapt/escapade" and test the combos
he sends. One report per combo, from three sides that must be read together (win rates are correlated, not causal):

1. Simulator (estimated): a greedy item search at each legendary decision 1..6 (the archive's level and enemy stats at
   that decision, five-enemy fights, the champion role's fitted weights as research/breakpoints/upgrade_timing.py with
   UT_SCORE=role), once WITH the augments and once WITHOUT, starting from the champion's usual boots. Each decision
   ranks every modeled legendary against the champion's usual item there; seeds 7-10 (300 trials each); a lead counts
   only past the simNoise bar (1% and twice its seed noise). Then the whole 6-item build the search found is compared
   with the usual path at the 6th decision, both holding the augments.
2. Engine: what the site and apps recommend when the augments are held (research/augment-interactions/engine_plan.ts).
3. Real games: AramHex's per-champion pick and win rate of each augment (live patch, all ranks), and Nico's archived
   lobbies (aramhex/archive-players.json, 12,490 player-games): holders of the whole combo on any champion and on this
   champion, their win rate with a Wilson 95% range, and the items they finished (aggregates only, nothing per game).

    python3 research/augment-interactions/combo.py --champ Fiora --augs escapade[,purist_caster] [--procs 4] [--json out.json]
         [--no-engine] [--no-search]
Estimated (simulator) wherever the simulator speaks; the champions whose simulated kit falls short of their real damage
share (web/src/data/sim-kit-short.json) are flagged, since the simulator overrates basic-attack items there.
"""
import glob, json, math, os, subprocess, sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "research", "breakpoints"))
os.environ.setdefault("UT_SCORE", "role")
import upgrade_timing as ut  # noqa: E402  (simulator wrapper, states, role weights)

LIST = json.loads(subprocess.run([ut.SIM, "--list", "--json"], capture_output=True, text=True, cwd=os.path.dirname(ut.SIM)).stdout)
LEG = [i for i in LIST["items"] if i["slot"] == "legendary" and i.get("modeled")]
AUGK = {a["key"]: a for a in LIST["augments"]}
CHAMPS = {c["id"].lower(): c for c in LIST["champions"]}
DDV = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/item.json")), key=lambda p: [int(x) for x in p.split("/dd/")[1].split("/")[0].split(".")])[-1]
INAME = {int(k): v["name"] for k, v in json.load(open(DDV))["data"].items()}
for i in LIST["items"]: INAME.setdefault(i["id"], i["name"])
ANAME = {int(k): v for k, v in json.load(open(os.path.join(ROOT, "web/src/data/augment-names.json"))).items()}
LIMITS = json.load(open(os.path.join(ROOT, "web/src/data/item-limits.json")))
KIT_SHORT = json.load(open(os.path.join(ROOT, "web/src/data/sim-kit-short.json")))["champions"]
SEEDS = ut.SEEDS
SCREEN = SEEDS[:2]


def nm(i):
    return INAME.get(i) or INAME.get(i % 100000 if i > 100000 else i) or str(i)


def resolve_aug(s):
    k = s.strip().lower().replace(" ", "_").replace("'", "").replace(",", "").replace("-", "_")
    if k in AUGK: return k
    hits = [a for a in AUGK if k in a or k.replace("_", "") in a.replace("_", "")]
    if len(hits) == 1: return hits[0]
    raise SystemExit(f"augment '{s}': {'ambiguous ' + str(hits) if hits else 'not found'}")


def clash(a, b):
    return any(a in g["items"] and b in g["items"] for g in LIMITS if g["max"] == 1) or a == b


def summ(job):
    champ, items, st, augs, seed = job
    ut.SEED = seed
    return ut.summary(champ, items, st, augs)


# Mages are scored on damage per fight here, not the role's fitted weights: with those, a sustain item's healing is
# measured against a floor of a quarter of a typical mage's healing (84), so Endless Hunger on Karthus with ADAPt (healing
# 37 -> 2,331, damage per fight -10%) scored +556% over Void Staff (2026-12-06). Damage per fight still credits staying
# alive (fights run until the champion goes down). Fighters, assassins and marksmen already fit to damage alone; tanks and
# supports keep the role score (their value isn't damage).
DAMAGE_ONLY = {"mage"}
# Supports: the fitted support weights count damage (-0.27) and own shielding (-0.17) negatively, so Hubris over
# Archangel's on Zilean (damage 1428 -> 1212, shielding 334 -> 0) scored +33% (2026-12-06, flagged to the calibration
# thread). Until that fit is fixed, supports here are scored on damage and heal/shield given to allies, equally
# (research stopgap, an assumption: never shipped as a rule).
SUPPORT_STOPGAP = {"damage": 0.5, "heal_shield_out": 0.5}


def score(a, p, champ):
    """Role-weighted relative change of build p over build a (upgrade_timing.rel1's role score), %."""
    role = ut.CROLE.get(champ.lower()) or ""
    w = {"damage": 1.0} if role in DAMAGE_ONLY else SUPPORT_STOPGAP if role == "support" else ut.WEIGHTS.get(role, {"damage": 1.0})
    typical = ut.ROLE_SCALE.get(ut.CROLE.get(champ.lower()) or "", {})
    on = lambda m: a.get(ut.METRIC[m], 0) > 0
    def ch(m):
        floor = 0.0 if m == "damage" else ut.SCALE_FLOOR * (typical.get(m) or ut._ANY.get(m, 0.0))
        return (p[ut.METRIC[m]] - a[ut.METRIC[m]]) / max(a[ut.METRIC[m]], floor)
    den = max(sum(abs(wt) for m, wt in w.items() if wt and on(m)), 1e-9)
    return 100 * sum(wt * ch(m) for m, wt in w.items() if wt and on(m)) / den


def lead(sa, sp, champ):
    """Mean lead over seeds and its standard error from per-seed summaries."""
    v = [score(a, p, champ) for a, p in zip(sa, sp) if a and p]
    if not v: return None, None
    m = sum(v) / len(v)
    se = (sum((x - m) ** 2 for x in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else 0.0
    return round(m, 1), round(se, 1)


def usual_path(cid):
    b = json.load(open(os.path.join(ROOT, "data/cn/builds", f"{cid}.json")))
    it = b.get("items") or {}
    core = ((it.get("core") or [{}])[0].get("items") or [])[:3]
    boots = [r["items"][0] for r in (it.get("boots") or [])[:1]]
    want = ut.AP if any(ut.ROLE.get(i, set()) & ut.AP for i in core) else ut.AD
    other = sorted(it.get("other") or [], key=lambda r: -r.get("games", 0))
    path = [i for i in core if i in ut.KEY]
    path += [x for x in (r["items"][0] for r in other) if x not in path and x in ut.KEY and ut.ROLE.get(x, set()) & (want | {"tank", "bruiser", "ap_tank"}) and x not in boots][: 6 - len(path)]
    return [x for x in boots if x in ut.KEY], path, b


def search(champ, boots, usual, augs, pool, restrict=None):
    """Greedy: at each decision, the legendary with the best role score over the usual item there. restrict: only these
    item ids are tried (the usual items always are)."""
    chosen, steps = [], []
    for s, st in ut.STATE.items():
        base = boots + chosen
        ref = next((y for y in usual if y not in chosen and not any(clash(y, c) for c in base)), None)
        cands = [i["id"] for i in LEG if i["id"] not in chosen and not any(clash(i["id"], c) for c in base)
                 and (restrict is None or i["id"] in restrict or i["id"] in usual)]
        if ref is None: ref = cands[0]
        jobs = [(champ, base + [x], st, augs, sd) for x in [ref] + cands for sd in SCREEN]
        res = pool.map(summ, jobs)
        by = {}
        for (c, items, _, _, sd), r in zip(jobs, res): by.setdefault(items[-1], []).append(r)
        ranked = sorted(((lead(by[ref], by[x], champ)[0] or -999, x) for x in cands), reverse=True)
        top = [x for _, x in ranked[:5]]
        if ref not in top: top.append(ref)
        jobs = [(champ, base + [x], st, augs, sd) for x in set(top) | {ref} for sd in SEEDS]
        res = pool.map(summ, jobs)
        full = {}
        for (c, items, _, _, sd), r in zip(jobs, res): full.setdefault(items[-1], []).append(r)
        rows = sorted(((lead(full[ref], full[x], champ), x) for x in top), key=lambda r: -(r[0][0] if r[0][0] is not None else -999))
        best_lead, best = rows[0]
        # the usual item stays unless another clears the noise bar over it
        pick = best if best != ref and best_lead[0] is not None and best_lead[0] >= ut.need(best_lead[1]) else ref
        rank = 1 + [x for _, x in ranked].index(ref) if ref in [x for _, x in ranked] else None
        steps.append({"slot": s, "usual": ref, "pick": pick, "usual_rank": rank, "of": len(cands),
                      "top": [{"item": x, "lead": l[0], "se": l[1]} for l, x in rows[:4]]})
        chosen.append(pick)
    return chosen, steps


def whole(champ, boots, a, b, augs, pool):
    st = ut.STATE[6]
    jobs = [(champ, boots + a, st, augs, sd) for sd in SEEDS] + [(champ, boots + b, st, augs, sd) for sd in SEEDS]
    r = pool.map(summ, jobs)
    return lead(r[: len(SEEDS)], r[len(SEEDS):], champ)


def sim_items(path):
    """Engine item ids as simulator ids (Mayhem 22xxxx forms -> base), unmodeled ones dropped."""
    out = []
    for i in path:
        j = i % 100000 if i > 100000 and (i % 100000) in ut.KEY else i
        j = j - 220000 if j > 220000 and (j - 220000) in ut.KEY else j
        if j in ut.KEY and j not in out: out.append(j)
    return out


def whole2(champ, a, b, augs, pool):
    st = ut.STATE[6]
    jobs = [(champ, a, st, augs, sd) for sd in SEEDS] + [(champ, b, st, augs, sd) for sd in SEEDS]
    r = pool.map(summ, jobs)
    return lead(r[: len(SEEDS)], r[len(SEEDS):], champ)


def wilson(w, n):
    if not n: return None
    p, z = w / n, 1.96
    c = (p + z * z / (2 * n)) / (1 + z * z / n)
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return round(100 * p, 1), round(100 * (c - h), 1), round(100 * (c + h), 1)


def ids_of(key):
    a = AUGK[key]["id"]
    # the archive and AramHex carry both id generations (205 and 1205 are ADAPt)
    return {a, a + 1000 if a < 1000 else a - 1000}


def real(cid, keys):
    players = json.load(open("/mnt/project-files/aramhex/archive-players.json"))
    want = [ids_of(k) for k in keys]
    has = lambda p: all(set(p["augments"]) & w for w in want)
    allh = [p for p in players if has(p)]
    mine = [p for p in allh if p["champion_id"] == cid]
    champ_all = [p for p in players if p["champion_id"] == cid]
    def items(ps):
        c = {}
        for p in ps:
            for i in set(p.get("items_in_order") or []):
                if i in INAME or i > 100000: c[i] = c.get(i, 0) + 1
        return sorted(c.items(), key=lambda kv: -kv[1])
    def firsts(ps):
        c = {}
        for p in ps:
            leg = [i for i in (p.get("items_in_order") or []) if (i % 100000 if i > 100000 else i) in ut.KEY]
            if leg: c[leg[0]] = c.get(leg[0], 0) + 1
        return sorted(c.items(), key=lambda kv: -kv[1])
    out = {"combo_any_champ": {"n": len(allh), "win": wilson(sum(p["win"] for p in allh), len(allh))},
           "combo_this_champ": {"n": len(mine), "win": wilson(sum(p["win"] for p in mine), len(mine)),
                                "items": [(nm(i), c) for i, c in items(mine)[:10]], "first": [(nm(i), c) for i, c in firsts(mine)[:5]]},
           "this_champ_all": {"n": len(champ_all), "win": wilson(sum(p["win"] for p in champ_all), len(champ_all))}}
    if len(mine) >= 5:
        base = items([p for p in champ_all if not has(p)])
        nb = max(1, len(champ_all) - len(mine))
        bmap = dict(base)
        out["combo_this_champ"]["build_more"] = sorted(((nm(i), round(100 * c / len(mine)), round(100 * bmap.get(i, 0) / nb)) for i, c in items(mine) if c >= 2),
                                                       key=lambda r: -(r[1] - r[2]))[:8]
    # AramHex: each augment's pick and win rate on this champion
    b = json.load(open(os.path.join(ROOT, "data/cn/builds", f"{cid}.json")))
    al = b["augments"].get("all", [])
    tot = sum(a["games"] for a in al)
    out["aramhex"] = {"champ_aug_avg_win": round(100 * sum(a["win_rate"] * a["games"] for a in al) / tot, 1) if tot else None,
                      "augs": {k: next(({"pick": round(100 * a["pick_rate"], 1), "win": round(100 * a["win_rate"], 1), "games": a["games"]}
                                        for a in al if a["id"] in ids_of(k)), None) for k in keys}}
    return out


def engine(champ_id, keys):
    inp, outp = "/tmp/combo_engine_in.json", "/tmp/combo_engine_out.json"
    json.dump([{"champ": champ_id, "augs": [AUGK[k]["id"] for k in keys]}], open(inp, "w"))
    r = subprocess.run(["npx", "vite-node", "--config", "vitest.config.ts", "../research/augment-interactions/engine_plan.ts", inp, outp],
                       cwd=os.path.join(ROOT, "web"), capture_output=True, text=True, timeout=600)
    if r.returncode: return {"error": r.stderr[-500:]}
    return json.load(open(outp))[0]


def main():
    a = sys.argv
    champ = a[a.index("--champ") + 1]
    keys = [resolve_aug(x) for x in a[a.index("--augs") + 1].split(",")]
    procs = int(a[a.index("--procs") + 1]) if "--procs" in a else os.cpu_count() or 4
    c = CHAMPS.get(champ.lower().replace(" ", "").replace("'", "").replace(".", ""))
    if not c: raise SystemExit(f"champion '{champ}' not found")
    cname, cid = c["id"], c["key"]
    pool_augs = set(c.get("augments") or [])
    rep = {"champ": cname, "augs": [AUGK[k]["name"] for k in keys], "not_in_pool": [AUGK[k]["name"] for k in keys if k not in pool_augs],
           "role": ut.CROLE.get(cname.lower()), "sim_kit_short": cname.lower() in KIT_SHORT}
    boots, usual, _ = usual_path(cid)
    rep["usual"] = [nm(i) for i in boots + usual]
    if "--no-search" not in a:
        with Pool(procs) as pool:
            augs = ",".join(keys)
            w, ws = search(cname, boots, usual, augs, pool)
            n, ns = search(cname, boots, usual, None, pool)
            rep["sim"] = {"with": [nm(i) for i in w], "without": [nm(i) for i in n],
                          "steps_with": [{**s, "usual": nm(s["usual"]), "pick": nm(s["pick"]), "top": [{**t, "item": nm(t["item"])} for t in s["top"]]} for s in ws],
                          "steps_without": [{**s, "usual": nm(s["usual"]), "pick": nm(s["pick"]), "top": [{**t, "item": nm(t["item"])} for t in s["top"]]} for s in ns],
                          # at the 6th decision, all holding the augments: the search's build vs the usual one, and vs its own no-augment build
                          "with_vs_usual": whole(cname, boots, usual, w, augs, pool),
                          "with_vs_without_build": whole(cname, boots, n, w, augs, pool)}
    rep["real"] = real(cid, keys)
    if "--no-engine" not in a:
        e = engine(cname, keys)
        if "error" not in e:
            # the engine's own paths in the simulator, both holding the combo (boots as the engine lists them)
            ew, en = (sim_items(e[k]["path"]) for k in ("with", "without"))
            if ew != en and len(ew) >= 4 and len(en) >= 4:
                with Pool(procs) as pool:
                    e["sim_with_vs_without_path"] = whole2(cname, en, ew, ",".join(keys), pool)
            for k in ("with", "without"):
                e[k]["path"] = [nm(i) for i in e[k]["path"]]
        rep["engine"] = e
    if "--json" in a: json.dump(rep, open(a[a.index("--json") + 1], "w"), indent=1)
    print(render(rep))


def render(r):
    L = [f"## {r['champ']} + {' + '.join(r['augs'])}  (role {r['role']}{', sim kit short: basic-attack items overrated' if r['sim_kit_short'] else ''})"]
    if r["not_in_pool"]: L.append(f"Not in {r['champ']}'s Mayhem pool: {', '.join(r['not_in_pool'])}")
    L.append(f"Usual path (players): {' > '.join(r['usual'])}")
    s = r.get("sim")
    if s:
        L.append(f"Sim build WITH: {' > '.join(s['with'])}")
        L.append(f"Sim build WITHOUT: {' > '.join(s['without'])}")
        l, se = s["with_vs_usual"]
        L.append(f"Full build at 6 items, holding the combo: sim build vs usual path {l:+.1f}% (se {se})")
        l, se = s["with_vs_without_build"]
        L.append(f"  ... vs the build the sim picks without the combo {l:+.1f}% (se {se})")
        L.append("| slot | usual | WITH: top (lead vs usual %) | WITHOUT: top |")
        L.append("|---|---|---|---|")
        for a, b in zip(s["steps_with"], s["steps_without"]):
            f = lambda st: ", ".join(f"{t['item']} {t['lead']:+.1f}" for t in st["top"][:3] if t["lead"] is not None)
            L.append(f"| {a['slot']} | {a['usual']} | {f(a)} | {f(b)} |")
    e = r.get("engine")
    if e and "error" not in e:
        L.append(f"Engine WITH: {' > '.join(e['with']['path'])}" + (f"  (switched to {e['with']['switched']['style']})" if e['with'].get('switched') else ""))
        L.append(f"Engine WITHOUT: {' > '.join(e['without']['path'])}")
        if e.get("sim_with_vs_without_path"):
            l, se = e["sim_with_vs_without_path"]
            L.append(f"  Sim, holding the combo, 6 items: engine's WITH path vs its WITHOUT path {l:+.1f}% (se {se})")
    elif e: L.append(f"Engine: error {e['error'][:200]}")
    re = r["real"]
    ah = re["aramhex"]
    L.append("AramHex (live): " + "; ".join(f"{k}: " + (f"pick {v['pick']}%, win {v['win']}% ({v['games']:,} games)" if v else "no row") for k, v in ah["augs"].items())
             + f"; champion's augment-weighted average {ah['champ_aug_avg_win']}%")
    ca, ct, cc = re["combo_any_champ"], re["combo_this_champ"], re["this_champ_all"]
    L.append(f"Archive: combo on any champion n={ca['n']} win {ca['win']}; on {r['champ']} n={ct['n']} win {ct['win']} (all {r['champ']} n={cc['n']} win {cc['win']})")
    if ct.get("items"): L.append(f"  {r['champ']} holders finished: " + ", ".join(f"{i} {c}" for i, c in ct["items"]))
    if ct.get("build_more"): L.append("  built more than other " + r["champ"] + " players (% holders vs others): " + ", ".join(f"{i} {a}/{b}" for i, a, b in ct["build_more"]))
    return "\n".join(L)


if __name__ == "__main__":
    main()
