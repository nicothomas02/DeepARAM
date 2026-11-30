"""Simulator check for augment-switched niche builds (Nico 2026-11-30).

A niche build (data/estimates/niche_builds.json) with trigger augments replaces the champion's main build once you take
one of them. Nico's rule: keep that lean-in unless it is clearly worse, at most 2 win-rate points below the main
build, and the simulator must not project a loss over 15%. This script projects each one: the niche build's first six
items against the main build's (data/estimates/build_archetypes.json, the best-winning usual style: the one the card
defaults to, not the most played; AP Ashe is 92% of her games at 42%), both at five completed
items' state, with the niche's strongest trigger augment (highest trigger z) when the simulator models it, scored by
the champion role's fitted weights (UT_SCORE=role, as upgrade_timing.rel1). Output: data/estimates/niche_sim.json,
{champion id: {style: {sim: % change of the niche vs the main build, aug: simulator augment key or null, by: {trigger
augment id: the same % with that augment alone (null: not modeled), "0": with no augment}}}}.
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
sys.path.insert(0, os.path.join(ROOT, "research/breakpoints"))
os.environ.setdefault("UT_SCORE", "role")
import upgrade_timing as ut  # noqa: E402

niche = json.load(open(os.path.join(ROOT, "data/estimates/niche_builds.json")))["champions"]
arch = json.load(open(os.path.join(ROOT, "data/estimates/build_archetypes.json")))["champions"]
champs = json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))["champions"]
name_of = {str(c.get("key") or c.get("num") or ""): c["id"] for c in champs}
by_id = {}
for k, a in ut.AUGS.items():
    if isinstance(a, dict) and a.get("id") and (a.get("effects") or a.get("stats")): by_id[a["id"]] = k


def items6(b):
    out = []
    for i in (b.get("boots") or [])[:1] + (b.get("core") or []) + (b.get("later") or []):
        if ut.KEY.get(i) and i not in out: out.append(i)
    return out[:6]


def score(champ, base, alt, aug, role=None):
    st = ut.STATE.get(5) or ut.STATE[min(ut.STATE, key=lambda x: abs(x - 5))]
    a, p = ut.summary(champ, base, st, aug), ut.summary(champ, alt, st, aug)
    if not a or not p: return None
    w = ut.WEIGHTS.get(role or ut.CROLE.get(champ.lower()) or "", {"damage": 1.0})
    use = [(m, wt) for m, wt in w.items() if wt and a.get(ut.METRIC[m], 0) > 0]
    return round(100 * sum(wt * (p[ut.METRIC[m]] / a[ut.METRIC[m]] - 1) for m, wt in use) / max(sum(abs(wt) for _, wt in use), 1e-9), 1)


STYLE_ROLE = {"enchanter": "support", "tank": "tank"}
main_style = {}
jobs = []
per = []
for cid, rows in niche.items():
    champ = ut.names.get(int(cid))
    # the build you would otherwise play: the champion's best-winning usual build (the card defaults by DeepScore)
    main = max(arch.get(cid) or [None], key=lambda b: b["win_rate"] if b else 0)
    if not champ or not main: continue
    for r in rows:
        if not r.get("triggers") or r["style"] == main["style"]: continue
        tz = r.get("trigger_z") or {}
        aug = None
        for t in sorted(r["triggers"], key=lambda t: -tz.get(str(t), 0)):
            aug = by_id.get(t) or by_id.get(t - 1000) or by_id.get(t + 1000)
            if aug: break
        a6, n6 = items6(main), items6(r)
        main_style[(cid, r["style"])] = main["style"]
        if len(a6) >= 5 and len(n6) >= 5:
            jobs.append((cid, champ, r["style"], a6, n6, aug))
            # per trigger (augmentShiftsBuild): the gap with each modeled trigger vs with none
            for t in r["triggers"]:
                k = by_id.get(t) or by_id.get(t - 1000) or by_id.get(t + 1000)
                per.append((cid, champ, r["style"], a6, n6, k, t))
            per.append((cid, champ, r["style"], a6, n6, None, 0))


def run(j):
    cid, champ, style, a6, n6, aug = j
    # an enchanter or tank build is scored as that role (support / tank weights), else a mage's damage weights would
    # mark every enchanter build a loss (Orianna and Lux with Stay Resolute)
    role = STYLE_ROLE.get(style) or STYLE_ROLE.get(main_style[(cid, style)])
    return cid, style, {"sim": score(champ, a6, n6, aug, role), "aug": aug, "role": role}


def run_per(j):
    cid, champ, style, a6, n6, k, t = j
    if t and not k: return cid, style, t, None
    role = STYLE_ROLE.get(style) or STYLE_ROLE.get(main_style[(cid, style)])
    return cid, style, t, score(champ, a6, n6, k, role)


out = {}
with ThreadPoolExecutor(int(os.environ.get("JOBS", "4"))) as ex:
    for cid, style, v in ex.map(run, jobs):
        if v["sim"] is not None: out.setdefault(cid, {})[style] = v
with ThreadPoolExecutor(int(os.environ.get("JOBS", "4"))) as ex:
    for cid, style, t, v in ex.map(run_per, per):
        if cid in out and style in out[cid]: out[cid][style].setdefault("by", {})[str(t)] = v
json.dump({"method": __doc__.strip().split("\n\n")[1].replace("\n", " "), "champions": out}, open(os.path.join(ROOT, "data/estimates/niche_sim.json"), "w"), indent=1)
print(len(jobs), "jobs,", sum(len(v) for v in out.values()), "scored")
