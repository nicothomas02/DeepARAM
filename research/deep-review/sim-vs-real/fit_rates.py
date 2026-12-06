#!/usr/bin/env python3
"""Each champion's attack rate from its own archived games, and whether the match state changes it
(Nico 2026-11-29: "can we do this to all other champs as well"; "see if state of matches affect it (would
expect higher attack rate on immobile tanks and lower on dashing assassins for example)").

attack_rate is the share of attack windows a champion uses in a fight (kit effect, data/kit_passives.json).
For every champion this replays the 1,244 archived Mayhem games (simulator/tools/archive_check.py) at a grid
of rates and finds the rate where the simulated share of team damage meets the real one. Champions are split
into GROUPS by name; each run moves one group's rate, so a player's teammates mostly keep their own rate.

A fitted rate is kept only when it is supported by the champion's own games:
  - MIN_PLAYERS or more players;
  - the gap at the current rate is more than twice its noise (NOISE_SD points per player / sqrt(players));
  - the rate closes the gap inside the grid (else the gap is not the attack rate: listed as "kit");
  - physical share, which attacks cap, is no further from real at the fitted rate than at the current one
    (within PHYS_TOL). A champion whose physical share moves away is listed as "kit";
  - the rate is MIN_RATE or more: below it attacks all but vanish, so the gap is in the kit, not the attacks.
Match state: the same fit within halves of the champion's games split by the enemy team's dashes and blinks
(mobility), the number of enemy tanks and fighters (frontline), and finished items held (stage). A split is
reported when both halves have SPLIT_MIN players and the bootstrap 90% range of the rate difference excludes 0.

Writes AGGREGATES ONLY (per champion, per half), never a game or a player:
    python3 research/deep-review/sim-vs-real/fit_rates.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE --out fit-rates.json
"""
import argparse
import json
import math
import os
import random
import shutil
import statistics as st
import sys
import tempfile
import zlib
from collections import defaultdict

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SIM = os.path.join(R, "simulator")
sys.path.insert(0, os.path.join(SIM, "tools"))
from archive_check import replay  # noqa: E402

GRID = [0.25, 0.4, 0.55, 0.7, 0.85, 1.0]
GROUPS = 3
MIN_PLAYERS, SPLIT_MIN, PHYS_TOL, BOOT, NOISE_SD, MIN_RATE, MIN_N = 30, 25, 0.003, 300, 8.0, 0.35, 12


def current_rate(c, rules):
    k = (c.get("kit") or {}).get("effects", {}).get("attack_rate")
    if k:
        return k
    return class_rate(c, rules)


def class_rate(c, rules):
    """The rate a champion gets without its own kit attack_rate: the caster or ranged rate, else 1."""
    phys_ability = any(h["type"] == "physical" for a in c["abilities"] for h in a.get("hits", []))
    if c["ranged"] and not phys_ability:
        return rules["caster_attack_rate"]
    return rules["ranged_attack_rate"] if c["ranged"] else 1.0


def game_dir(base, champs, rates):
    """A --game-data folder: the real items and augments, champions with the given attack rates."""
    d = tempfile.mkdtemp(prefix="fitrates-")
    for f in os.listdir(os.path.join(SIM, "data")):
        if f.endswith(".json") and f != "champions.json":
            os.symlink(os.path.join(SIM, "data", f), os.path.join(d, f))
    out = json.loads(json.dumps(base))
    for c in out["champions"]:
        if c["id"] in rates:
            c.setdefault("kit", {}).setdefault("effects", {})["attack_rate"] = rates[c["id"]]
    json.dump(out, open(os.path.join(d, "champions.json"), "w"))
    return d


def run(args, base, rates):
    d = game_dir(base, None, rates)
    try:
        rows, _, errors, _ = replay(args.players, args.damage, args.trials, ["--game-data", d] + args.sim_args.split())
    finally:
        shutil.rmtree(d)
    if errors:
        print(f"  {errors} games failed", file=sys.stderr)
    return {(r["key"]): r for r in rows}


def root(xs, ys):
    """The rate where the gap crosses 0 (linear between grid points), or None when it doesn't in the grid."""
    for i in range(len(xs) - 1):
        a, b = ys[i], ys[i + 1]
        if a == 0:
            return xs[i]
        if (a < 0) != (b < 0):
            return xs[i] + (xs[i + 1] - xs[i]) * (0 - a) / (b - a)
    return xs[-1] if ys[-1] == 0 else None


def interp(xs, ys, x):
    for i in range(len(xs) - 1):
        if xs[i] <= x <= xs[i + 1]:
            return ys[i] + (x - xs[i]) / (xs[i + 1] - xs[i]) * (ys[i + 1] - ys[i])
    return ys[-1] if x > xs[-1] else ys[0]


def curve(keys, runs, field="sim"):
    return [st.mean(runs[r][k][field] for k in keys) for r in GRID]


def fit(keys, runs):
    real = st.mean(runs[GRID[0]][k]["real"] for k in keys)
    return root(GRID, [s - real for s in curve(keys, runs)])


def phys(keys, runs, rate):
    """Simulated physical share at a rate (linear between grid points) and the real one."""
    keys = [k for k in keys if runs[GRID[0]][k]["st"]]
    sims = [st.mean(runs[r][k]["st"][0] for k in keys) for r in GRID]
    real = st.mean(runs[GRID[0]][k]["rt"][0] for k in keys)
    for i in range(len(GRID) - 1):
        if GRID[i] <= rate <= GRID[i + 1]:
            t = (rate - GRID[i]) / (GRID[i + 1] - GRID[i])
            return sims[i] + t * (sims[i + 1] - sims[i]), real
    return sims[-1] if rate > GRID[-1] else sims[0], real


def half(k):
    return zlib.crc32(str(k[0]).encode()) % 2


def split_half(out, keys_by, runs, champs, rules, now):
    """Rule (calibration thread 2026-12-05): a champion keeps its own rate only if the rate fitted on one half of its
    games brings the other half's gap closer to 0 than its class rate does, both ways round. Then the rate is the fit
    on all its games; otherwise its class rate. Adds "split_half" and "rate" to each entry."""
    for cid, keys in keys_by.items():
        if cid not in out:
            continue
        e = out[cid]
        cls = class_rate(champs[cid], rules)
        halves = [[k for k in keys if half(k) == h] for h in (0, 1)]
        res = {"class_rate": cls}
        ok = len(halves[0]) >= MIN_N and len(halves[1]) >= MIN_N
        for h in (0, 1):
            if not ok:
                break
            fit_on, test_on = halves[h], halves[1 - h]
            r = fit(fit_on, runs)
            real = st.mean(runs[GRID[0]][k]["real"] for k in test_on)
            c = curve(test_on, runs)
            if r is None:
                ok = False
                res[f"fit_half{h}"] = None
                break
            g_fit, g_cls = interp(GRID, c, r) - real, interp(GRID, c, cls) - real
            res[f"fit_half{h}"] = round(r, 2)
            res[f"test_half{1 - h}_gap_fit"] = round(100 * g_fit, 2)
            res[f"test_half{1 - h}_gap_class"] = round(100 * g_cls, 2)
            if not (abs(g_fit) < abs(g_cls)) or r < MIN_RATE:
                ok = False
        full = fit(keys, runs)
        res["kept"] = bool(ok and full is not None and full >= MIN_RATE)
        e["split_half"] = res
        e["rate"] = round(full, 2) if res["kept"] else cls


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--out")
    ap.add_argument("--sim-args", default="", help="extra mayhem_sim arguments for every run, e.g. --team5")
    ap.add_argument("--split-half", action="store_true",
                    help="keep a champion's own rate only if, fitted on one half of the games (crc32(game) %% 2), it beats "
                         "the class rate on the other half, both ways round; else the class rate")
    ap.add_argument("--runs", help="cache of the grid runs (private rows: keep it outside the repository)")
    a = ap.parse_args()
    args = a
    base = json.load(open(os.path.join(SIM, "data", "champions.json")))
    rules = json.load(open(os.path.join(SIM, "data", "mayhem_rules.json")))["model"]
    champs = {c["id"]: c for c in base["champions"]}
    now = {cid: current_rate(c, rules) for cid, c in champs.items()}
    mobility = {cid: sum(1 for x in c["abilities"] if x.get("geometry", {}).get("move")) for cid, c in champs.items()}
    front = {cid: c["role"] in ("tank", "fighter") for cid, c in champs.items()}
    names = sorted(champs)
    group = {cid: i % GROUPS for i, cid in enumerate(names)}

    # runs[rate][key] holds each player's row at that rate for their own champion (from their group's run).
    runs = {r: {} for r in GRID}
    if a.runs and os.path.exists(a.runs):
        cached = json.load(open(a.runs))
        runs = {float(r): {tuple(json.loads(k)): v for k, v in rows.items()} for r, rows in cached.items()}
    else:
        for g in range(GROUPS):
            for r in GRID:
                print(f"group {g + 1}/{GROUPS}, rate {r}", file=sys.stderr, flush=True)
                rows = run(args, base, {cid: r for cid in names if group[cid] == g})
                for k, row in rows.items():
                    if group[row["c"]] == g:
                        runs[r][k] = row
        if a.runs:
            json.dump({str(r): {json.dumps(list(k)): v for k, v in rows.items()} for r, rows in runs.items()}, open(a.runs, "w"))
    keys_by = defaultdict(list)
    for k, row in runs[GRID[0]].items():
        if all(k in runs[r] for r in GRID):
            keys_by[row["c"]].append(k)

    def state(k):
        row = runs[GRID[0]][k]
        return {"mobility": sum(mobility.get(f, 0) for f in row["foes"]),
                "frontline": sum(1 for f in row["foes"] if front.get(f)),
                "stage": min(len(row["items"]), 6)}
    states = {k: state(k) for ks in keys_by.values() for k in ks}
    cuts = {f: st.median(s[f] for s in states.values()) for f in ("mobility", "frontline", "stage")}

    rng = random.Random(7)
    out = {}
    for cid, keys in sorted(keys_by.items()):
        n = len(keys)
        real = st.mean(runs[GRID[0]][k]["real"] for k in keys)
        gaps = {r: round(100 * (s - real), 1) for r, s in zip(GRID, curve(keys, runs))}
        entry = {"players": n, "current_rate": now[cid], "gap_points_by_rate": gaps}
        if n < MIN_N:
            continue
        if n < MIN_PLAYERS:
            entry["verdict"] = "thin"
            out[cid] = entry
            continue
        r = fit(keys, runs)
        if r is None:
            entry["verdict"] = "kit: rate can't close the gap (" + ("too high" if gaps[GRID[0]] > 0 else "too low") + " at every rate)"
            out[cid] = entry
            continue
        p_new, p_real = phys(keys, runs, r)
        p_now, _ = phys(keys, runs, now[cid])
        entry.update({"fitted_rate": round(r, 2), "physical_real": round(p_real, 3), "physical_sim_now": round(p_now, 3),
                      "physical_sim_fitted": round(p_new, 3)})
        g_now = interp(GRID, curve(keys, runs), now[cid]) - real
        if abs(p_new - p_real) > abs(p_now - p_real) + PHYS_TOL:
            entry["verdict"] = "kit: physical share moves away from real at the fitted rate"
        elif r < MIN_RATE:
            entry["verdict"] = "kit: the fitted rate is under " + str(MIN_RATE)
        elif abs(g_now) < 2 * NOISE_SD / 100 / math.sqrt(n):
            entry["verdict"] = "keep: the gap at the current rate is within noise"
        else:
            entry["verdict"] = "fit"
        # Match state: the fit within each half of the champion's games.
        splits = {}
        for f, cut in cuts.items():
            lo = [k for k in keys if states[k][f] <= cut]
            hi = [k for k in keys if states[k][f] > cut]
            if len(lo) < SPLIT_MIN or len(hi) < SPLIT_MIN:
                continue
            rl, rh = fit(lo, runs), fit(hi, runs)
            if rl is None or rh is None:
                splits[f] = {"low_players": len(lo), "high_players": len(hi), "low_rate": rl, "high_rate": rh, "supported": False}
                continue
            diffs = []
            for _ in range(BOOT):
                bl = [rng.choice(lo) for _ in lo]
                bh = [rng.choice(hi) for _ in hi]
                x, y = fit(bl, runs), fit(bh, runs)
                if x is not None and y is not None:
                    diffs.append(y - x)
            diffs.sort()
            lo90 = diffs[int(0.05 * len(diffs))] if diffs else None
            hi90 = diffs[int(0.95 * len(diffs)) - 1] if diffs else None
            splits[f] = {"cut": cut, "low_players": len(lo), "high_players": len(hi), "low_rate": round(rl, 2),
                         "high_rate": round(rh, 2), "diff_90": [round(lo90, 2), round(hi90, 2)] if diffs else None,
                         "supported": bool(diffs) and len(diffs) >= 0.8 * BOOT and (lo90 > 0 or hi90 < 0)}
        entry["match_state"] = splits
        out[cid] = entry

    if a.split_half:
        split_half(out, keys_by, runs, champs, rules, now)
    report = {"grid": GRID, "groups": GROUPS, "min_players": MIN_PLAYERS, "split_min": SPLIT_MIN, "state_cuts": cuts,
              "note": "gap = simulated minus real share of team damage, points; aggregates only", "champions": out}
    fits = [c for c, e in out.items() if e["verdict"] == "fit"]
    print(f"{len(out)} champions: {len(fits)} fitted, "
          f"{sum(1 for e in out.values() if e['verdict'].startswith('kit'))} kit, {sum(1 for e in out.values() if e['verdict'] == 'thin')} thin")
    for c in sorted(out, key=lambda c: -abs(out[c]["gap_points_by_rate"].get(min(GRID, key=lambda r: abs(r - out[c]["current_rate"])), 0))):
        e = out[c]
        sp = [f"{f} {s['low_rate']}->{s['high_rate']}" for f, s in e.get("match_state", {}).items() if s.get("supported")]
        print(f"{c:14} n={e['players']:4} now {e['current_rate']:.2f} fit {e.get('fitted_rate', '-')!s:5} {e['verdict'][:40]:40} "
              f"{('rate ' + str(e['rate']) + (' kept' if e['split_half']['kept'] else ' class')) if 'split_half' in e else ''} {' '.join(sp)}")
    if a.out:
        json.dump(report, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
