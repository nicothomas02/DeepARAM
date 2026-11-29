#!/usr/bin/env python3
"""Debonair: which starts make sense with 1,400 + 200/350/500/700 gold (simulated, estimated).

Each champion's start options: multisets of up to 4 starter/component items (at most one Guardian item, one
Hydra-group item) built from its card start, its listed rich starts, the parts of its card path's first two
Legendaries and plain stat parts. Every option fights early teams (level 4, Q2 W1 E1 kits from early_kits.py,
no ult) of five enemies drawn by Mayhem pick weight, each holding its own card start. Score = damage dealt per
life (fights run until you die, so it counts toughness too). For each budget the best option is compared with
the card start and with the current extra-gold rule (card start + the first item's biggest parts that fit).

    OVERLAY=overlay.json python3 research/headliners/debonair_starts.py EARLY_DIR OUT_DIR [champ,champ,...] > summary.json
"""
import itertools, json, os, sys
from concurrent.futures import ThreadPoolExecutor
import sim_common as C

BUDGETS = [1400, 1600, 1750, 1900, 2100]
BASICS = ["long_sword", "amp_tome", "ruby_crystal", "cloth_armor", "null_magic_mantle", "dagger"]
GUARDIANS = ["guardians_blade", "guardians_hammer", "guardians_orb", "guardians_horn"]
TRIALS = int(os.environ.get("TRIALS", 1500))
SCREEN = int(os.environ.get("SCREEN", 250))
FINAL = 8


def legendaries(ov):
    out = []
    for x in ov["items"] + ov.get("full", []):
        k = C.sim_key(x)
        if k and C.ITEMS[k]["slot"] == "legendary":
            out.append(k)
    return out


def options(cands):
    cost = lambda c: sum(C.ITEMS[k]["cost"] for k in c)
    seen = set()
    for n in range(1, 5):
        for combo in itertools.combinations_with_replacement(sorted(cands), n):
            if sum(k in GUARDIANS for k in combo) > 1 or sum(C.ITEMS[k].get("group") == "hydra" for k in combo) > 1:
                continue
            if any(combo.count(k) > 1 and C.ITEMS[k]["cost"] > 450 for k in combo):
                continue
            c = cost(combo)
            if 1050 < c <= max(BUDGETS) and combo not in seen:
                seen.add(combo)
                yield combo, c


def gold_fill(start, path1, budget):
    """The current rule: keep the card start, add path1's parts biggest first while they fit."""
    out, left = list(start), budget - sum(C.ITEMS[k]["cost"] for k in start)
    for k in sorted(C.recipe(path1, 1), key=lambda k: -C.ITEMS[k]["cost"]):
        if C.ITEMS[k]["cost"] <= left and k not in out:
            out.append(k); left -= C.ITEMS[k]["cost"]
    for k in sorted(C.recipe(path1, 2), key=lambda k: -C.ITEMS[k]["cost"]):  # then smaller parts
        if C.ITEMS[k]["cost"] <= left:
            out.append(k); left -= C.ITEMS[k]["cost"]
    return tuple(sorted(out))


def champion(args):
    name, ov, early, nteams, outdir = args
    done = os.path.join(outdir, name + ".json")
    if os.path.exists(done):
        return name, json.load(open(done))
    teams = C.early_teams(C.overlay(), n=nteams, exclude=name)
    start = tuple(sorted(k for k in (C.sim_key(x) for x in ov["start"]) if k))
    legs = legendaries(ov)
    p1, p2 = (legs + [None, None])[:2]
    path_parts = set((C.recipe(p1) if p1 else []) + (C.recipe(p2) if p2 else []))
    rich = {k for r in ov.get("richStarts", []) for k in (C.sim_key(x) for x in r["start"]) if k}
    cands = set(start) | rich | path_parts | set(GUARDIANS) | set(BASICS)
    cands = {k for k in cands if C.ITEMS[k]["slot"] in ("component", "starter") and C.ITEMS[k]["cost"] <= 1300}
    path_share = lambda c: sum(C.ITEMS[k]["cost"] for k in c if k in path_parts or k in start) / sum(C.ITEMS[k]["cost"] for k in c)
    # Plain stat parts only of the champion's damage type (its card path's first item), plus the defensive ones.
    ap = C.ITEMS[p1]["stats"].get("ap", 0) > C.ITEMS[p1]["stats"].get("ad", 0) if p1 else False
    off = {"amp_tome"} if ap else {"long_sword", "dagger"}
    cands -= (set(BASICS) - off - {"ruby_crystal", "cloth_armor", "null_magic_mantle"}) - set(start) - rich - path_parts
    opts = dict(options(cands))
    opts.setdefault(start, sum(C.ITEMS[k]["cost"] for k in start))
    fills = {b: gold_fill(start, p1, b) for b in BUDGETS[1:]} if p1 else {}
    for f in fills.values():
        opts.setdefault(f, sum(C.ITEMS[k]["cost"] for k in f))
    # Stage 1: every option, a quick screen against the first team. Stage 2: the best per budget, the card start
    # and the rule's fills again with full trials against every team.
    quick = {c: C.run(name, c, level=4, team=teams[0], trials=SCREEN, game_data=early)["damage_per_fight"] for c in opts}
    keep = {start, *fills.values()}
    for b in BUDGETS:
        fit = [c for c in opts if opts[c] <= b]
        keep |= set(sorted(fit, key=lambda c: -quick[c])[:FINAL])
        onp = [c for c in fit if path_share(c) >= 0.7]
        keep |= set(sorted(onp, key=lambda c: -quick[c])[:4])
    res = {}
    for combo in keep:
        cost = opts[combo]
        s = [C.run(name, combo, level=4, team=t, trials=TRIALS, game_data=early) for t in teams]
        res[combo] = {"cost": cost, "dmg": sum(x["damage_per_fight"] for x in s) / len(s),
                      "dps": sum(x["mean_dps"] for x in s) / len(s), "alive": sum(x["time_alive"] for x in s) / len(s),
                      "path": path_share(combo)}
    base = res[start]["dmg"]
    out = {"start": start, "path": [p1, p2], "options": len(opts), "budgets": {}}
    for b in BUDGETS:
        fit = {c: v for c, v in res.items() if v["cost"] <= b}
        best = max(fit, key=lambda c: fit[c]["dmg"])
        # best option that keeps >= 70% of its gold in the card path's parts (no selling later)
        onpath = [c for c in fit if fit[c]["path"] >= 0.7]
        bp = max(onpath, key=lambda c: fit[c]["dmg"]) if onpath else None
        row = {"best": best, "best_gain": round(fit[best]["dmg"] / base - 1, 3), "best_path_share": round(fit[best]["path"], 2),
               "best_onpath": bp, "onpath_gain": round(fit[bp]["dmg"] / base - 1, 3) if bp else None}
        if b in fills:
            row["rule"] = fills[b]; row["rule_gain"] = round(res[fills[b]]["dmg"] / base - 1, 3)
        top = sorted(fit, key=lambda c: -fit[c]["dmg"])[:5]
        row["top5"] = [(c, fit[c]["cost"], round(fit[c]["dmg"] / base - 1, 3)) for c in top]
        out["budgets"][b] = row
    out["base_damage_per_life"] = round(base)
    out["teams"] = teams
    json.dump(out, open(done, "w"), indent=1, default=list)
    return name, out


def main():
    early, outdir = sys.argv[1], sys.argv[2]
    os.makedirs(outdir, exist_ok=True)
    ov = C.overlay()
    names = sys.argv[3].split(",") if len(sys.argv) > 3 else sorted(ov)
    jobs = [(n, ov[n], early, int(os.environ.get("TEAMS", 2)), outdir) for n in names if n in ov]
    out = {}
    with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        for name, r in ex.map(champion, jobs):
            out[name] = r
            print(name, r["options"], {b: (v["best"], v["best_gain"], v.get("rule_gain")) for b, v in r["budgets"].items()}, file=sys.stderr, flush=True)
    json.dump({"trials": TRIALS, "screen": SCREEN, "champions": out}, sys.stdout, indent=1, default=list)


if __name__ == "__main__":
    main()
