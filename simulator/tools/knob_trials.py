#!/usr/bin/env python3
"""Knob trials: the simulator learning from real games without anyone running it (Nico 2026-12-11: "see if we can
automate simulator learning").

Every week the Simulator accuracy workflow refits the shared calibration (simulator/tools/calibration.py). This tool
adds the other half of learning: trying candidate simulator settings (simulator/analysis/knob-candidates.json, e.g. a
poke phase between fights, fights against three enemies) against the same held-out grade, on two seeds, and keeping a
record of every result (simulator/analysis/knob-trials.json). A candidate that beats the current settings beyond noise
on both seeds is written up as a proposal; the workflow opens it as a draft pull request that changes the default.
Merging stays with people (engine queue + Nico): nothing here changes a default on its own, and a better simulator
grade never overrides clear real data (Nico 2026-12-11).

The test is paired by champion: the same held-out pairs graded with and without the setting, champions resampled
(bootstrap) for the 95% interval. "improves": direction agreement up with its interval above 0 and error not worse,
or error down with its interval below 0 and direction not worse. "worse": the reverse. Otherwise "noise".

    python3 simulator/tools/knob_trials.py compare BASE_PAIRS CAND_PAIRS            # one seed, prints JSON
    python3 simulator/tools/knob_trials.py record --candidate NAME --seeds 7,19 \\
        --base base-7.json,base-19.json --cand cand-7.json,cand-19.json [--proposal proposal.md]

The pairs files are calibration.py --pairs-out output (public AramHex data and simulator output only).
"""
import argparse
import datetime
import json
import math
import os
import random
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
CANDIDATES = os.path.join(SIM, "analysis", "knob-candidates.json")
TRIALS = os.path.join(SIM, "analysis", "knob-trials.json")
RULES = os.path.join(SIM, "data", "mayhem_rules.json")
KINDS = ("item", "augment")  # what the headline grade counts (cores are graded apart)
BOOT = 2000


def per_champion(rows):
    """champion -> [agree, clear, abs error sum, pairs] on the graded kinds, as calibration.py grade() counts them."""
    by = defaultdict(list)
    for r in rows:
        if r["kind"] in KINDS:
            by[(r["champ"], r["kind"])].append(r)
    out = defaultdict(lambda: [0, 0, 0.0, 0])
    for (champ, _), g in by.items():
        acc = out[champ]
        for r in g:
            acc[2] += abs(r["pred"] - r["real"])
            acc[3] += 1
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                a, b = g[i], g[j]
                if abs(a["real"] - b["real"]) >= 2 * math.hypot(a["se"], b["se"]) and a["pred"] != b["pred"]:
                    acc[1] += 1
                    acc[0] += (a["pred"] > b["pred"]) == (a["real"] > b["real"])
    return out


def totals(pc, champs):
    agree = sum(pc[c][0] for c in champs)
    clear = sum(pc[c][1] for c in champs)
    err = sum(pc[c][2] for c in champs)
    n = sum(pc[c][3] for c in champs)
    return (agree / clear if clear else 0.0), (err / n if n else 0.0)


def games_worth(rows):
    """Real games one held-out call is worth, all kinds together (the same formula as calibration.py games_worth,
    point estimate only, without numpy so the record job needs no install)."""
    rows = [r for r in rows if r.get("se") is not None and r.get("games")]
    if len(rows) < 10:
        return None
    y = [r["real"] for r in rows]
    p = [r["pred"] for r in rows]
    n = len(rows)
    my, mp = sum(y) / n, sum(p) / n
    vp = sum((v - mp) ** 2 for v in p) / n
    if vp <= 0:
        return 0
    c = sorted(r["se"] ** 2 * r["games"] for r in rows)
    c = (c[(n - 1) // 2] + c[n // 2]) / 2
    tau2 = max(sum((v - my) ** 2 for v in y) / n - sum(r["se"] ** 2 for r in rows) / n, 1e-9)
    cov = sum((a - my) * (b - mp) for a, b in zip(y, p)) / n
    rho2 = min(max(cov, 0.0) ** 2 / (vp * tau2), 0.999)
    return round(c / tau2 * rho2 / (1 - rho2))


def compare(base_rows, cand_rows, boot=BOOT, seed=1):
    """Paired held-out comparison: direction agreement (points of %) and error (points of win rate)."""
    b, c = per_champion(base_rows), per_champion(cand_rows)
    champs = sorted(set(b) & set(c))
    if len(champs) < len(b) / 2:
        # The candidate's calibration run produced no usable pairs (e.g. a setting the simulator rejects): not a result.
        return {"champions": len(champs), "verdict": "failed"}
    if sorted((r["champ"], r["kind"], r["key"], r["pred"]) for r in base_rows) == \
            sorted((r["champ"], r["kind"], r["key"], r["pred"]) for r in cand_rows):
        # Identical predictions: the setting does nothing in the calibration fight (e.g. needs more than one enemy).
        return {"champions": len(champs), "verdict": "no effect"}
    d0, e0 = totals(b, champs)
    d1, e1 = totals(c, champs)
    rng = random.Random(seed)
    dd, de = [], []
    for _ in range(boot):
        s = [rng.choice(champs) for _ in champs]
        bd, be = totals(b, s)
        cd, ce = totals(c, s)
        dd.append(100 * (cd - bd))
        de.append(ce - be)
    dd.sort()
    de.sort()
    lo, hi = int(0.025 * boot), int(0.975 * boot) - 1
    res = {"champions": len(champs),
           "direction": {"base": round(100 * d0, 2), "cand": round(100 * d1, 2), "diff": round(100 * (d1 - d0), 2),
                         "ci95": [round(dd[lo], 2), round(dd[hi], 2)]},
           "error": {"base": round(e0, 4), "cand": round(e1, 4), "diff": round(e1 - e0, 4),
                     "ci95": [round(de[lo], 4), round(de[hi], 4)]},
           # reported, not part of the verdict (roadmap M0)
           "games_worth": {"base": games_worth(base_rows), "cand": games_worth(cand_rows)}}
    res["verdict"] = verdict(res)
    return res


def verdict(r):
    d, e = r["direction"], r["error"]
    if (d["ci95"][0] > 0 and e["diff"] <= 0) or (e["ci95"][1] < 0 and d["diff"] >= 0):
        return "improves"
    if (d["ci95"][1] < 0 and e["diff"] >= 0) or (e["ci95"][0] > 0 and d["diff"] <= 0):
        return "worse"
    return "noise"


def load_json(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def proposal(cand, seeds, results, commit):
    """Markdown body for the draft pull request that would make this candidate the default."""
    lines = [f"Knob trial: **{cand['id']}** beat the current simulator settings on the held-out check on every seed.",
             "", f"Settings: `{' '.join(cand['set'])}`. Why it was tried: {cand.get('why', '')}", "",
             "| Seed | Direction (base → with) | 95% interval | Error (base → with) | 95% interval | Games worth (base → with) |",
             "|---|---|---|---|---|---|"]
    for s, r in zip(seeds, results):
        d, e, w = r["direction"], r["error"], r.get("games_worth") or {}
        lines.append(f"| {s} | {d['base']}% → {d['cand']}% | {d['ci95'][0]:+.2f}..{d['ci95'][1]:+.2f} | "
                     f"{e['base']} → {e['cand']} | {e['ci95'][0]:+.4f}..{e['ci95'][1]:+.4f} | "
                     f"{w.get('base', '–')} → {w.get('cand', '–')} |")
    lines += ["", f"Tested on {commit}. This changes a simulator default, so it goes through the engine merge queue,",
              "and its snapshot re-pins need Nico's own OK. Real data stays primary: the simulator only fills where",
              "real data is thin (Nico 2026-12-11)."]
    return "\n".join(lines)


def apply_default(cand):
    """Write the candidate's settings into simulator/data/mayhem_rules.json (its model or scenario section), editing
    only those lines so the file keeps its hand layout."""
    import re
    rules = load_json(RULES, None)
    lines = open(RULES).read().split("\n")
    for kv in cand["set"]:
        k, v = kv.split("=", 1)
        section = cand.get("section", {}).get(k) or ("scenario" if k in rules["scenario"] else "model")
        start = lines.index(f' "{section}": {{')
        end = next(n for n in range(start + 1, len(lines)) if lines[n].startswith(" }"))
        pat = re.compile(rf'^  "{re.escape(k)}": [^,{{\[]+(,?)$')
        hit = next((n for n in range(start + 1, end) if pat.match(lines[n])), None)
        if hit is not None:
            lines[hit] = pat.sub(lambda m: f'  "{k}": {v}{m.group(1)}', lines[hit])
        else:
            lines.insert(start + 1, f'  "{k}": {v},')
    open(RULES, "w").write("\n".join(lines))
    json.loads(open(RULES).read())  # still valid


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("compare")
    c.add_argument("base")
    c.add_argument("cand")
    r = sub.add_parser("record")
    r.add_argument("--candidate", required=True, help="the candidate's id")
    r.add_argument("--seeds", required=True)
    r.add_argument("--base", required=True)
    r.add_argument("--cand", required=True)
    r.add_argument("--commit", default=os.environ.get("GITHUB_SHA", "")[:9])
    r.add_argument("--proposal", help="write the pull request body here when the candidate improves on every seed")
    r.add_argument("--apply", action="store_true", help="with an improvement, also write it into mayhem_rules.json")
    sub.add_parser("matrix", help="print the run ids as a JSON list for the workflow matrix (base first)")
    g = sub.add_parser("args", help="print a run id's calibration.py --set arguments")
    g.add_argument("id")
    y = sub.add_parser("apply", help="write a candidate's settings into mayhem_rules.json")
    y.add_argument("id")
    a = ap.parse_args()

    live = [x for x in load_json(CANDIDATES, {"candidates": []})["candidates"] if not x.get("retired")]
    if a.cmd == "matrix":
        print(json.dumps(["base"] + [x["id"] for x in live]))
        return
    if a.cmd == "args":
        sets = [] if a.id == "base" else next(x["set"] for x in live if x["id"] == a.id)
        print(" ".join(f"--set {kv}" for kv in sets))
        return
    if a.cmd == "compare":
        print(json.dumps(compare(load_json(a.base, []), load_json(a.cand, [])), indent=1))
        return

    if a.cmd == "apply":
        apply_default(next(x for x in live if x["id"] == a.id))
        return
    cands = {x["id"]: x for x in live}
    cand = cands[a.candidate]
    seeds = [int(s) for s in a.seeds.split(",")]
    results = [compare(load_json(b, []), load_json(x, [])) for b, x in zip(a.base.split(","), a.cand.split(","))]
    verdicts = [x["verdict"] for x in results]
    overall = verdicts[0] if len(set(verdicts)) == 1 else "mixed"
    log = load_json(TRIALS, {"note": "Weekly knob trials (simulator/tools/knob_trials.py): candidate settings graded "
                                     "against the current ones on the held-out calibration check, paired by champion.",
                              "trials": []})
    log["trials"].append({"date": datetime.date.today().isoformat(), "commit": a.commit, "candidate": cand["id"],
                          "set": cand["set"], "seeds": seeds, "verdict": overall,
                          "results": [{"seed": s, **x} for s, x in zip(seeds, results)]})
    log["trials"] = log["trials"][-200:]
    with open(TRIALS, "w") as f:
        json.dump(log, f, indent=1)
        f.write("\n")
    print(json.dumps({"candidate": cand["id"], "verdict": overall, "verdicts": verdicts}))
    if overall == "improves":
        if a.proposal:
            with open(a.proposal, "w") as f:
                f.write(proposal(cand, seeds, results, a.commit) + "\n")
        if a.apply:
            apply_default(cand)


if __name__ == "__main__":
    sys.exit(main())
