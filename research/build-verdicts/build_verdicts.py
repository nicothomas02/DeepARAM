"""Build verdicts: which of a champion's competing builds the simulator says wins, with and without the augments that
can flip it, so a simulator change that quietly flips a conclusion fails a test (Nico 2026-11-30: "turn the math cases
into tests... with all champs (and augments/items if needed)").

For every champion with 2+ builds (its usual archetypes, data/estimates/build_archetypes.json, plus its niche builds,
niche_builds.json), each other build is compared with the best-winning usual one at 6 items (5-enemy fights, level 17),
with no augment and with each flip augment: the niche build's modeled triggers and the converter augments in the
champion's Mayhem pool (ADAPt, escAPADe, Tickle Monster, Purist - Caster, No Mana No Problem, Big Shot, Jeweled
Gauntlet, Ethereal Weapon, Double Tap, Juiced, Gift of the Drowned; AramHex pick counts >= 200).
Score: the role-weighted relative change (web/src/data/item-purpose.json weights; enchanter builds as support, tank as
tank), mean over UT_SEEDS, with its standard error. A verdict is "alt" / "main" when |lead| clears max(1%, 2 SE)
(upgrade_timing.need), else "close". Full simulator summaries are kept for the calibration (simulator/tools/calibration.py).

Writes research/build-verdicts/build_verdicts_full.json (every case, with summaries) and the locked cases to
tests/simulator/build_verdicts.json (the verified-interaction registry's cases_file, source "sim"): every pair's
no-augment verdict that clears the noise, and every augment case whose clear verdict differs from it (a flip).
tests/simulator/test_sim_build_verdicts.py reruns them and fails only when a clear winner flips to the other side.

A build only loses fairly against its strongest version (Nico 2026-11-30, Katarina: AP with Lich Bane and Nashor's
beats on-hit under Back to Basics where a pure-burst AP set did not; Swain: test what the kit really wants). So every
other build also gets a "best" variant: a swap search over the champion's OWN legendaries of that build's damage type
(AramHex 16.23, 300+ games, never another champion's items, respecting the game's own-only-one groups) that keeps the
swap raising the role score over the main build most, until no swap gains a point (upgrade_timing.FLOOR). The search picks on SEARCH_SEEDS
and the verdict is scored on UT_SEEDS, so the pick's luck on its own seeds doesn't carry into the verdict.
Run: python3 research/build-verdicts/build_verdicts.py
"""
import glob, json, os, sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "research", "breakpoints"))
import upgrade_timing as ut  # noqa: E402
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
from common import aramhex_patches  # noqa: E402

FULL = os.path.join(ROOT, "research", "build-verdicts", "build_verdicts_full.json")
OUT = os.path.join(ROOT, "tests", "simulator", "build_verdicts.json")
# the live patch only: an augment a champion lost (Sett's Tickle Monster after 16.22) is no longer its build (Nico 2026-12-05)
PATCHES = aramhex_patches(1)  # the latest AramHex patch (was a hard-coded 16.23; hidden-issue sweep 2026-12-14)
CONVERTERS = [1205, 1206, 3058, 2018, 3059, 3018, 1048, 1029, 2010, 2016, 3063]
STYLE_ROLE = {"enchanter": "support", "tank": "tank"}
FLOOR = 0.10
STATE = ut.STATE[6]
KEEP = ("damage_per_fight", "time_alive", "damage_taken", "damage_mitigated", "healing", "shielding", "heal_shield_out", "cc_seconds")

SEARCH_SEEDS = [101, 102]
OWN_MIN = 300
dd = json.load(open(sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/item.json")))[-1]))["data"]
own_items = json.load(open(os.path.join(ROOT, "data/aramhex/patches", PATCHES[-1], "items.json")))
LIMITS = [{i % 10000 for i in g["items"]} for g in json.load(open(os.path.join(ROOT, "web/src/data/item-limits.json"))) if g.get("max") == 1]
arch = json.load(open(os.path.join(ROOT, "data/estimates/build_archetypes.json")))["champions"]
niche = json.load(open(os.path.join(ROOT, "data/estimates/niche_builds.json")))["champions"]
by_id = {a["id"]: k for k, a in ut.AUGS.items() if isinstance(a, dict) and a.get("id") and (a.get("effects") or a.get("stats"))}
# exact id only: t +- 1000 is another augment (Sonic Boom 1076 is not Stay Resolute 2076; Nico 2026-12-05: simulator
# builds keep to the champion's pool)
key_of = lambda t: by_id.get(t)


def pools():
    out = {}
    for p in PATCHES:
        f = os.path.join(ROOT, "data", "aramhex", "patches", p, "augments.json")
        if os.path.exists(f):
            for ch, a in json.load(open(f)).items():
                out.setdefault(ch, set()).update(int(x) for x, (g, _) in a.items() if g >= 200)
    return out


# The live Mayhem pool (simulator/data/augment_pools.json, what tests/simulator/test_sim_outputs_in_pool.py checks):
# a case's augment must be one the champion is still offered. AramHex's per-patch picks above lag a patch behind
# (16.24 took Purist - Caster from Olaf while the 16.23 picks still had it).
LIVE = {cid: set(v) for cid, v in json.load(open(os.path.join(ROOT, "simulator", "data", "augment_pools.json")))["pools"].items()}


def in_live_pool(cid, aug):
    return aug is None or aug in LIVE.get(str(cid), set())


def items6(b):
    out = []
    for i in (b.get("boots") or [])[:1] + (b.get("core") or []) + (b.get("later") or []):
        # an item the game won't let you hold beside one already in the build (its own-only-one groups, e.g. Lord
        # Dominik's after Serylda's, or Whispering Circlet beside its own Diadem of Songs) is skipped
        if ut.KEY.get(i) and i not in out and not clash(out + [i], i): out.append(i)
    return out[:6]


def kind(i):
    """'ap' / 'ad' for a finished non-boot legendary of one damage type (client tags), else None."""
    d = dd.get(str(i))
    if not d or d.get("gold", {}).get("total", 0) < 2000 or d.get("into") or "Boots" in d.get("tags", []): return None
    t = set(d.get("tags", []))
    ap, ad = "SpellDamage" in t, bool(t & {"Damage", "CriticalStrike", "ArmorPenetration"})
    return "ap" if ap and not ad else "ad" if ad and not ap else None


def clash(items, i):
    return any(i in g and any(x in g for x in items if x != i) for g in LIMITS)


def own_pool(cid, k, n=12):
    """The champion's own most-bought legendaries of damage type k (OWN_MIN+ games), most bought first."""
    v = (own_items.get(str(cid)) or {}).get("items") or {}
    rank = sorted(((g, int(i) % 10000) for i, (g, _) in v.items() if g >= OWN_MIN), reverse=True)
    out = []
    for _, i in rank:
        if kind(i) == k and ut.KEY.get(i) and i not in out: out.append(i)
    return out[:n]


def best_variant(champ, cid, main6, alt6, role):
    """Strongest version of alt6 from the champion's own items of its damage type (see module note); None if the build
    has no single damage type or no swap gains upgrade_timing.FLOOR."""
    ks = [kind(i) for i in alt6 if kind(i)]
    k = max(set(ks), key=ks.count) if ks else None
    if not k or ks.count(k) * 2 <= len(ks): return None
    pool = own_pool(cid, k)
    base = [summ(champ, main6, None, s) for s in SEARCH_SEEDS]
    if not all(base): return None
    memo = {}

    def val(b):
        t = tuple(b)
        if t not in memo:
            r = [summ(champ, b, None, s) for s in SEARCH_SEEDS]
            memo[t] = sum(score(a, p, role) for a, p in zip(base, r)) / len(r) if all(r) else -1e9
        return memo[t]

    cur, best = list(alt6), val(alt6)
    for _ in range(4):
        top = (best, None)
        for j, x in enumerate(cur):
            if kind(x) is None and x not in pool: continue  # boots and the build's non-damage pieces stay
            for c in pool:
                if c in cur: continue
                b = cur[:j] + [c] + cur[j + 1:]
                if clash(b, c): continue
                v = val(b)
                if v > top[0]: top = (v, b)
        if top[1] is None or top[0] - best < ut.FLOOR: break
        best, cur = top
    return cur if cur != list(alt6) else None


def summ(champ, items, aug, seed):
    ut.SEED = seed
    s = ut.summary(champ, items, STATE, aug)
    return {k: s[k] for k in KEEP} if s else None


def score(a, p, role):
    w = ut.WEIGHTS.get(role, {"damage": 1.0})
    # a health-unit result counts only where it is at least FLOOR of the main build's damage: a near-zero base turns a
    # tiny gap into a huge % (Swain with Back to Basics healed 130 vs 210, "+61% healing", and flipped AP to AD)
    hp_units = {"taken", "mitigated", "healing", "shielding", "heal_shield_out"}
    big = lambda m: m not in hp_units or max(a[ut.METRIC[m]], p[ut.METRIC[m]]) >= FLOOR * a["damage_per_fight"]
    use = [(m, wt) for m, wt in w.items() if wt and a.get(ut.METRIC[m], 0) > 0 and big(m)]
    return 100 * sum(wt * (p[ut.METRIC[m]] / a[ut.METRIC[m]] - 1) for m, wt in use) / max(sum(abs(wt) for _, wt in use), 1e-9)


def pairs():
    pool = pools()
    for cid, rows in sorted(arch.items(), key=lambda x: int(x[0])):
        champ = ut.names.get(int(cid))
        if not champ or champ.lower() not in ut.CROLE: continue
        builds = list(rows) + [n for n in niche.get(cid, []) if n["style"] not in {r["style"] for r in rows}]
        if len(builds) < 2: continue
        main = max(rows, key=lambda b: b.get("win_rate") or 0)
        m6 = items6(main)
        for b in builds:
            if b is main or len(m6) < 5: continue
            b6 = items6(b)
            if len(b6) < 5: continue
            role = STYLE_ROLE.get(b["style"]) or STYLE_ROLE.get(main["style"]) or ut.CROLE.get(champ.lower()) or ""
            augs = [None] + sorted({key_of(t) for t in (b.get("triggers") or []) + [c for c in CONVERTERS if c in pool.get(cid, set())]} - {None})
            augs = [x for x in augs if in_live_pool(cid, x)]
            yield {"champion": champ, "id": int(cid), "main": main["style"], "alt": b["style"], "niche": bool(b.get("niche")),
                   "role": role, "augs": augs, "main_items": m6, "alt_items": b6}


def with_best(ps, workers=4):
    """Each pair plus its alt's "<style> best" variant (best_variant) where one exists."""
    with ThreadPoolExecutor(workers) as ex:
        vs = list(ex.map(lambda p: best_variant(p["champion"], p["id"], p["main_items"], p["alt_items"], p["role"]), ps))
    out = []
    for p, v in zip(ps, vs):
        out.append(p)
        if v: out.append({**p, "alt": p["alt"] + " best", "alt_items": v})
    return out


def cases(ps):
    for p in ps:
        for aug in p["augs"]:
            yield {k: v for k, v in p.items() if k != "augs"} | {"augment": aug}


def run(c):
    runs = []
    for s in ut.SEEDS:
        a, p = summ(c["champion"], c["main_items"], c["augment"], s), summ(c["champion"], c["alt_items"], c["augment"], s)
        if not a or not p: return None
        runs.append((a, p))
    v = [score(a, p, c["role"]) for a, p in runs]
    mean = sum(v) / len(v)
    se = (sum((x - mean) ** 2 for x in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else 0.0
    bar = ut.need(se)
    verdict = "alt" if mean > bar else "main" if mean < -bar else "close"
    return {**c, "lead": round(mean, 1), "se": round(se, 2), "bar": round(bar, 2), "verdict": verdict,
            "main_summary": {k: round(sum(r[0][k] for r in runs) / len(runs), 1) for k in KEEP},
            "alt_summary": {k: round(sum(r[1][k] for r in runs) / len(runs), 1) for k in KEEP}}


def lock(res):
    base = {(r["champion"], r["alt"]): r for r in res if r["augment"] is None}
    out = []
    for r in res:
        b = base.get((r["champion"], r["alt"]))
        if r["verdict"] == "close" or not b or (r["augment"] and r["verdict"] == b["verdict"]): continue
        cid = f'{r["champion"]}:{r["main"]}-vs-{r["alt"]}:{r["augment"] or "none"}'
        out.append({"id": cid, "objects": {"champions": [r["champion"]], "items": sorted({ut.KEY[i] for i in r["main_items"] + r["alt_items"]}),
                                           "augments": [r["augment"]] if r["augment"] else []},
                    "builds": {"main": [r["main"], r["main_items"]], "alt": [r["alt"], r["alt_items"]]}, "role": r["role"],
                    "augment": r["augment"], "winner": r["verdict"], "margin": r["lead"], "se": r["se"], "seeds": ut.SEEDS})
    return out


if __name__ == "__main__":
    if sys.argv[1:] == ["--prune"]:
        # After a patch takes an augment out of a champion's pool: drop the locked cases that use it, without
        # re-simulating (a full run re-pins every verdict, which needs Nico's OK).
        cid = {v: k for k, v in ut.names.items()}
        locked = json.load(open(OUT))
        keep = [c for c in locked if in_live_pool(cid.get(c["objects"]["champions"][0]), c["augment"])]
        json.dump(keep, open(OUT, "w"), indent=1)
        print(len(locked) - len(keep), "locked cases dropped (augment out of the live pool):",
              [c["id"] for c in locked if c not in keep])
        sys.exit(0)
    todo = list(cases(with_best(list(pairs()))))
    with ThreadPoolExecutor(4) as ex:
        res = [r for r in ex.map(run, todo) if r]
    json.dump({"note": __doc__.strip().split("\n\n")[0], "seeds": ut.SEEDS, "trials": ut.TRIALS, "level": STATE[0], "cases": res},
              open(FULL, "w"), indent=1)
    locked = lock(res)
    json.dump(locked, open(OUT, "w"), indent=1)
    from collections import Counter
    print(len(res), "cases,", len({r["champion"] for r in res}), "champions;", Counter(r["verdict"] for r in res), ";", len(locked), "locked")
