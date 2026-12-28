#!/usr/bin/env python3
"""One calibration from simulator results to real win-rate gaps, shared by everything that turns a simulator gap into
a decision (Nico 2026-11-30: one fit, not one per thread; build pivots, engine weights and the weekly accuracy check
read this one).

Pairs (public AramHex data, latest patch): each champion's real build (tools/real_builds.py) with and without each of
its most held Legendary items, and with and without each of its most picked augments the simulator models (300+ games
each, up to 10 of each). Real value: the holders' win rate minus the champion's, shrunk by 400 games. Correlated, not
causal: holders differ in more than the item.

Simulator value: the change in each result when the item or augment is added (damage, alive, taken, mitigated,
healing, shielding, heal_shield_out, cc, ally_gain: the damage allies gain from your buffs, marks and resist cuts), as a share of the champion's typical value of that result. Both sides are
centred within the champion and kind (items, augments), so only differences between a champion's own options count.

Model, per role: real gap in win-rate points = sum over results of beta x the result's change (ridge, weighted by
games, ridge strength picked by held-out error). Items and augments share most of each beta and keep a small deviation
of their own (KIND_RIDGE; beta_item and beta_augment beside the shared beta). Per champion: a multiplier on the
prediction, shrunk toward 1 by how many pairs the champion has (n / (n + SHRINK)); it corrects a kit the simulator misjudges in every build (one
whose damage it rates too high scales down).

Whole builds (graded, not fitted): each champion's top 3-item cores from the last two patches with cores (AramHex
cores.json, 300+ games), boots + the core against boots alone, centred within the champion; held_out.core grades the
calibration and the role score on them (2026-12-04: 942 clear pairs, 55.1% vs 54.8%, both near a coin flip).

Graded held out (the weekly accuracy check reads this):
  champion folds  beta fitted without the champion, then its pairs predicted: within-champion rank agreement,
                  direction agreement on pairs of its options whose real gap is clear (2+ standard errors),
                  calibration slope (real on predicted; 1 = right size) and error in points; the same for the current
                  site score (web/src/data/item-purpose.json weights) as the baseline.
  corrections     each champion's multiplier fitted on its items and tested on its augments, and the other way.

    python3 simulator/tools/calibration.py [--trials 400] [--set k=v] [--out simulator/analysis/calibration.json]

Use it from Python: `from calibration import predict` (tools/ on sys.path), predict(champion, role, with_results,
without_results, kind="item" or "augment") -> expected gap in win-rate points; or read beta and the multipliers from the JSON.
Writes only aggregates (public AramHex data and simulator output).
"""
import argparse
import datetime
import json
import math
import os
import statistics as st
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
R = os.path.dirname(SIM)
sys.path.insert(0, HERE)
from real_builds import load, real_build, spearman  # noqa: E402

RESULTS = ["damage", "alive", "taken", "mitigated", "healing", "shielding", "heal_shield_out", "cc", "ally_gain", "move_speed"]
SUMMARY = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
           "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds",
           "ally_gain": "ally_gain", "move_speed": "bonus_move_speed"}
# Results with ONE coefficient for every role (Nico 2026-12-01, "Yes all" to disagreement question 1: one move-speed
# value learned from every option that grants it, same for all champions). Fitted on all roles' pairs together, each
# role keeping its own coefficients for the rest (a weighted ridge of strength SHARED_RIDGE); written into every role's
# beta, so predict() reads it like any other. Held out 2026-12-03 (3,432 pairs): error 1.566 -> 1.554, direction on
# clear pairs 63.5% -> 63.9%, rank 0.311 -> 0.320 (research/calibration-tests).
# REMOVED 2026-12-04 (Nico: "any gaps closed with misleading assumptions?"): a "style" input, which was not a
# simulator result: the part of a pair's real gap that comes from WHO takes the option (Nico
# 2026-12-03 deviation review: "augment value depends on the build path you're on"; Spell Split's public lift mixes AP
# and crit Ashe). Per pair, sum over build styles of (share of holders in the style - champion's share) x (style's win
# rate - champion's), in points: style shares and win rates from AramHex item holders (an item's own holders left out
# of the win rates it uses), holders' lean from STYLE_AFFINITY (tools/build_style_affinity.py, archive, pooled over
# champions). One shared coefficient; simulator summaries never carry it, so predict() gives an option's value within
# the build style it is played in. Held out 2026-12-03 (3,432 pairs): error 1.554 -> 1.490, direction on clear pairs
# 63.8% -> 65.1%, rank 0.315 -> 0.346. That gain was leakage: the held-out champion's own real build-style win rates
# went into its graded predictions (45% of the held-out skill, 13.0 vs 7.3; coefficient 2.2 where a pure selection
# correction would be 1), and as a fit-only control it changed the simulator-only error by 0.005 (1.401 -> 1.396).
# The style helpers below stay for tools/build_style_affinity.py (research/calibration-tests).
SHARED = ("move_speed",)
SHARED_RIDGE = 30.0
STYLE_AFFINITY = os.path.join(R, "research", "selection-bias", "style-affinity.json")
STYLES = ("crit", "onhit", "lethality", "ap", "fighter", "tank")
MIN_GAMES, PRIOR, PER_CHAMP, MIN_PAIRS = 300, 400, 10, 5
FOLDS, RIDGE, SHRINK = 5, (0.0, 0.3, 1.0, 3.0, 10.0, 30.0), 12.0
# Whole-build comparisons (Nico 2026-12-04, "Do 1-5" item 2): each champion's top 3-item cores (AramHex cores.json,
# 300+ games), simulated as boots + the core, graded held out against the role score. They are graded only, not
# fitted (FIT_KINDS), until they carry their own evidence; --fit-cores fits on them too.
FIT_KINDS = ("item", "augment")
# Items and augments partly get their own coefficients (2026-12-28): the same simulated gain goes with different real
# points from an item than from an augment (why is not known; an item also costs gold and a slot). Each role keeps one
# shared beta plus a deviation, + for items and - for augments, held near zero by this extra ridge. Held out, 300 vs
# none: error 1.431 -> 1.411 (95% -0.032 to -0.008), direction 67.0% -> 67.5% (-0.2 to +1.2 points, not clear alone);
# the error also falls on 16.23 and 16.22 real games. 100 and 1000 help too. None = one beta for both.
KIND_RIDGE = 300.0
MIN_CORES, CORE_PATCHES = 3, 2  # cores from the latest CORE_PATCHES patches that have them (different games each)
# A result's change is capped at this share of the champion's typical value: healing and shielding changes run to
# several times it for champions who barely heal, and those few pairs otherwise set the size of every prediction
# (held-out calibration slope 0.22 uncapped). Picked by held-out error with the ridge strength.
CLIPS = (0.25, 0.5, 1.0, None)
DEFAULT_OUT = os.path.join(SIM, "analysis", "calibration.json")
SIM_BIN = os.path.join(SIM, "mayhem_sim")
# Situation offsets per item, in win-rate points (research/selection-bias, 2026-11-30: BotRK is bought into tanky
# teams and looks 1.4 points worse than it is, Rabadon's is bought when ahead; shrunk, spread about 0.35 points).
# Added to an item's real gap before fitting when the file is there; keyed by item id (Mayhem copies are 120000 +).
OFFSETS = os.path.join(R, "research", "selection-bias", "item-situation-offsets-shrunk.json")
# The clearest of them measured, not shrunk (Nico 2026-12-01: BotRK, Randuin's, Rabadon's and the three anti-heal
# items); they replace the shrunk value for those items. Rescanned 2026-12-05 with enemy-comp covariates (shield and
# healing kits and items, assassins, marksmen, tanks, lockdown ults); each clear item also carries "by_champion",
# its offset measured without that champion's archive games, so a graded champion's own games never set its target.
CLEAR_OFFSETS = os.path.join(R, "research", "selection-bias", "item-situation-offsets-clear.json")


def results_of(summary):
    """The simulator results the calibration reads, from a --json build summary."""
    return {m: float(summary.get(SUMMARY[m], 0.0)) for m in RESULTS}


def legendary_ids():
    """Legendary item ids (base ids) the simulator models, with their roles."""
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    return {v["id"] % 10000: set(v.get("roles", [])) for v in items.values() if v.get("id") and v.get("slot") == "legendary"}


def style_tags(roles):
    """Build styles of an item from its roles (as research/type-switch/style_cutoff.py, plus tank)."""
    s = set()
    if "crit" in roles: s.add("crit")
    if roles & {"onhit", "ap_onhit"}: s.add("onhit")
    if "lethality" in roles: s.add("lethality")
    if roles & {"ap", "ap_onhit", "ap_tank"}: s.add("ap")
    if roles & {"ad", "ability_ad"} and not roles & {"crit", "lethality", "onhit"}: s.add("fighter")
    if roles & {"tank", "ap_tank"} and not s - {"ap"}: s.add("tank")
    return s


def style_of(item_ids, legendary):
    """A build's style as shares: each finished legendary's styles split evenly (None when it has none)."""
    n = defaultdict(float)
    for i in item_ids:
        t = style_tags(legendary.get(i % 10000, set()))
        for x in t:
            n[x] += 1 / len(t)
    z = sum(n.values())
    return {x: v / z for x, v in n.items()} if z else None


def champion_styles(patch, legendary=None):
    """Per champion id: (style shares, style win rates), from AramHex legendary holders (games split over an item's
    styles; styles under 2% dropped), plus each item's own (games, wins, styles) for leaving it out."""
    legendary = legendary or legendary_ids()
    hx = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
    out = {}
    for cid, row in hx.items():
        g, w, own = defaultdict(float), defaultdict(float), {}
        for i, (gi, wi) in row.get("items", {}).items():
            t = style_tags(legendary.get(int(i) % 10000, set())) if int(i) % 10000 in legendary else set()
            for x in t:
                g[x] += gi / len(t)
                w[x] += wi / len(t)
            if t:
                own[int(i)] = (gi, wi, t)
        tot = sum(g.values())
        if not tot:
            continue
        mix = {x: v / tot for x, v in g.items() if v / tot >= 0.02}
        z = sum(mix.values())
        out[int(cid)] = ({x: v / z for x, v in mix.items()}, ({x: (g[x], w[x]) for x in mix}, own))
    return out


def style_offsets(patch):
    """{champion id: {(kind, key): build-style part of the real gap, in points}} (see SHARED); {} without the file."""
    if not os.path.exists(STYLE_AFFINITY):
        return {}
    aff = json.load(open(STYLE_AFFINITY))["affinity"]
    by_id, _ = load()
    out = {}
    for cid, (mix, (gw, own)) in champion_styles(patch).items():
        rate = {x: w / g for x, (g, w) in gw.items()}
        iid_of = {by_id[i]: i for i in own if i in by_id}
        row = {}
        for o, a in aff.items():
            kind, key = o.split(":", 1)
            q = {x: sh * a.get(x, 1.0) for x, sh in mix.items()}
            z = sum(q.values())
            r = rate
            iid = iid_of.get(key) if kind == "item" else None
            if iid is not None:  # the item's own holders left out of the style win rates it uses
                gi, wi, t = own[iid]
                r = {x: ((gw[x][1] - wi / len(t)) / (gw[x][0] - gi / len(t)) if x in t and gw[x][0] - gi / len(t) > 1
                         else rate[x]) for x in mix}
            base = sum(mix[x] * r[x] for x in mix)
            row[(kind, key)] = 100 * sum((q[x] / z - mix[x]) * (r[x] - base) for x in mix)
        out[cid] = row
    return out


def change(with_r, without_r, scale, clip=None):
    """Each result's change as a share of the champion's typical value of it (0 where the champion never has any),
    capped at +-clip."""
    x = [(with_r.get(m, 0.0) - without_r.get(m, 0.0)) / scale[m] if scale.get(m, 0) > 0 else 0.0 for m in RESULTS]
    return [max(-clip, min(clip, v)) for v in x] if clip else x


_CAL = None
SCALE_FLOOR = 0.25  # a champion's scale for a result is at least this share of its role's typical scale


def beta_of(role_fit, kind=None):
    """A role's coefficients for an "item" or "augment" change; the shared ones for anything else (whole builds)."""
    key = {"item": "beta_item", "augment": "beta_augment"}.get(kind)
    return role_fit.get(key) or role_fit["beta"]


def predict(champion, role, with_results, without_results, cal=None, kind=None):
    """Expected real win-rate gap, in points, of the build with `with_results` over the one with `without_results`
    (both simulator summaries or results_of() dicts), for this champion and role. `kind`: "item" or "augment" when
    that is all that differs between the two builds."""
    global _CAL
    cal = cal or _CAL or json.load(open(DEFAULT_OUT))
    _CAL = cal
    w = {m: float(with_results.get(m, with_results.get(SUMMARY[m], 0.0))) for m in RESULTS}
    o = {m: float(without_results.get(m, without_results.get(SUMMARY[m], 0.0))) for m in RESULTS}
    typical = cal.get("role_scales", {}).get(role, {})
    floor = cal.get("scale_floor", 0)
    scale = cal["scales"].get(champion) or {m: max(abs(o[m]), floor * typical.get(m, 0), 1e-9) for m in RESULTS}
    beta = beta_of(cal["roles"][role], kind)
    raw = sum(beta.get(m, 0.0) * x for m, x in zip(RESULTS, change(w, o, scale, cal.get("clip"))))
    return raw * cal["champion_multiplier"].get(champion, 1.0)


SEED = 7  # the simulator's seed for every run (--seed; knob trials repeat a test on a second seed)


def sim(champ, items, augs, trials, extra):
    cmd = [SIM_BIN, "--champ", champ, "--items", ",".join(items), "--trials", str(trials),
           "--seed", str(SEED), "--threads", "1", "--json"] + extra
    if augs:
        cmd += ["--augs", ",".join(augs)]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
    try:
        return results_of(json.loads(r.stdout)["builds"][0]["summary"])
    except (ValueError, KeyError, IndexError):
        return None


def pairs(trials, extra):
    by_id, aug_by_id = load()
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    augments = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    real_items = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
    real_augs = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "augments.json")))
    patches = sorted((p for p in os.listdir(os.path.join(R, "data", "aramhex", "patches"))
                      if os.path.exists(os.path.join(R, "data", "aramhex", "patches", p, "cores.json")) and p <= patch),
                     key=lambda p: [int(x) for x in p.split(".")])[-CORE_PATCHES:]
    core_data = [(p, json.load(open(os.path.join(R, "data", "aramhex", "patches", p, "cores.json"))),
                  json.load(open(os.path.join(R, "data", "aramhex", "patches", p, "items.json")))) for p in patches]
    offsets = json.load(open(OFFSETS)) if os.path.exists(OFFSETS) else {}
    by_champion = {}  # clear offsets measured without the graded champion's own archive games (2026-12-05)
    if os.path.exists(CLEAR_OFFSETS):
        clear = json.load(open(CLEAR_OFFSETS))["offsets"]
        offsets.update({k: v["offset"] for k, v in clear.items()})
        by_champion = {k: v["by_champion"] for k, v in clear.items() if v.get("by_champion")}

    def offset(k, champion_id):
        i = items[k]["id"]
        key = str(i) if str(i) in offsets else str(i - 120000)
        return by_champion.get(key, {}).get(str(champion_id), offsets.get(key, 0.0)) / 100.0
    jobs = []
    for c in champs:
        rb = real_build(c, by_id, aug_by_id)
        ri = real_items.get(str(c["champion_id"]))
        if not rb or not ri or not c.get("role"):
            continue
        base_items, augs = rb
        games, wins = ri["all"]
        wr = wins / games
        for kind, table in (("item", ri["items"]), ("augment", real_augs.get(str(c["champion_id"])) or {})):
            cands = []
            for xid, (g, w) in table.items():
                if g < MIN_GAMES:
                    continue
                k = (by_id if kind == "item" else aug_by_id).get(int(xid))
                if not k or (kind == "item" and items[k].get("slot") != "legendary") or (kind == "augment" and k not in augments):
                    continue
                p = w / g
                lift = (p - wr) * g / (g + PRIOR) + (offset(k, c["champion_id"]) if kind == "item" else 0.0)
                cands.append((g, k, lift, math.sqrt(max(p * (1 - p), 1e-6) / g)))
            for g, k, lift, se in sorted(cands, reverse=True)[:PER_CHAMP]:
                if kind == "item":
                    rest = [i for i in base_items if i != k]
                    boots = [i for i in rest if items[i].get("slot") == "boots"][:1]
                    base = boots + [i for i in rest if items[i].get("slot") != "boots"][:4]
                    jobs.append((c["id"], c["role"], kind, k, lift, se, g, (base, augs), (base + [k], augs), games))
                else:
                    rest = [x for x in augs if x != k][:3]
                    jobs.append((c["id"], c["role"], kind, k, lift, se, g, (base_items, rest), (base_items, rest + [k]), games))
        boots = [i for i in base_items if items[i].get("slot") == "boots"][:1]
        for cp, real_cores, cp_items in core_data:
            ca = (cp_items.get(str(c["champion_id"])) or {}).get("all")
            if not ca:
                continue
            cwr = ca[1] / ca[0]
            for ids, g, w in real_cores.get(str(c["champion_id"]), []):
                ks = [by_id.get(int(i)) for i in ids]
                if g < MIN_GAMES or not all(ks) or any(items[k].get("slot") != "legendary" for k in ks):
                    continue
                p = w / g
                jobs.append((c["id"], c["role"], "core", f"{cp}:" + "+".join(ks), (p - cwr) * g / (g + PRIOR),
                             math.sqrt(max(p * (1 - p), 1e-6) / g), g, (boots, augs), (boots + ks, augs), ca[0]))

    def run(j):
        b, f = sim(j[0], *j[7], trials, extra), sim(j[0], *j[8], trials, extra)
        return None if not b or not f else {"champ": j[0], "role": j[1], "kind": j[2], "key": j[3], "lift": j[4], "se": j[5],
                                            "games": j[6], "champ_games": j[9], "without": b, "with": f}

    with ThreadPoolExecutor(os.cpu_count()) as ex:
        done = list(ex.map(run, jobs))
    rows = [r for r in done if r]
    # A simulator run that fails (an unknown item or augment key, a crash) drops its pair from the fit. Say how many and
    # which champions, so a whole champion falling out never reads as "no change" (knob trials, 2026-12-14).
    failed = [j for j, r in zip(jobs, done) if not r]
    if failed:
        champs = sorted({j[0] for j in failed})
        print(f"::warning::calibration: {len(failed)} of {len(jobs)} simulator pairs failed and were left out "
              f"({len(champs)} champions: {', '.join(champs[:12])}{' ...' if len(champs) > 12 else ''})", file=sys.stderr)
    return patch, rows


def design(rows, clip=None, patch=None):
    """Per champion: its result scales, and each pair's centred change and centred real lift (points)."""
    scales, out = {}, []
    by = defaultdict(list)
    for r in rows:
        by[r["champ"]].append(r)
    for c, rs in by.items():
        fr = [r for r in rs if r["kind"] in FIT_KINDS] or rs
        scales[c] = {m: st.mean(abs(r["without"].get(m, 0.0)) for r in fr) for m in RESULTS}
    role_scales = role_typical(scales, {c: rs[0]["role"] for c, rs in by.items()})
    for c, rs in by.items():
        # a result the champion barely has (Swain's healing on an AD build, 130 vs 210) is measured against the
        # role's typical value, so a tiny base can't turn a small change into a large share
        scales[c] = {m: max(v, SCALE_FLOOR * role_scales[rs[0]["role"]][m]) for m, v in scales[c].items()}
        for kind in ("item", "augment", "core"):
            ks = [r for r in rs if r["kind"] == kind]
            if len(ks) < (MIN_CORES if kind == "core" else MIN_PAIRS):
                continue
            xs = [change(r["with"], r["without"], scales[c], clip) for r in ks]
            mx = [st.mean(x[i] for x in xs) for i in range(len(RESULTS))]
            my = st.mean(r["lift"] for r in ks)
            for r, x in zip(ks, xs):
                out.append({**r, "x": [a - b for a, b in zip(x, mx)], "y": 100 * (r["lift"] - my), "se_pts": 100 * r["se"]})
    return scales, out, role_scales


def role_typical(scales, role_of):
    """Each role's median champion scale for every result."""
    out = {}
    for role in set(role_of.values()):
        cs = [scales[c] for c in scales if role_of[c] == role]
        out[role] = {m: st.median(s[m] for s in cs) for m in RESULTS}
    return out


def fit(ds, alpha, cols=None, y_off=None, kind_ridge=None):
    """Ridge beta on the result columns `cols` (default all), on y minus y_off (the shared results' part). With
    kind_ridge, the shared beta followed by the item deviation (the augment one is its opposite)."""
    cols = list(range(len(RESULTS))) if cols is None else cols
    X = np.array([[d["x"][i] for i in cols] for d in ds])
    pen = np.full(len(cols), float(alpha))
    if kind_ridge is not None:
        X = np.hstack([X, X * np.array([kind_sign(d) for d in ds])[:, None]])
        pen = np.concatenate([pen, pen + kind_ridge])
    y = np.array([d["y"] for d in ds]) - (np.array(y_off) if y_off is not None else 0.0)
    w = np.array([1.0 / (d["se_pts"] ** 2 + 1.0) for d in ds])  # 1 point of real noise beyond sampling
    sd = X.std(axis=0)
    sd[sd == 0] = 1.0
    Z = X / sd
    A = Z.T @ (Z * w[:, None]) + np.diag(pen * w.sum() / len(ds))
    b = np.linalg.solve(A, Z.T @ (w * y))
    return b / sd


def kind_sign(d):
    """+1 item, -1 augment, 0 a whole build (its items stand in for each other, so it reads the shared beta)."""
    return {"item": 1.0, "augment": -1.0}.get(d["kind"], 0.0)


def fit_shared(ds):
    """The SHARED results' one coefficient each: a weighted ridge on all roles' pairs together, every role with its own
    columns for the other results."""
    if not SHARED:
        return np.zeros(0)
    own = [i for i, m in enumerate(RESULTS) if m not in SHARED]
    sh = [RESULTS.index(m) for m in SHARED]
    roles = sorted({d["role"] for d in ds})
    ri = {r: i for i, r in enumerate(roles)}
    k = len(own)
    X = np.zeros((len(ds), len(roles) * k + len(sh)))
    for j, d in enumerate(ds):
        X[j, ri[d["role"]] * k:(ri[d["role"]] + 1) * k] = [d["x"][i] for i in own]
        X[j, len(roles) * k:] = [d["x"][i] for i in sh]
    y = np.array([d["y"] for d in ds])
    w = np.array([1.0 / (d["se_pts"] ** 2 + 1.0) for d in ds])
    sd = X.std(axis=0)
    sd[sd == 0] = 1.0
    Z = X / sd
    A = Z.T @ (Z * w[:, None]) + SHARED_RIDGE * w.sum() / len(ds) * np.eye(X.shape[1])
    return (np.linalg.solve(A, Z.T @ (w * y)) / sd)[len(roles) * k:]


def wilson(k, n, z=1.96):
    """95% interval of a proportion k/n (Wilson). Pairs of one champion's options share options, so it is a little
    narrower than the truth."""
    if not n:
        return None
    p = k / n
    c = (p + z * z / (2 * n)) / (1 + z * z / n)
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(c - h, 3), round(c + h, 3)]


def grade(ds, pred):
    """Within-champion rank agreement, direction agreement on clear pairs, calibration slope, error in points."""
    by = defaultdict(list)
    for d, p in zip(ds, pred):
        by[(d["champ"], d["kind"])].append((d, p))
    rhos, agree, n_clear = [], 0, 0
    for g in by.values():
        if len(g) >= MIN_PAIRS:
            rhos.append(spearman([p for _, p in g], [d["y"] for d, _ in g]))
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                (di, pi), (dj, pj) = g[i], g[j]
                if abs(di["y"] - dj["y"]) >= 2 * math.hypot(di["se_pts"], dj["se_pts"]) and pi != pj:
                    n_clear += 1
                    agree += (pi > pj) == (di["y"] > dj["y"])
    p = np.array(pred)
    y = np.array([d["y"] for d in ds])
    slope = float(p @ y / (p @ p)) if p @ p > 0 else 0.0
    return {"rank_agreement": round(st.mean(rhos), 3) if rhos else None,
            "clear_pairs": n_clear, "direction_agreement": round(agree / n_clear, 3) if n_clear else None,
            "direction_ci95": wilson(agree, n_clear),
            "calibration_slope": round(slope, 3), "error_points": round(float(np.mean(np.abs(p - y))), 3),
            "error_points_zero": round(float(np.mean(np.abs(y))), 3)}


GW_BOOT = 1000  # champion resamples for the games-worth range
GW_KINDS = ("item", "augment", "core")


def games_worth(ds, pred):
    """How many real games the simulator's held-out call is worth (roadmap M0, Nico 2026-12-11): the number of games
    whose real win-rate lead would tell as much about an option's true lead as the calibrated prediction does.
    With real noise per game c (median se^2 x games: about 2,500 at a 50% win rate), true spread of leads tau^2 (real
    spread minus noise) and rho^2 the share of the true spread the prediction explains (cov(real, pred)^2 / (var(pred)
    tau^2), real noise being independent of the simulator), the prediction rescaled by its slope is worth
    n = c / tau^2 x rho^2 / (1 - rho^2) games. 95% range from resampling champions. ~300 = useful on thin data, ~1,000 =
    trusted (roadmap). Combos (augment pairs) have no held-out rows yet, so they are not graded."""
    def point(dd, pp):
        if len(dd) < 10:
            return None
        y = np.array([d["y"] for d in dd])
        p = np.array(pp, dtype=float)
        se = np.array([d["se_pts"] for d in dd])
        g = np.array([d["games"] for d in dd], dtype=float)
        if np.var(p) <= 0:
            return 0.0, 0.0, 0.0
        c = float(np.median(se ** 2 * g))
        tau2 = max(float(np.var(y) - np.mean(se ** 2)), 1e-9)
        cov = float(np.mean((y - y.mean()) * (p - p.mean())))
        rho2 = min(max(cov, 0.0) ** 2 / (float(np.var(p)) * tau2), 0.999)
        return c / tau2 * rho2 / (1 - rho2), rho2, cov / float(np.var(p))
    rng = np.random.default_rng(11)
    out = {}
    for kind in GW_KINDS + ("all",):
        idx = [i for i, d in enumerate(ds) if kind == "all" or d["kind"] == kind]
        dd, pp = [ds[i] for i in idx], [pred[i] for i in idx]
        pt = point(dd, pp)
        if pt is None:
            continue
        by = defaultdict(list)
        for i, d in enumerate(dd):
            by[d["champ"]].append(i)
        champs = list(by)
        boots = []
        for _ in range(GW_BOOT):
            pick = [i for c in rng.choice(len(champs), len(champs)) for i in by[champs[c]]]
            b = point([dd[i] for i in pick], [pp[i] for i in pick])
            if b is not None:
                boots.append(b[0])
        lo, hi = np.percentile(boots, [2.5, 97.5]) if boots else (None, None)
        out[kind] = {"games": round(pt[0]), "ci95": [round(float(lo)), round(float(hi))] if boots else None,
                     "explained": round(pt[1], 3), "slope": round(pt[2], 3), "pairs": len(dd), "champions": len(champs)}
    return out


def disagreements(ds, pred):
    """Per champion, where the held-out prediction and real win rates disagree on its own options (the owner's
    disagreement list reads this): clear pairs called the wrong way, and the option whose real gap it misses most."""
    by = defaultdict(list)
    for d, p in zip(ds, pred):
        by[d["champ"]].append((d, p))
    out = {}
    for c, g in by.items():
        wrong = clear = 0
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                (di, pi), (dj, pj) = g[i], g[j]
                if di["kind"] == dj["kind"] and abs(di["y"] - dj["y"]) >= 2 * math.hypot(di["se_pts"], dj["se_pts"]) and pi != pj:
                    clear += 1
                    wrong += (pi > pj) != (di["y"] > dj["y"])
        d, p = max(g, key=lambda dp: abs(dp[1] - dp[0]["y"]) / max(dp[0]["se_pts"], 0.1))
        out[c] = {"games": g[0][0]["champ_games"], "role": g[0][0]["role"], "options": len(g), "clear_pairs": clear,
                  "wrong_calls": wrong, "worst": {"kind": d["kind"], "key": d["key"], "real_points": round(d["y"], 2),
                                                   "predicted_points": round(p, 2), "real_se": round(d["se_pts"], 2)}}
    return out


OPTION_MIN_CHAMPS, OPTION_LIST = 4, 40  # the ranked worst-gap list (Nico 2026-12-04: find bugs fastest); the weekly questions read the top 5


def option_misses(ds, pred):
    """The same option missed the same way on many champions (the owner's weekly questions read this, Nico
    2026-12-01): per item or augment, the held-out miss (real minus predicted, win-rate points) averaged over the
    champions that hold it, weighted like the fit (1 / (se^2 + 1)), and how many of them miss the same way. Ranked by
    |miss| x sqrt(champions), so a consistent miss on many champions outranks one champion's noise. A pattern across
    champions points to a general cause (a mechanic the simulator lacks, or who buys it), never a champion rule."""
    by = defaultdict(list)
    for d, p in zip(ds, pred):
        by[(d["kind"], d["key"])].append((d, p))
    rows = []
    for (kind, key), g in by.items():
        if len(g) < OPTION_MIN_CHAMPS:
            continue
        w = [1.0 / (d["se_pts"] ** 2 + 1.0) for d, _ in g]
        miss = sum(wi * (d["y"] - p) for wi, (d, p) in zip(w, g)) / sum(w)
        same = sum(1 for d, p in g if (d["y"] - p) * miss > 0)
        rows.append({"kind": kind, "key": key, "champions": len(g), "same_way": same, "miss_points": round(miss, 2),
                     "real_points": round(st.mean(d["y"] for d, _ in g), 2),
                     "predicted_points": round(st.mean(p for _, p in g), 2),
                     "holder_games": sum(d["games"] for d, _ in g),
                     "score": round(abs(miss) * math.sqrt(len(g)), 2)})
    rows.sort(key=lambda r: (-r["score"], r["key"]))
    return rows[:OPTION_LIST]


BUILD_GAP_LIST = 40  # the weekly simulator-only vs data-only list (Nico 2026-12-10); the weekly questions read the top 5


def build_gaps(ds, pred):
    """Simulator-only build vs data-only build, per champion (Nico 2026-12-10: "compare a simulator-only build to
    data-only ones in background so we can close gaps"). Among the champion's graded options of one kind (items swapped
    into its most-played build; whole 3-item cores its players build), the simulator's pick is the option the held-out
    calibration rates highest and the data's pick the one real win rates rate highest. cost = how many win-rate points
    the simulator's pick gives up by real games (data pick's real gap minus the simulator pick's), clear when over twice
    their combined standard error; sim_margin = how much the simulator prefers its own pick. Champions are ranked by
    cost / se, so a clear miss on a well-played champion comes first. Public AramHex data and simulator output only."""
    by = defaultdict(list)
    for d, p in zip(ds, pred):
        if d["kind"] in ("item", "core"):
            by[(d["champ"], d["kind"])].append((d, p))
    rows, summary = [], {}
    for kind in ("item", "core"):
        n = same = clear = 0
        cost_sum = 0.0
        for (c, k), g in sorted(by.items()):
            if k != kind or len(g) < 3:
                continue
            n += 1
            sd, sp = max(g, key=lambda dp: (dp[1], dp[0]["key"]))
            rd, rp = max(g, key=lambda dp: (dp[0]["y"], dp[0]["key"]))
            if sd is rd:
                same += 1
                continue
            cost, se = rd["y"] - sd["y"], math.hypot(rd["se_pts"], sd["se_pts"])
            cost_sum += cost
            if cost <= 2 * se:
                continue
            clear += 1
            rows.append({"champion": c, "kind": kind, "games": sd["champ_games"], "sim_pick": sd["key"], "data_pick": rd["key"],
                         "cost_points": round(cost, 2), "se": round(se, 2), "sim_margin_points": round(sp - rp, 2),
                         "sim_pick_real": round(sd["y"], 2), "data_pick_real": round(rd["y"], 2)})
        summary[kind] = {"champions": n, "same_pick": same, "clear_misses": clear,
                         "mean_cost_points": round(cost_sum / n, 2) if n else None}
    rows.sort(key=lambda r: (-r["cost_points"] / max(r["se"], 0.1), r["champion"], r["kind"]))
    return {"summary": summary, "rows": rows[:BUILD_GAP_LIST]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=400)
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--seed", type=int, default=7, help="the simulator's seed (default 7)")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--sim", help="simulator to run (default simulator/mayhem_sim), e.g. a wrapper that adds --rules")
    ap.add_argument("--rows", help="cache of the simulator runs: read if it exists, else written (for refitting only)")
    ap.add_argument("--pairs-out", help="also write every held-out pair (champion, option, real and predicted gap, points) here")
    ap.add_argument("--kind-ridge", type=float, default=KIND_RIDGE, help="how firmly items and augments share one beta (-1 = fully)")
    ap.add_argument("--fit-cores", action="store_true", help="fit on the core comparisons too (an experiment; default grade only)")
    a = ap.parse_args()
    fit_kinds = FIT_KINDS + (("core",) if a.fit_cores else ())
    global SIM_BIN, SEED
    SEED = a.seed
    SIM_BIN = os.path.abspath(a.sim) if a.sim else SIM_BIN
    extra = [x for s in a.set for x in ("--set", s)]
    if a.rows and os.path.exists(a.rows):
        patch, rows = json.load(open(a.rows))
    else:
        patch, rows = pairs(a.trials, extra)
        if a.rows:
            json.dump([patch, rows], open(a.rows, "w"))
    kr = None if a.kind_ridge < 0 else a.kind_ridge
    site = {role: r["weights"] for role, r in json.load(open(os.path.join(R, "web", "src", "data", "item-purpose.json")))["roles"].items()}

    def fit_roles(ds):
        """Per role: ridge strength by held-out error over champion folds, then beta on all its pairs. The SHARED
        results' coefficients come first, from all roles together (fitted without the held-out fold's champions)."""
        roles, held_pred, held_site, held_ds = {}, [], [], []
        own = [i for i, m in enumerate(RESULTS) if m not in SHARED]
        sh = [RESULTS.index(m) for m in SHARED]
        fold = {}
        for role in sorted({d["role"] for d in ds}):
            fold.update({c: i % FOLDS for i, c in enumerate(sorted({d["champ"] for d in ds if d["role"] == role}))})
        fitted = [d for d in ds if d["kind"] in fit_kinds]
        shared_f = [fit_shared([d for d in fitted if fold[d["champ"]] != f]) for f in range(FOLDS)]
        shared_all = fit_shared(fitted)

        def shared_part(d, b):
            return float(sum(v * d["x"][i] for v, i in zip(b, sh)))

        def own_beta(b, sign):  # shared part + sign x item deviation
            return b if kr is None else b[:len(own)] + sign * b[len(own):]

        def full(b, sign):
            out = [0.0] * len(RESULTS)
            for v, i in zip(own_beta(b, sign), own):
                out[i] = v
            for v, i in zip(shared_all, sh):
                out[i] = v
            return {m: round(float(v), 4) for m, v in zip(RESULTS, out)}
        for role in sorted({d["role"] for d in ds}):
            rd = [d for d in ds if d["role"] == role]
            champs = sorted({d["champ"] for d in rd})
            best = None
            for alpha in RIDGE:
                pred = [0.0] * len(rd)
                for f in range(FOLDS):
                    train = [d for d in rd if fold[d["champ"]] != f and d["kind"] in fit_kinds]
                    if len(train) < 3 * len(own):
                        continue
                    b = fit(train, alpha, own, [shared_part(d, shared_f[f]) for d in train], kr)
                    for i, d in enumerate(rd):
                        if fold[d["champ"]] == f:
                            pred[i] = float(np.dot(own_beta(b, kind_sign(d)), [d["x"][j] for j in own])) + shared_part(d, shared_f[f])
                err = float(np.mean([abs(p - d["y"]) for p, d in zip(pred, rd) if d["kind"] in FIT_KINDS]))
                if best is None or err < best[0]:
                    best = (err, alpha, pred)
            _, alpha, pred = best
            rf = [d for d in rd if d["kind"] in fit_kinds]
            b = fit(rf, alpha, own, [shared_part(d, shared_all) for d in rf], kr)
            sw = site.get(role) or {}
            site_pred = [sum(sw.get(m, 0.0) * x for m, x in zip(RESULTS, d["x"])) for d in rd]
            gi = [i for i, d in enumerate(rd) if d["kind"] in FIT_KINDS]
            roles[role] = {"beta": full(b, 0.0), **({} if kr is None else {"beta_item": full(b, 1.0), "beta_augment": full(b, -1.0)}), "ridge": alpha,
                           "pairs": len(gi), "champions": len(champs), "held_out": grade([rd[i] for i in gi], [pred[i] for i in gi]),
                           "site_score_held_out": grade([rd[i] for i in gi], [site_pred[i] for i in gi])}
            held_pred += pred
            held_site += site_pred
            held_ds += rd
        return roles, held_pred, held_site, held_ds

    fits = []
    for clip in CLIPS:  # the cap on changes, by held-out error
        scales, ds, role_scales = design(rows, clip, patch)
        roles, held_pred, held_site, held_ds = fit_roles(ds)
        err = float(np.mean([abs(p - d["y"]) for p, d in zip(held_pred, held_ds) if d["kind"] in FIT_KINDS]))
        fits.append((err, CLIPS.index(clip), clip, scales, ds, roles, held_pred, held_site, held_ds, role_scales))
    _, _, clip, scales, ds, roles, held_pred, held_site, held_ds, role_scales = min(fits, key=lambda f: (f[0], f[1]))
    core_i = [i for i, d in enumerate(held_ds) if d["kind"] == "core"]
    core_ds, core_pred, core_site = [held_ds[i] for i in core_i], [held_pred[i] for i in core_i], [held_site[i] for i in core_i]
    keep = [i for i, d in enumerate(held_ds) if d["kind"] in FIT_KINDS]
    held_ds, held_pred, held_site = [held_ds[i] for i in keep], [held_pred[i] for i in keep], [held_site[i] for i in keep]
    ds = [d for d in ds if d["kind"] in FIT_KINDS]
    out = {"version": 2, "patch": patch, "date": datetime.date.today().isoformat(), "trials": a.trials, "set": a.set, "results": RESULTS,
           "clip": clip, "shared": list(SHARED), "shared_ridge": SHARED_RIDGE, "kind_ridge": kr, "pairs": len(ds), "champions": len({d["champ"] for d in ds}), "roles": roles, "held_out": {},
           "champion_multiplier": {}, "scales": {c: {m: round(v, 4) for m, v in s.items()} for c, s in scales.items()},
           "role_scales": {r: {m: round(v, 4) for m, v in s.items()} for r, s in role_scales.items()}, "scale_floor": SCALE_FLOOR,
           "clip_errors": {str(f[2]): round(f[0], 4) for f in fits}}
    out["held_out"] = {"calibration": grade(held_ds, held_pred), "site_score": grade(held_ds, held_site)}
    if core_ds:  # whole-build comparisons: cores of the same champion, held out (fitted on them only with --fit-cores)
        out["held_out"]["core"] = {"calibration": grade(core_ds, core_pred), "site_score": grade(core_ds, core_site),
                                   "pairs": len(core_ds), "fitted_on_cores": bool(a.fit_cores)}
    for kind in ("item", "augment"):
        idx = [i for i, d in enumerate(held_ds) if d["kind"] == kind]
        out["held_out"][kind] = {"calibration": grade([held_ds[i] for i in idx], [held_pred[i] for i in idx]),
                                 "site_score": grade([held_ds[i] for i in idx], [held_site[i] for i in idx])}
    # Per champion: held-out error and the no-model error, summed (tools/gate.py resamples champions for its noise band)
    hb = defaultdict(lambda: [0.0, 0.0, 0])
    for d, p in zip(held_ds, held_pred):
        hb[d["champ"]][0] += abs(p - d["y"])
        hb[d["champ"]][1] += abs(d["y"])
        hb[d["champ"]][2] += 1
    out["held_out_by_champion"] = {c: [round(a, 4), round(b, 4), n] for c, (a, b, n) in sorted(hb.items())}
    out["held_out"]["games_worth"] = games_worth(held_ds + core_ds, held_pred + core_pred)
    out["disagreements"] = disagreements(held_ds, held_pred)
    out["option_misses"] = option_misses(held_ds, held_pred)
    out["build_gaps"] = build_gaps(held_ds + core_ds, held_pred + core_pred)
    if a.pairs_out:  # public AramHex data and simulator output only
        json.dump([{"champ": d["champ"], "role": d["role"], "kind": d["kind"], "key": d["key"], "real": round(d["y"], 3),
                    "pred": round(p, 3), "se": round(d["se_pts"], 3), "games": d["games"], "x": dict(zip(RESULTS, (round(v, 4) for v in d["x"])))}
                   for d, p in zip(held_ds + core_ds, held_pred + core_pred)], open(a.pairs_out, "w"))

    # Per-champion multipliers on the role prediction (in-sample beta: the multiplier corrects a kit, not the fit),
    # shrunk toward 1; checked across kinds (fitted on items, tested on augments, and the other way).
    def mult(dd):
        p = np.array([float(np.dot([beta_of(out["roles"][d["role"]], d["kind"])[m] for m in RESULTS], d["x"])) for d in dd])
        y = np.array([d["y"] for d in dd])
        if p @ p <= 0:
            return 1.0
        lam = float(np.clip(p @ y / (p @ p), -1.0, 3.0))
        return 1.0 + (lam - 1.0) * len(dd) / (len(dd) + SHRINK)
    by = defaultdict(list)
    for d in ds:
        by[d["champ"]].append(d)
    cross_with, cross_without = [], []
    for c, dd in by.items():
        out["champion_multiplier"][c] = round(mult(dd), 3)
        it, au = [d for d in dd if d["kind"] == "item"], [d for d in dd if d["kind"] == "augment"]
        if len(it) >= MIN_PAIRS and len(au) >= MIN_PAIRS:
            for fit_on, test in ((it, au), (au, it)):
                m = mult(fit_on)
                for d in test:
                    base = float(np.dot([beta_of(out["roles"][d["role"]], d["kind"])[k] for k in RESULTS], d["x"]))
                    cross_without.append((d, base))
                    cross_with.append((d, base * m))
    if cross_with:
        out["held_out"]["multiplier_across_kinds"] = {
            "with": grade([d for d, _ in cross_with], [p for _, p in cross_with]),
            "without": grade([d for d, _ in cross_without], [p for _, p in cross_without])}
    # The corrections are used only when they help on the other kind of option; otherwise every champion gets 1
    # (no champion-specific correction without evidence that it carries over).
    mk = out["held_out"].get("multiplier_across_kinds")
    out["champion_multiplier_used"] = bool(mk and mk["with"]["error_points"] < mk["without"]["error_points"])
    if not out["champion_multiplier_used"]:
        out["champion_multiplier_fitted"] = out["champion_multiplier"]
        out["champion_multiplier"] = {}
    out["note"] = ("Real gap in win-rate points of an option over the champion's other options = multiplier x sum(beta x "
                   "change), change = the simulator result's change as a share of the champion's scale for it, capped at "
                   "+-clip (none when clip is null). "
                   "Correlated, not causal. held_out grades the fit on champions it was not fitted on; site_score is the "
                   "current item-purpose weights on the same pairs; multiplier_across_kinds tests the per-champion "
                   "multipliers on the other kind of option, and they are used (champion_multiplier) only when they "
                   "lower its error; otherwise champion_multiplier is empty (1 for everyone) and the fitted ones are kept "
                   "in champion_multiplier_fitted for reference.")
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(out, open(a.out, "w"), indent=1)
    print(json.dumps({"pairs": out["pairs"], "champions": out["champions"], "held_out": out["held_out"],
                      "roles": {r: v["held_out"] for r, v in out["roles"].items()}}, indent=1))


if __name__ == "__main__":
    main()
