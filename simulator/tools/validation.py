# Simulator validation report: how well simulated fights line up with real games, with uncertainty.
#
# Extends tools/accuracy.py (which prints the numbers for a quick look) into a report the site reads:
#   - rank correlation (Spearman) of simulated damage per second with each champion's real damage share, and of
#     simulated damage taken with the real share of damage taken, each with a 95% bootstrap interval
#     (champions resampled 2,000 times), overall and within each role;
#   - a role-adjusted model, log(real share) = a + b log(simulated DPS) + one term per role, scored leave-one-out
#     so it can't flatter itself, with its calibration (predicted vs real share in five bins), calibration slope,
#     R squared and mean absolute error in share points;
#   - residuals by role (does the simulator over- or underrate a whole role?) and the champions furthest off;
#   - history: the same check replayed on earlier versions of the simulator (`history` mode), so the accuracy
#     trend is measured with one fixed yardstick: today's real builds and today's real shares.
#
#   python3 tools/validation.py report ./mayhem_sim analysis/validation.json [trials]
#   python3 tools/validation.py history analysis/validation-history.json [commit ...]
#   python3 tools/validation.py weekly ./mayhem_sim analysis/validation.json analysis/accuracy-weekly.json [trials]
# weekly (.github/workflows/simulator-accuracy.yml, Nico 2026-11-30: watch drift as fixes land) writes the report and
# adds one point per run to the weekly file: today's simulator against today's real data, so a move can come from
# either side (a simulator change, or a new patch or new real builds); the point says which commit and patch it scored.
# history checks out each commit into a scratch work tree, builds its simulator and scores it; with no commits it
# replays the milestones listed in MILESTONES. Results are merged into the history file by commit.
import json, math, os, random, statistics as st, subprocess, sys, tempfile, concurrent.futures as cf, datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from real_builds import R, load as load_ids, real_build, spearman
import reproducibility

TARGET_CHAMPS = json.load(open(f"{R}/simulator/data/champions.json"))["champions"]
REAL = {c["champion_id"]: c for c in json.load(open(f"{R}/data/cn/champions.json"))["champions"]}
BOOT = 2000


def evaluate(sim, game_dir, trials="200", simdir=f"{R}/simulator", threads=None):
    """Each champion's most-played real build in the simulator at `sim` with game data `game_dir`."""
    by_id, aug_by_id = load_ids(game_dir)
    known = {c["id"] for c in json.load(open(f"{game_dir}/champions.json"))["champions"]}

    def run(c):
        if c["id"] not in known: return None
        b = real_build(c, by_id, aug_by_id)
        if not b: return None
        it, au = b
        args = [sim, "--champ", c["id"], "--items", ",".join(it), "--json", "--trials", str(trials), "--threads", "1", "--seed", "7"]
        if au: args += ["--augs", ",".join(au)]
        r = subprocess.run(args, capture_output=True, text=True, cwd=simdir)
        try: s = json.loads(r.stdout)["builds"][0]["summary"]
        except Exception: return None
        cn = c.get("cn") or {}
        return dict(champ=c["id"], role=c.get("role"), cn=cn.get("damage_share"),
                    tank=REAL.get(c["champion_id"], {}).get("avg_tank_ratio"),
                    dps=s["mean_dps"], taken=s.get("damage_taken"), alive=s.get("time_alive"))

    with cf.ThreadPoolExecutor(threads or os.cpu_count() or 4) as ex:
        return [r for r in ex.map(run, TARGET_CHAMPS) if r]


def boot_ci(xs, ys, seed=1):
    rng = random.Random(seed); n = len(xs); vals = []
    for _ in range(BOOT):
        idx = [rng.randrange(n) for _ in range(n)]
        vals.append(spearman([xs[i] for i in idx], [ys[i] for i in idx]))
    vals.sort()
    return [round(vals[int(0.025 * BOOT)], 3), round(vals[int(0.975 * BOOT) - 1], 3)]


def corr(xs, ys, ci=True):
    out = {"rho": round(spearman(xs, ys), 3), "n": len(xs)}
    if ci and len(xs) > 4: out["ci95"] = boot_ci(xs, ys)
    return out


def solve(A, v):
    k = len(v); A = [row[:] for row in A]; v = v[:]
    for i in range(k): A[i][i] += 1e-9
    for i in range(k):
        p = max(range(i, k), key=lambda q: abs(A[q][i])); A[i], A[p] = A[p], A[i]; v[i], v[p] = v[p], v[i]
        for q in range(k):
            if q != i and A[i][i]:
                m = A[q][i] / A[i][i]; v[q] -= m * v[i]
                for j in range(k): A[q][j] -= m * A[i][j]
    return [v[i] / A[i][i] if A[i][i] else 0.0 for i in range(k)]


def ols(X, y):
    k = len(X[0]); A = [[sum(r[i] * r[j] for r in X) for j in range(k)] for i in range(k)]
    return solve(A, [sum(r[i] * t for r, t in zip(X, y)) for i in range(k)])


def role_model(x, with_dps=True):
    roles = sorted({r["role"] for r in x})
    dps = (lambda r: [math.log(max(r["dps"], 1.0))]) if with_dps else (lambda r: [])
    feats = lambda r: [1.0] + dps(r) + [1.0 if r["role"] == ro else 0.0 for ro in roles[1:]]
    X = [feats(r) for r in x]; y = [math.log(r["cn"]) for r in x]
    pred = []
    for i in range(len(x)):
        b = ols(X[:i] + X[i + 1:], y[:i] + y[i + 1:])
        pred.append(sum(p * q for p, q in zip(b, X[i])))
    full = ols(X, y)
    my = st.mean(y)
    r2 = 1 - sum((a - b) ** 2 for a, b in zip(y, pred)) / sum((a - my) ** 2 for a in y)
    # Calibration slope: regress real on predicted (1 = predictions are spread right; below 1 = too spread out).
    cal = ols([[1.0, p] for p in pred], y)[1]
    share_pred = [math.exp(p) for p in pred]
    mae = st.mean(abs(a - r["cn"]) for a, r in zip(share_pred, x))
    order = sorted(range(len(x)), key=lambda i: share_pred[i])
    bins = []
    for k in range(5):
        idx = order[k * len(x) // 5:(k + 1) * len(x) // 5]
        real = [x[i]["cn"] for i in idx]
        se = st.stdev(real) / math.sqrt(len(real)) if len(real) > 1 else 0
        bins.append({"n": len(idx), "predicted": round(100 * st.mean(share_pred[i] for i in idx), 2),
                     "real": round(100 * st.mean(real), 2), "real_ci95": [round(100 * (st.mean(real) - 1.96 * se), 2), round(100 * (st.mean(real) + 1.96 * se), 2)]})
    resid = [(y[i] - pred[i], x[i]) for i in range(len(x))]
    return {
        "spearman": corr(pred, [r["cn"] for r in x]),
        "r2_log": round(r2, 3), "calibration_slope": round(cal, 3), "mae_points": round(100 * mae, 2),
        "dps_coefficient": round(full[1], 3) if with_dps else None, "bins": bins,
    }, resid


def report(rows):
    x = [r for r in rows if r["cn"] and r["dps"] > 0]
    t = [r for r in rows if r.get("tank") and r.get("taken") is not None]
    out = {
        "n": len(x),
        "dps_vs_damage_share": corr([r["dps"] for r in x], [r["cn"] for r in x]),
        "taken_vs_tank_share": corr([r["taken"] for r in t], [r["tank"] for r in t]) if t else None,
    }
    roles = sorted({r["role"] for r in x})
    model, resid = role_model(x)
    out["role_adjusted"] = model
    # Baseline: role alone, no simulation. What the simulator adds is the gap between the two.
    base, _ = role_model(x, with_dps=False)
    out["role_only"] = {k: base[k] for k in ("spearman", "r2_log", "mae_points")}
    # Raw bias per role: simulated DPS relative to the median, against real share relative to the median.
    md, mc = st.median(r["dps"] for r in x), st.median(r["cn"] for r in x)
    out["roles"] = []
    for ro in roles:
        rr = [r for r in x if r["role"] == ro]
        rs = [d for d, r in resid if r["role"] == ro]
        ratio = [math.log((r["dps"] / md) / (r["cn"] / mc)) for r in rr]
        out["roles"].append({
            "role": ro, "n": len(rr),
            "within": corr([r["dps"] for r in rr], [r["cn"] for r in rr]) if len(rr) > 5 else None,
            # Above 0: the simulator rates the role higher than real games do (before the role term).
            "raw_bias": round(st.mean(ratio), 3), "raw_bias_se": round(st.stdev(ratio) / math.sqrt(len(ratio)), 3) if len(ratio) > 1 else None,
            "resid_sd": round(st.stdev(rs), 3) if len(rs) > 1 else None,
        })
    resid.sort(key=lambda d: d[0])
    pick = lambda d, r: {"champion": r["champ"], "role": r["role"], "residual": round(d, 2),
                         "factor": round(math.exp(d), 2), "real_share": round(100 * r["cn"], 1), "sim_dps": round(r["dps"])}
    # + the simulator underrates them (real share above the fit), - overrates them.
    out["underrated"] = [pick(d, r) for d, r in resid[::-1][:10] if d > 0]
    out["overrated"] = [pick(d, r) for d, r in resid[:10] if d < 0]
    # Every champion's factor (real damage share over the role-adjusted fit's), for the owner's disagreement list.
    out["factors"] = {r["champ"]: round(math.exp(d), 2) for d, r in sorted(resid, key=lambda dr: dr[1]["champ"])}
    return out


def summary_row(rep):
    return {"spearman": rep["dps_vs_damage_share"]["rho"], "ci95": rep["dps_vs_damage_share"].get("ci95"),
            "role_adjusted": rep["role_adjusted"]["spearman"]["rho"],
            "taken": rep["taken_vs_tank_share"]["rho"] if rep.get("taken_vs_tank_share") else None, "n": rep["n"]}


# Simulator versions worth scoring: one per change that moved accuracy (see the simulator README).
MILESTONES = ["0f77831d", "378cfd6b", "0c2d746c", "598ce192", "f1d9139b", "7c1afa8c", "397c228c", "4be94a36",
              "b57dfd39", "5e71f86c", "d220978b", "38e72538", "89fb3ef5", "bfb7b8d1", "be0a5787"]


def history(out, commits):
    hist = json.load(open(out)) if os.path.exists(out) else {"points": []}
    have = {p["commit"] for p in hist["points"]}
    for h in commits:
        if h[:8] in have: continue
        wt = tempfile.mkdtemp(prefix="simhist-")
        try:
            subprocess.run(["git", "-C", R, "worktree", "add", "--detach", wt, h], check=True, capture_output=True)
            b = subprocess.run(["make", "-C", f"{wt}/simulator", "mayhem_sim"], capture_output=True, text=True)
            if b.returncode: print(h, "build failed", b.stderr[-300:], file=sys.stderr); continue
            rows = evaluate(f"{wt}/simulator/mayhem_sim", f"{wt}/simulator/data", "200", f"{wt}/simulator")
            if len(rows) < 100: print(h, "only", len(rows), "champions ran", file=sys.stderr); continue
            rep = report(rows)
            meta = subprocess.run(["git", "-C", R, "log", "-1", "--format=%ad%x09%s", "--date=short", h], capture_output=True, text=True).stdout.strip().split("\t")
            pr = meta[1].rsplit("(#", 1)[1].rstrip(")") if "(#" in meta[1] else None
            hist["points"].append({"commit": h[:8], "date": meta[0], "pr": int(pr) if pr and pr.isdigit() else None,
                                   "title": meta[1].split(" (#")[0], **summary_row(rep)})
            print(h, meta[0], summary_row(rep), file=sys.stderr)
        finally:
            subprocess.run(["git", "-C", R, "worktree", "remove", "--force", wt], capture_output=True)
    hist["points"].sort(key=lambda p: (p["date"], p["commit"]))
    hist["note"] = "Each simulator version scored with the same yardstick: today's most-played real builds and real damage shares."
    json.dump(hist, open(out, "w"), indent=1)


def weekly_point(rep):
    """The numbers the owner page tracks week to week (web/src/components/SimAccuracy.tsx)."""
    commit = subprocess.run(["git", "-C", R, "rev-parse", "--short=8", "HEAD"], capture_output=True, text=True).stdout.strip()
    ra = rep["role_adjusted"]
    return {"date": rep["date"], "commit": commit or None, "patch": rep["patch"], "n": rep["n"],
            "spearman": rep["dps_vs_damage_share"]["rho"], "ci95": rep["dps_vs_damage_share"].get("ci95"),
            "role_adjusted": ra["spearman"]["rho"], "mae_points": ra["mae_points"], "r2_log": ra["r2_log"],
            "calibration_slope": ra["calibration_slope"],
            "taken": rep["taken_vs_tank_share"]["rho"] if rep.get("taken_vs_tank_share") else None,
            "win_gap": calibration_point(rep["date"])}


def calibration_point(date):
    """Held-out grade of the shared calibration (tools/calibration.py, run first by the weekly workflow): how often the
    simulator, through the calibration, orders a champion's options the way real win rates do, on champions it was not
    fitted on. None unless calibration.json was written today."""
    p = os.path.join(R, "simulator", "analysis", "calibration.json")
    if not os.path.exists(p):
        return None
    cal = json.load(open(p))
    if cal.get("date") != date:
        return None
    h, s = cal["held_out"]["calibration"], cal["held_out"]["site_score"]
    a = (cal["held_out"].get("augment") or {}).get("calibration") or {}
    return {"direction_agreement": h["direction_agreement"], "direction_ci95": h.get("direction_ci95"),
            "clear_pairs": h["clear_pairs"], "rank_agreement": h["rank_agreement"],
            "calibration_slope": h["calibration_slope"], "error_points": h["error_points"],
            "site_score_direction_agreement": s["direction_agreement"],
            "augment": {k: a.get(k) for k in ("direction_agreement", "direction_ci95", "clear_pairs", "calibration_slope")},
            # the most any predictor could score: how often real win rates order the same kind of pairs the same way
            # in an independent sample (tools/reproducibility.py, Nico 2026-12-05)
            "reachable": reproducibility.ceiling(),
            # real games one held-out simulator call is worth, per kind, with a 95% range (roadmap M0, Nico 2026-12-11)
            "games_worth": cal["held_out"].get("games_worth")}


# When the simulator is ready to lean on for build choices it makes alone (the overlay's augment advisor first;
# Nico 2026-11-30). Proposed thresholds, pending Nico's OK: on augment pairs of champions the calibration was not
# fitted on, the lower end of the 95% interval of right calls is at least READY_CALLS (clearly better than a coin
# flip, by a margin), on at least READY_PAIRS clear pairs, with the gap sizes about right (calibration slope within
# READY_SLOPE), in each of the last READY_WEEKS weekly points.
READY_CALLS, READY_PAIRS, READY_SLOPE, READY_WEEKS = 0.60, 30, (0.5, 1.5), 2


def readiness(points):
    """Ready or not, with each check on the latest point, for the owner page and the overlay's advisor gate."""
    def checks(p):
        a = ((p.get("win_gap") or {}).get("augment")) or {}
        ci, n, sl = a.get("direction_ci95"), a.get("clear_pairs") or 0, a.get("calibration_slope")
        return {"calls": ci is not None and ci[0] >= READY_CALLS, "pairs": n >= READY_PAIRS,
                "slope": sl is not None and READY_SLOPE[0] <= sl <= READY_SLOPE[1]}
    last = points[-READY_WEEKS:]
    ready = len(last) == READY_WEEKS and all(all(checks(p).values()) for p in last)
    a = ((points[-1].get("win_gap") or {}).get("augment")) or {} if points else {}
    return {"ready": ready, "checks": checks(points[-1]) if points else None, "latest": a,
            "rule": {"calls_low_ci": READY_CALLS, "clear_pairs": READY_PAIRS, "slope": list(READY_SLOPE), "weeks": READY_WEEKS},
            "status": "proposed"}


FACTOR_OFF = 1.25  # damage share off by a quarter or more either way (the middle 50% of champions sit inside it)
LIST_LEN = 20


def disagreement_list(rep):
    """Owner's disagreement list (Nico 2026-11-30): champions where the simulator and real games disagree, most
    played first. Two kinds: damage share (the role-adjusted fit misses the real share by FACTOR_OFF or more) and build
    calls (the shared calibration, held out, calls most of the champion's clear option pairs the wrong way). Games and
    build calls come from calibration.json (public AramHex data, written the same day), damage share from this report."""
    p = os.path.join(R, "simulator", "analysis", "calibration.json")
    cal = json.load(open(p)) if os.path.exists(p) else {}
    dis = cal.get("disagreements", {}) if cal.get("date") == rep["date"] else {}
    rows = []
    for c in sorted(set(rep.get("factors", {})) | set(dis)):
        f, d = rep.get("factors", {}).get(c), dis.get(c) or {}
        share_off = f is not None and (f >= FACTOR_OFF or f <= 1 / FACTOR_OFF)
        calls_off = d.get("clear_pairs", 0) >= 3 and d["wrong_calls"] * 2 > d["clear_pairs"]
        if share_off or calls_off:
            rows.append({"champion": c, "games": d.get("games"), "damage_factor": f, "share_off": share_off,
                         "clear_pairs": d.get("clear_pairs"), "wrong_calls": d.get("wrong_calls"), "calls_off": calls_off,
                         "worst": d.get("worst")})
    rows.sort(key=lambda r: (-(r["games"] or 0), r["champion"]))
    return rows[:LIST_LEN]


def option_list(rep):
    """Options (items, augments) the shared calibration misses the same way on many champions, worst first: the
    weekly questions for the owner start from the top five (calibration.json option_misses, written the same day)."""
    p = os.path.join(R, "simulator", "analysis", "calibration.json")
    cal = json.load(open(p)) if os.path.exists(p) else {}
    return cal.get("option_misses", [])[:OPTION_ROWS] if cal.get("date") == rep["date"] else []


OPTION_ROWS = 5


def build_gap_list(rep):
    """Champions whose simulator-only pick (item or 3-item core) real games clearly rate below the data-only pick,
    worst first, with the overall counts (calibration.json build_gaps, written the same day; Nico 2026-12-10)."""
    p = os.path.join(R, "simulator", "analysis", "calibration.json")
    cal = json.load(open(p)) if os.path.exists(p) else {}
    bg = cal.get("build_gaps") if cal.get("date") == rep["date"] else None
    return {"summary": bg["summary"], "rows": bg["rows"][:OPTION_ROWS]} if bg else {}


def main():
    mode = sys.argv[1]
    if mode == "history":
        history(sys.argv[2], sys.argv[3:] or MILESTONES); return
    weekly = mode == "weekly"
    sim, out = os.path.abspath(sys.argv[2]), sys.argv[3]
    wk = sys.argv.pop(4) if weekly else None
    trials = sys.argv[4] if len(sys.argv) > 4 else "300"
    rows = evaluate(sim, f"{R}/simulator/data", trials)
    rep = report(rows)
    rep["patch"] = open(f"{R}/simulator/data/tuned_patch.txt").read().strip()
    rep["date"] = datetime.date.today().isoformat()
    rep["trials"] = int(trials); rep["bootstrap"] = BOOT
    hp = os.path.join(os.path.dirname(out), "validation-history.json")
    rep["history"] = json.load(open(hp))["points"] if os.path.exists(hp) else []
    rep["history_current"] = summary_row(rep)
    json.dump(rep, open(out, "w"), indent=1)
    print(json.dumps(summary_row(rep)), file=sys.stderr)
    if weekly:
        wh = json.load(open(wk)) if os.path.exists(wk) else {"points": []}
        pt = weekly_point(rep)
        wh["points"] = [p for p in wh["points"] if p["date"] != pt["date"]] + [pt]  # a rerun the same day replaces it
        wh["points"].sort(key=lambda p: p["date"])
        wh["disagreements"] = {"date": rep["date"], "rows": disagreement_list(rep), "options": option_list(rep),
                             "builds": build_gap_list(rep)}
        wh["ready"] = readiness(wh["points"])
        wh["note"] = ("Weekly accuracy of the simulator against real games (tools/validation.py weekly): each point scores "
                      "that week's simulator with that week's real builds and damage shares (101.qq.com), so a move can "
                      "come from a simulator change or from new real data. spearman: rank agreement of simulated damage "
                      "per second with real damage share (1 = same order); role_adjusted: the same after a role term, "
                      "scored leave-one-out; mae_points: that fit's average error in points of team damage share; "
                      "taken: rank agreement of damage taken with real share of damage taken; win_gap: the shared calibration "
                      "(tools/calibration.py) graded on champions it was not fitted on: direction_agreement on pairs of a "
                      "champion's options whose real win-rate gap is clear, error_points its average miss in win-rate points, "
                      "site_score_direction_agreement the current site score on the same pairs.")
        json.dump(wh, open(wk, "w"), indent=1)


if __name__ == "__main__":
    main()
