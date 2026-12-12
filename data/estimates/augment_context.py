#!/usr/bin/env python3
"""Per champion x augment context for the champion page's augment list (augment_context.json; Nico 2026-12-11:
"something for each augment to display as context", chips by the augment's name).

  stat: what the augment adds to the champion's AD, AP and HP at level 18, averaged over real builds of the champion
        (the augment's holders' builds when 5+, else any player's, up to 40): the stat sheet with the augment minus
        without it, on the same build (simulator --sheets, as the Hand of Baron gain was measured). Only augments
        whose stat sheet changes are kept; one whose effect is rolled per fight (Mad Scientist) instead gets
        `forms`, each form's gain computed from the champion's sheet and the augment's own values.
  mix:  the share of the champion's damage of each type (physical, magic, true) with the augment vs without, from real
        games: 15+ players with it and 15+ without on the same champion, the most moved type moving 5+ points at 2+
        standard errors.
  sim:  where the effect is a plain amount, the Simulator's estimate (shown with ≈) on the champion's most common real
        build, 300 fights with and without the augment on the same seed: damage per fight (%), healing and shielding
        per fight, crowd control seconds, and the damage-type shares. Augments that grant move speed, range or size get
        no damage, healing or CC estimate (the fights don't model kiting or hitboxes); their damage-type shift still
        shows.
Only aggregates are written (no players, no games). No win rates (owner-only).

    python3 data/estimates/augment_context.py /path/to/archive-players.json /path/to/archive-damage.json

Needs simulator/mayhem_sim (make -C simulator mayhem_sim). Standard library only.
"""
import collections, json, math, multiprocessing, os, re, statistics as st, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SIM = os.path.join(ROOT, "simulator")
OUT = os.path.join(HERE, "augment_context.json")
BUILDS, HOLDER_BUILDS, MIN_ITEMS = 40, 5, 4
MIN_MIX, MIX_PTS, MIX_Z = 15, 0.05, 2.0
STATS = {"ad": "attackDamage", "ap": "abilityPower", "hp": "maxHealth"}
TRIALS, SEED = 300, 7
# Effect keys that move the champion, reach farther or change its size: not a plain amount (Nico 2026-12-11: no
# Simulator numbers for move speed, hitbox or kiting).
NOT_SCALAR = re.compile(r"(^|_)ms($|_)|ms_pct|move|size|^range_|_to_ms")
# Which estimate an augment may show, by what its own effect keys do: a healing or shielding estimate only for an augment
# that heals or shields, crowd control only for one that applies it, damage only for one that isn't purely defensive
# (a tankier champion lives longer and so does more of everything, which is not the augment's own effect).
HEALS = re.compile(r"heal|shield|vamp|lifesteal|hsp")
CCS = re.compile(r"(^|_)cc($|_)|fear|slow")
DEFENSIVE = re.compile(r"(^|_)(hp|armor|mr|resist|tenacity|invuln|revive|lifeline|delay|taken|reduction|unstoppable|stealth|crit_defend|dash_armor|dash_mr)|heal|shield|vamp|lifesteal|hsp|regen")


def fight(champ, items, aug):
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--items", ",".join(items), "--trials", str(TRIALS),
           "--seed", str(SEED), "--threads", "1", "--json"] + (["--augs", aug] if aug else [])
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try:
        return json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError):
        return None


def sim_champion(job):
    """One champion's Simulator estimates: augment id -> {dmg, heal, cc, mix} (only what moved enough)."""
    ch, items, keys = job  # keys: (augment key, id, {"dmg", "heal", "cc"} it may show)
    base = fight(ch, items, None)
    if not base or not base.get("damage_per_fight"): return ch, {}
    hs = lambda x: x.get("healing", 0) + x.get("shielding", 0) + x.get("heal_shield_out", 0)
    mix = lambda x: [x.get("share_by_type", {}).get(t, 0) for t in ("physical", "magic", "true")]
    out = {}
    for k, aid, may in keys:
        w = fight(ch, items, k)
        if not w: continue
        e = {}
        d = w["damage_per_fight"] / base["damage_per_fight"] - 1
        if "dmg" in may and abs(d) >= 0.03: e["dmg"] = round(d, 3)
        h = hs(w) - hs(base)
        if "heal" in may and abs(h) >= 250: e["heal"] = round(h)
        c = w.get("cc_seconds", 0) - base.get("cc_seconds", 0)
        if "cc" in may and abs(c) >= 0.3: e["cc"] = round(c, 1)
        f, t = mix(base), mix(w)
        if max(abs(a - b) for a, b in zip(f, t)) >= MIX_PTS: e["mix"] = {"from": [round(x, 3) for x in f], "to": [round(x, 3) for x in t]}
        if e: out[str(aid)] = e
    return ch, out


def sheets(reqs):
    out = subprocess.run([os.path.join(SIM, "mayhem_sim"), "--sheets", "-"], input="\n".join(json.dumps(r) for r in reqs),
                         capture_output=True, text=True, cwd=SIM, check=True)
    lines = [json.loads(l) for l in out.stdout.splitlines() if l.strip()]
    assert len(lines) == len(reqs), (len(lines), len(reqs), out.stderr[:300])
    return lines


def main(players_path, damage_path):
    items = json.load(open(os.path.join(SIM, "data/items.json")))["items"]
    id2item = {int(v["id"]): k for k, v in items.items() if v.get("id")}
    augs = json.load(open(os.path.join(SIM, "data/augments.json")))["augments"]
    id2aug = {int(v["id"]): k for k, v in augs.items() if v.get("id")}
    sim_champs = {int(c["champion_id"]): c["id"] for c in json.load(open(os.path.join(SIM, "data/champions.json")))["champions"]
                  if c.get("champion_id") is not None}
    alias = {v: k for k, v in json.load(open(os.path.join(ROOT, "web/src/data/champion-ids.json"))).items()}

    P = json.load(open(players_path))
    dmg = {(str(d["game"]), int(d["champion_id"])): d for d in json.load(open(damage_path))}
    lst = lambda v: json.loads(v) if isinstance(v, str) else (v or [])
    rows = collections.defaultdict(list)  # champion id -> [(augment ids, build, damage shares)]
    for p in P:
        cid = int(p["champion_id"])
        if cid not in alias: continue
        build = tuple(id2item[i] for i in lst(p.get("items_in_order")) if i in id2item)[:6]
        d = dmg.get((str(p["game"]), cid))
        tot = d and (d["physical"] + d["magic"] + d["true"])
        mix = (d["physical"] / tot, d["magic"] / tot, d["true"] / tot) if tot else None
        rows[cid].append((set(lst(p.get("augments"))), build, mix))

    # Which augments change a stat sheet at all: each one on three champions' real builds; rolled ones (the sheet
    # differs by seed) are left to `forms`.
    probe = [] if SIM_ONLY else [(sim_champs[c], b) for c in (221, 103, 516) if c in sim_champs for _, b, _ in rows[c] if len(b) >= MIN_ITEMS][:15]
    keys = sorted(augs) if probe else []
    reqs = [{"champ": ch, "level": 18, "items": list(b), "augs": []} for ch, b in probe]
    reqs += [{"champ": ch, "level": 18, "items": list(b), "augs": [k]} for k in keys for ch, b in probe]
    res = sheets(reqs) if reqs else []
    base = res[:len(probe)]
    stat_augs = []
    for n, k in enumerate(keys):
        got = res[len(probe) * (n + 1):len(probe) * (n + 2)]
        if any("error" not in g and "error" not in b and abs(g[s] - b[s]) > 0.5 for g, b in zip(got, base) for s in STATS.values()):
            stat_augs.append(k)
    rolled = [k for k, v in augs.items() if "mad_scientist" in v.get("effects", {})]
    stat_augs = [k for k in stat_augs if k not in rolled]

    out = {}
    if SIM_ONLY:
        out = json.load(open(OUT))["champions"]
        for c in out.values():
            for v in c.values(): v.pop("sim", None)
        rows = {}
    for cid, rs in sorted(rows.items()):
        if cid not in sim_champs: continue
        ch = sim_champs[cid]
        everyone = [b for _, b, _ in rs if len(b) >= MIN_ITEMS][:BUILDS]
        if not everyone: continue
        plan = []
        for k in stat_augs + rolled:
            aid = int(augs[k]["id"])
            held = [b for a, b, _ in rs if aid in a and len(b) >= MIN_ITEMS][:BUILDS]
            use, src = (held, "holders") if len(held) >= HOLDER_BUILDS else (everyone, "all")
            plan.append((k, aid, use, src))
        reqs, idx = [], []
        for k, aid, use, src in plan:
            for b in use:
                reqs.append({"champ": ch, "level": 18, "items": list(b), "augs": []})
                if k not in rolled: reqs.append({"champ": ch, "level": 18, "items": list(b), "augs": [k]})
        res = iter(sheets(reqs))
        champ = {}
        for k, aid, use, src in plan:
            if k in rolled:
                e = augs[k]["effects"]
                big = {"ad": [], "ap": [], "hp": []}
                for b in use:
                    s = next(res)
                    if "error" in s: continue
                    big["ad"].append(e.get("mad_ad_amp", 0) * s["bonusAttackDamage"])
                    big["ap"].append(e.get("mad_ap_amp", 0) * s["abilityPower"])
                    big["hp"].append(e.get("mad_hp_pct", 0) * s["maxHealth"])
                if not big["ap"]: continue
                champ[str(aid)] = {"forms": {"big": {s: round(st.mean(v)) for s, v in big.items()},
                                             "small": {"ah": e.get("mad_ah", 0), "ms": e.get("mad_ms_pct", 0)}},
                                   "builds": len(use), "from": src}
                continue
            gain = {s: [] for s in STATS}
            for b in use:
                w, g = next(res), next(res)
                if "error" in w or "error" in g: continue
                for s, key in STATS.items(): gain[s].append(g[key] - w[key])
            if not gain["ad"]: continue
            mean = {s: round(st.mean(v)) for s, v in gain.items()}
            if any(mean.values()): champ[str(aid)] = {"stat": mean, "builds": len(use), "from": src}
        # Damage mix, real games.
        withmix = [(a, m) for a, _, m in rs if m]
        for aid in {a for a, _ in withmix for a in a}:
            h = [m for a, m in withmix if aid in a]; o = [m for a, m in withmix if aid not in a]
            if len(h) < MIN_MIX or len(o) < MIN_MIX: continue
            best = None
            for t in range(3):
                hv, ov = [m[t] for m in h], [m[t] for m in o]
                d = st.mean(hv) - st.mean(ov)
                se = math.sqrt(st.pvariance(hv) / len(hv) + st.pvariance(ov) / len(ov)) or 1e-9
                if abs(d) >= MIX_PTS and abs(d) / se >= MIX_Z and (not best or abs(d) > abs(best[1])): best = (t, d)
            if best:
                champ.setdefault(str(aid), {})["mix"] = {
                    "from": [round(st.mean(m[t] for m in o), 3) for t in range(3)],
                    "to": [round(st.mean(m[t] for m in h), 3) for t in range(3)], "n": len(h)}
        if champ: out[alias[cid]] = champ

    # Simulator estimates, on the champion's most common real build, its Mayhem pool's augments.
    common = json.load(open(os.path.join(SIM, "viewer/replay-data/common-builds.json")))["champions"]
    pools = json.load(open(os.path.join(SIM, "data/augment_pools.json")))["pools"]
    def may(v):
        ks = list(v.get("stats", {})) + list(v.get("effects", {}))
        if any(NOT_SCALAR.search(x) for x in ks): return set()
        return ({"dmg"} if any(not DEFENSIVE.search(x) for x in ks) else set()) | ({"heal"} if any(HEALS.search(x) for x in ks) else set()) | ({"cc"} if any(CCS.search(x) for x in ks) else set())
    jobs = []
    for cid, ch in sorted(sim_champs.items()):
        if cid not in alias or not common.get(ch) or str(cid) not in pools: continue
        keys = [(k, int(augs[k]["id"]), may(augs[k])) for k in pools[str(cid)] if k in augs and (augs[k].get("stats") or augs[k].get("effects"))]
        jobs.append((ch, common[ch][0]["items"], keys))
    name = {v: alias[k] for k, v in sim_champs.items() if k in alias}
    with multiprocessing.Pool(int(os.environ.get("JOBS", "2"))) as pool:
        for ch, res in pool.imap_unordered(sim_champion, jobs):
            for aid, e in res.items():
                out.setdefault(name[ch], {}).setdefault(aid, {})["sim"] = e
    json.dump({"about": __doc__.split("\n\n")[0].strip(),
               "format": "alias -> augment id -> {stat: {ad, ap, hp}, builds, from: holders | all} | {forms: {big: {ad, ap, hp}, small: {ah, ms}}, builds, from}, mix: {from: [physical, magic, true], to: [...], n} (real), sim: {dmg (fraction), heal, cc (s), mix: {from, to}} (Simulator, estimated)",
               "champions": out}, open(OUT, "w"), separators=(",", ":"))
    print(len(out), "champions;", sum(1 for c in out.values() for v in c.values() if "stat" in v), "stat gains;", sum(1 for c in out.values() for v in c.values() if "sim" in v), "estimates;", sum(1 for c in out.values() for v in c.values() if "mix" in v), "mix shifts")


SIM_ONLY = "--sim-only" in sys.argv  # keep the stat and real-games parts, redo the Simulator's

if __name__ == "__main__":
    main(*[a for a in sys.argv[1:] if not a.startswith("--")][:2])
