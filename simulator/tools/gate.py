#!/usr/bin/env python3
"""One accuracy number for the simulator, and the gate every simulator change passes (Nico 2026-12-04, "Do 1-5":
item 5, one accuracy number on every change; 12-04 "make sure simulator is also matching up with past games").

The number is the average of up to four skills, each 1 - (the simulator's error / a no-model error), x100:
  share      archive: each player's share of their team's damage to champions (no model: everyone 20%);
  champion   archive: each champion's average share over its players, champions with 12+ players (no model: 20%);
  type       archive: each player's physical / magic / true split (no model: every player the archive's average split);
  calibration  held-out error of the shared calibration (tools/calibration.py) on champions it was not fitted on, in
             win-rate points (no model: predict no gap);
  stats      only with --readings: share of in-game stat readings (Live Client Data, tools/stat_check.py) the
             simulator's stat sheet matches within tolerance.
Equal weights: each check counts the same (a choice, not fitted; the per-check numbers are printed beside it).

The gate compares a candidate with a base on the same games and pairs. Noise band: 95% interval of the difference,
from resampling (paired) the archive's games, the calibration's champions and the stat readings, 1,000 times. The
simulator itself is deterministic here (fixed seed), so the band is "would this hold on other games".
Practical floor (2026-12-06): a change counts as better or worse only when its whole interval is more than FLOOR (0.01
point, the precision printed) from 0. Measured: with only the simulator's seeds shifted, the same simulator moves
share by about 1.4, champion 1.5, type 0.16 and the number 0.9 point, so a paired change under 0.01 is far below
anything another seed set could confirm. --seed-shift N reruns both sides on other seeds (still paired) to check a
verdict; values fitted on the gate's own seeds should be re-checked there, since seed 0 scores about 1 point above
the shifted sets.
  IMPROVES  the number's interval is above 0 and no check is worse beyond noise;
  HOLDS     neither better nor worse beyond noise (ship rule: holds or improves);
  FAILS     the number or any one check is worse beyond noise (a gain on one check can't hide a loss on another).

Base: --base-ref REF (default origin/main; built in a scratch work tree, with its own game data), or --base-sim
(default simulator/mayhem_sim) with --base-args. Candidate: the current simulator (--sim) with --args. Examples:
    python3 simulator/tools/gate.py --archive DIR                       # this branch against origin/main
    python3 simulator/tools/gate.py --archive DIR --base-ref HEAD --args "--rules /abs/data/_variant.json"
    python3 simulator/tools/gate.py --archive DIR --no-calibration      # archive only, about 5 minutes
DIR holds archive-players.json and archive-damage.json (the PC app's anonymous exports; env DEEPARAM_ARCHIVE). The
calibration adds about 10 minutes per side; --base-calibration FILE reuses a base run (a calibration.json written by
this version of tools/calibration.py, which carries held_out_by_champion).

The archive is private games: this prints and writes aggregates only (scores and intervals), never a game, player
or build. Writes --out (JSON) when given.
"""
import argparse
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import zlib
from collections import defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
R = os.path.dirname(SIM)
sys.path.insert(0, HERE)
from archive_check import MIN_N, TYPES, replay  # noqa: E402

BOOT = 1000
FLOOR = 0.01  # points: smaller paired changes are neither better nor worse (see the note above)
CHECKS = ("share", "champion", "type", "calibration", "stats")


def wrapper(d, name, sim, args):
    """A shell script that runs `sim` with `args` (tools/calibration.py takes a simulator path, not options)."""
    p = os.path.join(d, name)
    with open(p, "w") as f:
        f.write("#!/bin/sh\nexec " + " ".join(shlex.quote(x) for x in [sim, *args]) + ' "$@"\n')
    os.chmod(p, 0o755)
    return p


def archive_arrays(base_rows, cand_rows):
    """Paired players (same game and champion in both runs) as arrays: game index, champion index, real and simulated
    shares, damage-type errors and the no-model type error."""
    b = {r["key"]: r for r in base_rows}
    c = {r["key"]: r for r in cand_rows}
    keys = sorted(set(b) & set(c), key=str)
    games = sorted({k[0] for k in keys}, key=str)
    gi = {g: i for i, g in enumerate(games)}
    count = defaultdict(int)
    for k in keys:
        count[b[k]["c"]] += 1
    champs = sorted(ch for ch, n in count.items() if n >= MIN_N)
    ci = {ch: i for i, ch in enumerate(champs)}
    typed = [k for k in keys if b[k]["st"] and c[k]["st"]]
    mean_split = [float(np.mean([b[k]["rt"][i] for k in typed])) for i in range(3)] if typed else [1 / 3] * 3

    def terr(rt, s):
        return sum(abs(s[i] - rt[i]) for i in range(3)) / 2
    return {
        "games": len(games), "players": len(keys), "champions": len(champs),
        "g": np.array([gi[k[0]] for k in keys]),
        "ch": np.array([ci.get(b[k]["c"], -1) for k in keys]),
        "real": np.array([b[k]["real"] for k in keys]),
        "base": np.array([b[k]["sim"] for k in keys]),
        "cand": np.array([c[k]["sim"] for k in keys]),
        "typed": np.array([bool(b[k]["st"] and c[k]["st"]) for k in keys]),
        "terr_base": np.array([terr(b[k]["rt"], b[k]["st"]) if b[k]["st"] and c[k]["st"] else 0.0 for k in keys]),
        "terr_cand": np.array([terr(c[k]["rt"], c[k]["st"]) if b[k]["st"] and c[k]["st"] else 0.0 for k in keys]),
        "terr_zero": np.array([terr(b[k]["rt"], mean_split) if b[k]["st"] and c[k]["st"] else 0.0 for k in keys]),
    }


def archive_skills(a, W):
    """Skills of base and candidate for each row of game weights W (B x games): share, champion, type."""
    w = W[:, a["g"]]  # B x players
    zero = w @ np.abs(0.2 - a["real"])
    out = {"share": (1 - w @ np.abs(a["base"] - a["real"]) / zero, 1 - w @ np.abs(a["cand"] - a["real"]) / zero)}
    m = a["ch"] >= 0
    C = a["champions"]
    onehot = np.zeros((m.sum(), C))
    onehot[np.arange(m.sum()), a["ch"][m]] = 1
    wm = w[:, m]
    n = wm @ onehot
    ok = n > 0
    nz = np.where(ok, n, 1)
    real = (wm @ (onehot * a["real"][m, None])) / nz
    zc = np.where(ok, np.abs(0.2 - real), 0).sum(axis=1)
    res = []
    for side in ("base", "cand"):
        s = (wm @ (onehot * a[side][m, None])) / nz
        res.append(1 - np.where(ok, np.abs(s - real), 0).sum(axis=1) / zc)
    out["champion"] = tuple(res)
    t = w * a["typed"]
    tz = t @ a["terr_zero"]
    out["type"] = (1 - t @ a["terr_base"] / tz, 1 - t @ a["terr_cand"] / tz)
    return out


def calibration_skills(base, cand, rng):
    """Skills from two calibration outputs' held_out_by_champion: full sample, then B champion resamples."""
    hb, hc = base.get("held_out_by_champion"), cand.get("held_out_by_champion")
    if not hb or not hc:
        sys.exit("calibration output lacks held_out_by_champion: rerun it with this version of tools/calibration.py")
    champs = sorted(set(hb) & set(hc))
    eb = np.array([hb[c][0] for c in champs])
    ec = np.array([hc[c][0] for c in champs])
    zb = np.array([hb[c][1] for c in champs])
    zc = np.array([hc[c][1] for c in champs])
    W = np.vstack([np.ones(len(champs)), rng.multinomial(len(champs), [1 / len(champs)] * len(champs), BOOT)])
    return (1 - W @ eb / (W @ zb), 1 - W @ ec / (W @ zc)), len(champs)


def run_calibration(sim, out, rows):
    cmd = [sys.executable, os.path.join(HERE, "calibration.py"), "--sim", sim, "--out", out, "--rows", rows]
    print("calibration:", " ".join(shlex.quote(x) for x in cmd), file=sys.stderr, flush=True)
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
    return json.load(open(out))


def stat_hits(readings, sim, args, tol):
    """Per stat reading compared, 1 if the stat sheet is within tolerance (tools/stat_check.py's rule), else 0."""
    import stat_check as sc
    maps = sc.key_maps()
    rs = []
    for path in readings:
        with open(path, encoding="utf-8") as f:
            rs += [json.loads(line) for line in f if line.strip()]
    pairs = [(r, q) for r in rs for q, _ in [sc.to_request(r, maps)] if q]
    answers = sc.sheets([q for _, q in pairs], sim, args) if pairs else []
    hits = {}
    for n, ((r, q), s) in enumerate(zip(pairs, answers)):
        if "error" in s:
            continue
        for stat in sc.STATS:
            g = r["stats"].get(stat)
            if g is None or stat not in s:
                continue
            m = sc.miss(stat, float(g), float(s[stat]))
            if m is not None:
                hits[(n, stat)] = int(abs(m) <= tol * (100 if stat == "abilityHaste" else 1))
    return hits


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--archive", default=os.environ.get("DEEPARAM_ARCHIVE"), help="folder with archive-players.json and archive-damage.json")
    ap.add_argument("--base-ref", help="git ref to compare against (default origin/main unless --base-args is given)")
    ap.add_argument("--base-args", help="simulator options for the base when it is the current simulator")
    ap.add_argument("--base-sim", default=os.path.join(SIM, "mayhem_sim"), help="base simulator when there is no --base-ref")
    ap.add_argument("--sim", default=os.path.join(SIM, "mayhem_sim"), help="candidate simulator")
    ap.add_argument("--args", default="", help='candidate simulator options, e.g. "--rules /abs/data/_variant.json"')
    ap.add_argument("--trials", default="60", help="archive replay trials per game")
    ap.add_argument("--no-calibration", action="store_true")
    ap.add_argument("--base-calibration", help="reuse this base calibration output")
    ap.add_argument("--readings", nargs="*", default=[], help="in-game stat readings (JSON lines, tools/stat_check.py)")
    ap.add_argument("--tol", type=float, default=0.03)
    ap.add_argument("--seed-offset", type=int, default=0, help="candidate's seeds shifted by this (a no-change test of the noise band)")
    ap.add_argument("--seed-shift", type=int, default=0, help="both sides' seeds shifted by this (paired), to check a verdict on other seeds")
    ap.add_argument("--work", help="folder for the calibration outputs and caches (default a temporary folder)")
    ap.add_argument("--out")
    a = ap.parse_args()
    if not a.archive:
        sys.exit("--archive DIR (or DEEPARAM_ARCHIVE) is needed")
    players, damage = (os.path.join(a.archive, f) for f in ("archive-players.json", "archive-damage.json"))
    work = a.work or tempfile.mkdtemp(prefix="gate-")
    os.makedirs(work, exist_ok=True)
    rng = np.random.default_rng(1)

    cand_sim, cand_args = os.path.abspath(a.sim), shlex.split(a.args)
    wt = None
    base_ref = a.base_ref or (None if a.base_args is not None else "origin/main")
    try:
        if base_ref:
            wt = tempfile.mkdtemp(prefix="gate-base-")
            subprocess.run(["git", "-C", R, "worktree", "add", "--detach", wt, base_ref], check=True, capture_output=True)
            b = subprocess.run(["make", "-C", os.path.join(wt, "simulator"), "-j4", "mayhem_sim"], capture_output=True, text=True)
            if b.returncode:
                sys.exit(f"base {base_ref} did not build: {b.stderr[-300:]}")
            base_sim = os.path.join(wt, "simulator", "mayhem_sim")
            base_args = ["--rules", os.path.join(wt, "simulator", "data", "mayhem_rules.json")] + shlex.split(a.base_args or "")
            base_name = base_ref
        else:
            base_sim, base_args = os.path.abspath(a.base_sim), shlex.split(a.base_args or "")
            base_name = f"{a.base_sim} " + (a.base_args or "(no options)")
        if (base_sim, base_args) == (cand_sim, cand_args) and not a.seed_offset:
            sys.exit("base and candidate are the same simulator with the same options")

        print(f"archive replay: base ({base_name})", file=sys.stderr, flush=True)
        def seed(off):
            return lambda g: (zlib.crc32(str(g).encode()) + off) % 1000003
        br, bg, be, _ = replay(players, damage, a.trials, base_args, (), base_sim, seed=seed(a.seed_shift))
        print("archive replay: candidate", file=sys.stderr, flush=True)
        cr, cg, ce, _ = replay(players, damage, a.trials, cand_args, (), cand_sim, seed=seed(a.seed_shift + a.seed_offset))
        arr = archive_arrays(br, cr)
        G = arr["games"]
        W = np.vstack([np.ones(G), rng.multinomial(G, [1 / G] * G, BOOT)])
        skills = archive_skills(arr, W)
        info = {"archive": {"games": G, "players": arr["players"], "champions_12_plus": arr["champions"],
                            "replay_errors": {"base": be, "candidate": ce}, "trials": int(a.trials)}}

        if not a.no_calibration:
            if a.base_calibration:
                cb = json.load(open(a.base_calibration))
            else:
                cb = run_calibration(wrapper(work, "base_sim.sh", base_sim, base_args), os.path.join(work, "cal-base.json"),
                                     os.path.join(work, "rows-base.json"))
            cc = run_calibration(wrapper(work, "cand_sim.sh", cand_sim, cand_args), os.path.join(work, "cal-cand.json"),
                                 os.path.join(work, "rows-cand.json"))
            skills["calibration"], n = calibration_skills(cb, cc, rng)
            info["calibration"] = {"champions": n, "base_direction": cb["held_out"]["calibration"]["direction_agreement"],
                                   "candidate_direction": cc["held_out"]["calibration"]["direction_agreement"],
                                   "base_error_points": cb["held_out"]["calibration"]["error_points"],
                                   "candidate_error_points": cc["held_out"]["calibration"]["error_points"]}
        if a.readings:
            hb = stat_hits(a.readings, base_sim, base_args, a.tol)
            hc = stat_hits(a.readings, cand_sim, cand_args, a.tol)
            ks = sorted(set(hb) & set(hc))
            if ks:
                vb, vc = np.array([hb[k] for k in ks], float), np.array([hc[k] for k in ks], float)
                Ws = np.vstack([np.ones(len(ks)), rng.multinomial(len(ks), [1 / len(ks)] * len(ks), BOOT)])
                skills["stats"] = (Ws @ vb / len(ks), Ws @ vc / len(ks))
                info["stats"] = {"comparisons": len(ks)}
    finally:
        if wt:
            subprocess.run(["git", "-C", R, "worktree", "remove", "--force", wt], capture_output=True)
            shutil.rmtree(wt, ignore_errors=True)

    used = [k for k in CHECKS if k in skills]
    report = {"base": base_name, "candidate": " ".join([a.sim] + cand_args), "checks": {}, **info}
    worse = []
    for k in used + ["accuracy"]:
        if k == "accuracy":
            b = 100 * np.mean([skills[x][0] for x in used], axis=0)
            c = 100 * np.mean([skills[x][1] for x in used], axis=0)
        else:
            b, c = 100 * skills[k][0], 100 * skills[k][1]
        d = c[1:] - b[1:]
        lo, hi = np.percentile(d, [2.5, 97.5])
        row = {"base": round(float(b[0]), 2), "candidate": round(float(c[0]), 2), "change": round(float(c[0] - b[0]), 2),
               "change_ci95": [round(float(lo), 2), round(float(hi), 2)]}
        row["verdict"] = "better" if lo > FLOOR else "worse" if hi < -FLOOR else "same within noise"
        if hi < -FLOOR:
            worse.append(k)
        if k == "accuracy":
            report["accuracy"] = row
        else:
            report["checks"][k] = row
    better = report["accuracy"]["verdict"] == "better"
    report["gate"] = "FAILS" if worse else "IMPROVES" if better else "HOLDS"
    report["worse"] = worse
    report["note"] = ("Accuracy = average of the checks' skills (1 - error / no-model error) x100, equal weights. "
                      "Intervals: 95%, resampling games, calibration champions and stat readings (paired). "
                      "Ship rule: HOLDS or IMPROVES.")

    print(f"\nAccuracy {report['accuracy']['base']:.2f} -> {report['accuracy']['candidate']:.2f} "
          f"({report['accuracy']['change']:+.2f}, 95% {report['accuracy']['change_ci95']})   GATE: {report['gate']}")
    for k, v in report["checks"].items():
        print(f"  {k:12s} {v['base']:7.2f} -> {v['candidate']:7.2f}  {v['change']:+6.2f}  {v['change_ci95']}  {v['verdict']}")
    print(json.dumps(info))
    if a.out:
        json.dump(report, open(a.out, "w"), indent=1)
    return 0 if report["gate"] != "FAILS" else 1


if __name__ == "__main__":
    sys.exit(main())
