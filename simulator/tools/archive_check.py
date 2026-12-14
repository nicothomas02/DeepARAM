#!/usr/bin/env python3
"""Replays the archived Mayhem games (all ten players, real items and augments) as simulated
five-against-five fights and checks the simulator's damage against the real post-game damage.

    python3 simulator/tools/archive_check.py ARCHIVE_PLAYERS ARCHIVE_DAMAGE [--trials 60] [--out summary.json]
        [--set key=value ...] [--patch 16.22 ...]

ARCHIVE_PLAYERS / ARCHIVE_DAMAGE are the PC app's anonymous exports (archive-players.json:
{game, patch, champion_id, side, augments, items_in_order}; archive-damage.json: {game, champion_id,
physical, magic, true} damage to champions). They hold no names, but they are still private games,
so this tool only prints and writes AGGREGATES (overall scores, champion and item averages with 12+
players). It never writes a game, a player or a build.

Two checks:
  share  each player's share of their team's damage to champions, simulated vs real (as in
         match_check.py, which reads raw client records instead of these exports);
  type   each player's physical / magic / true split. This one does not depend on fight length,
         positioning or who focuses whom, so a large gap points straight at a parsing bug (an ability
         or item passive given the wrong damage type) rather than at the fight model.
Breakdowns: by finished items held (a stand-in for game stage, the archive has no levels), by the
enemy team's armor and magic resist from items, and per item (players holding it).

Known gap not in the simulator: summoner spells (Ignite, Mark/Dash) add real true damage.
"""
import argparse
import concurrent.futures as cf
import json
import os
import re
import shutil
import statistics as st
import subprocess
import sys
import tempfile
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from real_builds import load, spearman  # noqa: E402

MIN_N = 12
TYPES = ("physical", "magic", "true")


def with_removed_augments(extra):
    """The augments taken out of Mayhem (data/removed/augments.json) that older archived games still hold, added to
    the simulator's live augments in a scratch --game-data folder. Before 2026-12-12 the replay dropped them: 3,641
    of 12,490 archived players held one (Critical Missile 403, Vampirism 337, Executioner 296, Dropkick 252...), so
    their damage and its type were missing from every check. The live entries stay the live file's (the removed file
    keeps each augment at its last patch, so its copies of live augments go stale). The data folder is the one next
    to the rules file in `extra` (a gate's base tree) or this tree's. Returns (extra args, removed id -> name)."""
    rules = extra[extra.index("--rules") + 1] if "--rules" in extra else os.path.join(SIM, "data", "mayhem_rules.json")
    data = os.path.dirname(os.path.abspath(rules))
    removed = os.path.join(data, "removed", "augments.json")
    if "--game-data" in extra or not os.path.exists(removed):
        return extra, {}
    live = json.load(open(os.path.join(data, "augments.json"), encoding="utf-8"))
    ids = {v["id"] for v in live["augments"].values()}
    old = {k: v for k, v in json.load(open(removed, encoding="utf-8"))["augments"].items() if k not in live["augments"] and v["id"] not in ids}
    live["augments"].update(old)
    # The scratch folder sits inside the data folder, not the system temp folder, and is passed relative to the
    # simulator folder (replay() runs the sim there) when it is under it. The XPS runner has no C++ compiler and runs
    # the committed WASM build through Node (sim_wasm.mjs), which sees only the copy of simulator/data mounted into its
    # virtual file system: a system temp path doesn't exist there ("cannot open ...Temp/replay-augs-X/champions.json",
    # 2026-12-12, every game failed). replay() removes the folder when done.
    d = tempfile.mkdtemp(prefix=".replay-augs-", dir=data)
    with open(os.path.join(d, "augments.json"), "w", encoding="utf-8") as f:
        json.dump(live, f)
    rel = os.path.relpath(d, SIM) if os.path.abspath(d).startswith(os.path.abspath(SIM) + os.sep) else d
    return extra + ["--game-data", rel.replace(os.sep, "/")], {v["id"]: k for k, v in old.items()}


def replay(players_path, damage_path, trials="60", extra=(), patches=(), sim=None, upto=None, augs_upto=None, seed=7):
    """Simulates every archived game and returns (rows, games replayed, errors): one row per player with
    the real and simulated team share, damage-type splits, damage by source, the enemy team's champions
    and resists, and the finished items held. Rows are private game data: aggregate them, never print them.
    upto: only each player's first `upto` finished items in the order bought (an earlier stage of the game);
    augs_upto: only their first `augs_upto` augments.
    seed: the simulator seed for every game, or a function of the game id (tools/gate.py gives each game its own, so
    the simulator's random draws are independent across games and resampling games covers their noise)."""
    sim = sim or os.path.join(SIM, "mayhem_sim")
    given = list(extra)
    extra, removed_ids = with_removed_augments(given)
    try:
        return _replay(players_path, damage_path, trials, extra, removed_ids, patches, sim, upto, augs_upto, seed)
    finally:
        if len(extra) > len(given):  # the scratch --game-data folder with_removed_augments made
            shutil.rmtree(os.path.join(SIM, extra[-1]), ignore_errors=True)


def _replay(players_path, damage_path, trials, extra, removed_ids, patches, sim, upto, augs_upto, seed):
    by_id, aug_by_id = load()
    aug_by_id.update(removed_ids)
    items_data = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    champs = {c["champion_id"]: c["id"] for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}

    dmg = {(r["game"], r["champion_id"]): r for r in json.load(open(damage_path))}
    games = defaultdict(list)
    for p in json.load(open(players_path)):
        if patches and p["patch"] not in patches:
            continue
        if "items_in_order" in p and (p["game"], p["champion_id"]) in dmg:
            games[p["game"]].append(p)

    def spec(p):
        # Newest first: an earlier item of the same limit group (two hydras, two last-whispers) or
        # beyond the sixth was sold, since the archive lists buys, not the final inventory.
        items, groups = [], set()

        def limits(k):
            return set(items_data[k].get("groups") or []) | {k}
        if upto is not None:
            for i in p["items_in_order"]:
                k = by_id.get(i)
                if k and not (limits(k) & groups) and len(items) < upto:
                    items.append(k)
                    groups |= limits(k)
            augs = [aug_by_id[a] for a in p["augments"][:augs_upto] if a in aug_by_id]
            return champs.get(p["champion_id"]), items, augs
        for i in reversed(p["items_in_order"]):
            k = by_id.get(i)
            if k and not (limits(k) & groups) and len(items) < 6:
                items.insert(0, k)
                groups |= limits(k)
        augs = [aug_by_id[a] for a in p["augments"] if a in aug_by_id]
        return champs.get(p["champion_id"]), items, augs

    def fmt(c, items, augs):
        return c + (":items=" + "+".join(items) if items else "") + (":augs=" + "+".join(augs) if augs else "")

    def resists(specs):
        a = m = 0.0
        for _, items, _ in specs:
            for k in items:
                s = items_data[k].get("stats", {})
                a += s.get("armor", 0)
                m += s.get("mr", 0)
        return a / 5, m / 5

    errs = defaultdict(int)

    def run(players):
        sides = defaultdict(list)
        for p in players:
            sides[p["side"]].append(p)
        if len(sides) != 2 or any(len(v) != 5 for v in sides.values()):
            return None
        a, b = list(sides.values())
        sa, sb = [spec(p) for p in a], [spec(p) for p in b]
        if any(c is None for c, _, _ in sa + sb):
            return None
        me = sa[0]
        cmd = [sim, "--champ", me[0], "--json", "--trials", str(trials), "--threads", "1", "--seed", str(seed(a[0]["game"]) if callable(seed) else seed),
               "--allies", ",".join(fmt(*x) for x in sa[1:]), "--team", ",".join(fmt(*x) for x in sb)] + extra
        if me[1]:
            cmd += ["--items", ",".join(me[1])]
        if me[2]:
            cmd += ["--augs", ",".join(me[2])]
        r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM)
        try:
            d = json.loads(r.stdout)
        except ValueError:
            err = (r.stderr.strip().splitlines() or ["no output"])[0]
            errs[re.sub(r"'[^']*'", "'X'", err)[:80]] += 1
            return "error"
        rows = []
        for real, simmed, specs, foes in ((a, d["members"], sa, sb), (b, d["enemies"], sb, sa)):
            tot = [dmg[(p["game"], p["champion_id"])] for p in real]
            team = sum(t["physical"] + t["magic"] + t["true"] for t in tot) or 1
            ear, emr = resists(foes)
            for p, t, m, (c, items, _) in zip(real, tot, simmed, specs):
                own = t["physical"] + t["magic"] + t["true"]
                if own <= 0:
                    continue
                st_ = m["summary"].get("share_by_type")
                rows.append({"c": c, "items": items, "real": own / team, "sim": m["share"], "foes": [f[0] for f in foes], "key": (p["game"], p["champion_id"]),
                             "won": p.get("win"), "team_win_sim": d.get("win_rate") if real is a else 1 - d.get("win_rate", 0.5), "fight_length": d.get("fight_length"),
                             "rt": [t[k] / own for k in TYPES], "st": [st_[k] for k in TYPES] if st_ else None,
                             "armor": ear, "mr": emr, "src": m["summary"].get("share_by_source", {}),
                             "survival": m["summary"].get("survival_rate"), "team_survival": m.get("survival"), "team_alive": m.get("time_alive"),
                             "dps": m["summary"].get("mean_dps"), "taken": m["summary"].get("damage_taken"), "cc": m["summary"].get("cc_hard_seconds"),
                             "hso": m["summary"].get("heal_shield_out"), "alive": m["summary"].get("time_alive"),
                             "heal": m["summary"].get("healing"), "heal_allies": m["summary"].get("heal_shield_allies"),
                             "mit": m["summary"].get("damage_mitigated"), "cc_all": m["summary"].get("cc_score", m["summary"].get("cc_seconds"))})
        return rows

    with cf.ThreadPoolExecutor(os.cpu_count()) as ex:
        results = list(ex.map(run, games.values()))
    errors = sum(1 for r in results if r == "error")
    rows = [x for r in results if r and r != "error" for x in r]
    replayed = sum(1 for r in results if r and r != "error")
    return rows, replayed, errors, dict(errs)



def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("players")
    ap.add_argument("damage")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--out")
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--patch", action="append", default=[], help="only games on these patches")
    ap.add_argument("--rules", help="rules file for the simulator (model keys can't go through --set)")
    ap.add_argument("--sim", default=os.path.join(SIM, "mayhem_sim"))
    ap.add_argument("--top", type=int, default=15)
    args = ap.parse_args()

    extra = [x for s in args.set for x in ("--set", s)] + (["--rules", args.rules] if args.rules else [])
    rows, replayed, errors, errs = replay(args.players, args.damage, args.trials, extra, args.patch, args.sim)
    if not rows:
        sys.exit("no games could be replayed")
    def share_stats(rs):
        return {"n": len(rs), "mean_gap_points": round(100 * st.mean(r["sim"] - r["real"] for r in rs), 2),
                "mae_points": round(100 * st.mean(abs(r["sim"] - r["real"]) for r in rs), 2)}

    def type_stats(rs):
        rs = [r for r in rs if r["st"]]
        if not rs:
            return {}
        out = {"n": len(rs)}
        for i, k in enumerate(TYPES):
            out[k + "_real"] = round(st.mean(r["rt"][i] for r in rs), 3)
            out[k + "_sim"] = round(st.mean(r["st"][i] for r in rs), 3)
        out["attack_share_sim"] = round(st.mean(r["src"].get("Basic attacks", 0) for r in rs), 3)
        out["split_mae_points"] = round(100 * st.mean(sum(abs(r["st"][i] - r["rt"][i]) for i in range(3)) / 2 for r in rs), 2)
        return out

    def grouped(key):
        g = defaultdict(list)
        for r in rows:
            for k in key(r):
                g[k].append(r)
        return {k: v for k, v in g.items() if len(v) >= MIN_N}

    by_champ = grouped(lambda r: [r["c"]])
    champ_share = {c: (st.mean(r["sim"] for r in v), st.mean(r["real"] for r in v), len(v)) for c, v in by_champ.items()}
    champ_type = {c: type_stats(v) for c, v in by_champ.items()}
    # Champion type gaps: points of the champion's damage given to the wrong type (half the L1 gap of the mean splits).
    def tgap(t):
        return round(50 * sum(abs(t[k + "_sim"] - t[k + "_real"]) for k in TYPES), 1)
    stage = grouped(lambda r: [str(min(len(r["items"]), 6))])
    def bucket(v, cuts):
        return next((f"<{c}" for c in cuts if v < c), f">={cuts[-1]}")
    armor = grouped(lambda r: [bucket(r["armor"], (20, 35, 50))])
    mr = grouped(lambda r: [bucket(r["mr"], (15, 25, 40))])
    per_item = grouped(lambda r: set(r["items"]))
    real_all = [r["real"] for r in rows]
    sim_all = [r["sim"] for r in rows]
    summary = {
        "games": replayed, "errors": errors, "players": len(rows),
        "trials": int(args.trials), "set": args.set, "patches": args.patch or "all",
        "share": {"spearman": round(spearman(sim_all, real_all), 3),
                  "mae_points": round(100 * st.mean(abs(s - r) for r, s in zip(real_all, sim_all)), 2),
                  "mae_points_everyone_20": round(100 * st.mean(abs(0.2 - r) for r in real_all), 2),
                  "champion_spearman": round(spearman([v[0] for v in champ_share.values()], [v[1] for v in champ_share.values()]), 3),
                  "champion_mae_points": round(100 * st.mean(abs(v[0] - v[1]) for v in champ_share.values()), 2)},
        "type": type_stats(rows),
        "by_items_held": {k: {**share_stats(v), **type_stats(v)} for k, v in sorted(stage.items())},
        "by_enemy_armor_from_items": {k: share_stats(v) for k, v in sorted(armor.items())},
        "by_enemy_mr_from_items": {k: share_stats(v) for k, v in sorted(mr.items())},
        "champion_share_gaps": dict(sorted(((c, {"gap_points": round(100 * (v[0] - v[1]), 1), "players": v[2]}) for c, v in champ_share.items()),
                                           key=lambda kv: -abs(kv[1]["gap_points"]))),
        "champion_type_gaps": dict(sorted(((c, {"gap_points": tgap(t), **t}) for c, t in champ_type.items() if t),
                                          key=lambda kv: -kv[1]["gap_points"])),
        "item_share_gaps": dict(sorted(((k, share_stats(v)) for k, v in per_item.items()), key=lambda kv: -abs(kv[1]["mean_gap_points"]))),
    }
    print(json.dumps({k: summary[k] for k in ("games", "errors", "players", "share", "type")}))
    if errs:
        print("errors:", dict(errs))
    print("by finished items held:", json.dumps(summary["by_items_held"]))
    print("by enemy armor:", json.dumps(summary["by_enemy_armor_from_items"]))
    print("by enemy MR:", json.dumps(summary["by_enemy_mr_from_items"]))
    print("champion share gaps (sim minus real, points):")
    for c, g in list(summary["champion_share_gaps"].items())[:args.top]:
        print(f"  {c:14s} {g['gap_points']:+5.1f} ({g['players']})")
    print("champion damage-type gaps (points of damage on the wrong type; real vs sim physical/magic/true):")
    for c, g in list(summary["champion_type_gaps"].items())[:args.top]:
        print(f"  {c:14s} {g['gap_points']:5.1f}  real {g['physical_real']:.2f}/{g['magic_real']:.2f}/{g['true_real']:.2f}"
              f"  sim {g['physical_sim']:.2f}/{g['magic_sim']:.2f}/{g['true_sim']:.2f}  ({g['n']})")
    print("item share gaps (players holding it):")
    for k, g in list(summary["item_share_gaps"].items())[:args.top]:
        print(f"  {k:22s} {g['mean_gap_points']:+5.1f} mae {g['mae_points']:.1f} ({g['n']})")
    if args.out:
        with open(args.out, "w") as f:
            json.dump(summary, f, indent=1)


if __name__ == "__main__":
    main()
