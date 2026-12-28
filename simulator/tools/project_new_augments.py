#!/usr/bin/env python3
"""Projected leads for augments with no real games yet (patch day; Nico 2026-11-30 LOW SAMPLES rule: fill thin data
with simulator projections, labeled Projected).

On a new patch AramHex has no games with its new augments, so the site's augment lists give them a Projected DeepScore
(web/src/lib/card-score.ts projectedLead). This writes that projection's simulator source,
data/estimates/augment_projected.json:

    {"about": ..., "patch": ..., "augments": {"<augment id>": "<name>"},
     "champions": {"<champion id>": {"<augment id>": lead}}}

lead: the augment's expected win rate minus the champion's augment average, as a fraction (0.012 = 1.2 points).

Which augments: every augment the simulator models (simulator/data/augments.json with stats or effects, so King Me
and other random or gold augments are left out) that AramHex's latest patch has neither games nor info for
(data/aramhex/patches/<latest>/augments.json and augment_info.json, as data/aramhex/merge.py's carry-over reads them).

How, per champion (the shared calibration, tools/calibration.py, so a projection is in real win-rate points):
  - its real build (tools/real_builds.py: most played items and its 3 most picked augments) with and without the new
    augment, simulated, turned into points by calibration.predict;
  - the same for its own most picked modeled augments with real games (300+, up to 10, as the calibration's pairs);
  - lead = the real games-weighted mean lift of those augments + (the new augment's prediction - their mean
    prediction): the simulator places the new augment among the champion's own augments, real games set the level.
    Clipped to the range of those augments' real lifts (a projection never says a new augment beats the champion's
    best real augment or loses to its worst by more than real games ever showed).
Champions with fewer than 3 such augments get no projection (the site falls back to its grade prior).

    python3 simulator/tools/project_new_augments.py [--trials 400] [--workers 4] [--out data/estimates/augment_projected.json]

Patch day: run after the simulator's game data moves to the new patch (.github/workflows/simulator-patch.yml) and
whenever AramHex still lacks a modeled augment. Writes only aggregates (public AramHex data and simulator output).
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
R = os.path.dirname(SIM)
sys.path.insert(0, HERE)

from calibration import MIN_GAMES, PER_CHAMP, PRIOR, predict, sim  # noqa: E402
from real_builds import load, real_build  # noqa: E402

DEFAULT_OUT = os.path.join(R, "data", "estimates", "augment_projected.json")
MIN_OWN = 3  # the champion's own modeled augments with real games needed to place a new one


def seen_augments(patch):
    """Augment ids AramHex has games or info for on its latest patch (the one the site's augment lists carry; an
    augment back from an earlier patch, such as Surge Field reworked for 16.24, counts as new)."""
    d = os.path.join(R, "data", "aramhex", "patches", patch)
    seen = {int(a) for a in json.load(open(os.path.join(d, "augment_info.json")))}
    for table in json.load(open(os.path.join(d, "augments.json"))).values():
        seen |= {int(a) for a in (table or {})}
    return seen


def new_augments(augments, seen):
    return {k: a for k, a in augments.items() if (a.get("stats") or a.get("effects")) and a["id"] not in seen}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--trials", type=int, default=400)
    ap.add_argument("--workers", type=int, default=os.cpu_count())
    ap.add_argument("--out", default=DEFAULT_OUT)
    a = ap.parse_args()

    by_id, aug_by_id = load()
    augments = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    patch = json.load(open(os.path.join(R, "data", "aramhex", "patches", "index.json")))["latest"]
    real_items = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "items.json")))
    real_augs = json.load(open(os.path.join(R, "data", "aramhex", "patches", patch, "augments.json")))
    sim_patch = open(os.path.join(SIM, "data", "data_patch.txt")).read().strip()
    cal = json.load(open(os.path.join(SIM, "analysis", "calibration.json")))

    new = new_augments(augments, seen_augments(patch))
    print(f"new modeled augments with no real games: {', '.join(sorted(a['name'] for a in new.values())) or 'none'}")
    out = {"champions": {}}
    if new:
        jobs = []  # (champion, augments to sim)
        for c in champs:
            rb, ri = real_build(c, by_id, aug_by_id), real_items.get(str(c["champion_id"]))
            if not rb or not ri or not c.get("role") or c["role"] not in cal["roles"]:
                continue
            base, augs = rb
            wr = ri["all"][1] / ri["all"][0]
            own = []
            for xid, (g, w) in (real_augs.get(str(c["champion_id"])) or {}).items():
                k = aug_by_id.get(int(xid))
                if g >= MIN_GAMES and k in augments and (augments[k].get("stats") or augments[k].get("effects")):
                    p = w / g
                    own.append((g, k, (p - wr) * g / (g + PRIOR) * 100))
            own = sorted(own, reverse=True)[:PER_CHAMP]
            if len(own) >= MIN_OWN:
                jobs.append((c, base, augs, own))

        def run(job):
            c, base, augs, own = job

            def gap(k):
                rest = [x for x in augs if x != k][:3]
                without, with_ = sim(c["id"], base, rest, a.trials, []), sim(c["id"], base, rest + [k], a.trials, [])
                return None if not without or not with_ else predict(c["id"], c["role"], with_, without, cal, kind="augment")
            mine = [(g, lift, gap(k)) for g, k, lift in own]
            mine = [m for m in mine if m[2] is not None]
            if len(mine) < MIN_OWN:
                return c, {}
            weight = sum(g for g, _, _ in mine)
            real_mean = sum(g * lift for g, lift, _ in mine) / weight
            pred_mean = sum(g * p for g, _, p in mine) / weight
            lo, hi = min(lift for _, lift, _ in mine), max(lift for _, lift, _ in mine)
            leads = {}
            for k, aug in new.items():
                p = gap(k)
                if p is not None:
                    leads[str(aug["id"])] = round(min(hi, max(lo, real_mean + p - pred_mean)) / 100, 4)
            return c, leads

        with ThreadPoolExecutor(a.workers) as ex:
            for c, leads in ex.map(run, jobs):
                if leads:
                    out["champions"][str(c["champion_id"])] = leads
        for k, aug in sorted(new.items()):
            vals = sorted(v[str(aug["id"])] for v in out["champions"].values() if str(aug["id"]) in v)
            if vals:
                print(f"{aug['name']}: {len(vals)} champions, lead median {100 * vals[len(vals) // 2]:+.2f} pts, "
                      f"range {100 * vals[0]:+.2f} to {100 * vals[-1]:+.2f}")
    doc = {"about": "Projected leads for augments with no real games yet: win rate minus the champion's augment average "
                    "(fraction), from the simulator placed among the champion's own augments by the shared calibration "
                    "(simulator/tools/project_new_augments.py). Labeled Projected wherever shown.",
           "patch": sim_patch, "real_patch": patch,
           "augments": {str(aug["id"]): aug["name"] for aug in new.values()},
           "champions": dict(sorted(out["champions"].items(), key=lambda kv: int(kv[0])))}
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
        f.write("\n")
    print(f"wrote {os.path.relpath(a.out)}: {len(doc['champions'])} champions")


if __name__ == "__main__":
    main()
