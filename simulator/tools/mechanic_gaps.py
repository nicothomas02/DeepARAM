#!/usr/bin/env python3
"""Missing-mechanic finder (Nico 2026-12-11: "meant for simulator to adapt to mechanics based on games that it might
not have accounted for").

Replays every archived Mayhem game as a five-against-five fight with all ten players' real items and augments
(archive_check.replay) and compares each player's real post-game stat sheet with the simulated one, as shares of
their team (a game is longer than a fight, so only shares compare):
  damage    damage to champions          magic / true   share of the player's own damage that is magic / true
  taken     damage taken                 mitigated      damage self-mitigated
  healing   healing done (real totalHeal counts heals on allies too; the sim side adds its ally heals and shields)
  cc        time crowd-controlling others  deaths        deaths (sim: chance to die in the fight)
For each player and stat, residual = real share - simulated share (points). A mechanic the simulator misses shows up
as a residual that keeps the same sign for everything that has it, so residuals are grouped by:
  champion                             mean residual of its players (a kit gap);
  build:<style>                        2+ items of one kind (on-hit, lethality...), against the same champion;
  item / augment                       mean residual of holders against other players of the same champion;
  fx:<effect>                          the same over every item and augment carrying that simulator effect key
                                       (a whole mechanic: on-hit, burn, spellblade, shields...).
A suspect needs 12+ players (fx tags: 2+ items or augments, 4+ champions), |effect| / SE >= 3 with the SE from
resampling games, and the same sign in both halves of the games (odd vs even). The list marks what is NEW against
the last run's file. It never changes the simulator: each suspect is a lead for a thread to model, and a fix still
has to pass the held-out gate.

    python3 simulator/tools/mechanic_gaps.py ARCHIVE_GAMES_DIR --out gaps.json --md gaps.md [--previous old.json]
        [--trials 60] [--set k=v]

The archive is private. This writes only aggregates (features with 12+ players), never a game, player or build.
"""
import argparse
import datetime
import glob
import gzip
import json
import math
import os
import sys
import tempfile
from collections import defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from archive_check import replay  # noqa: E402
from real_builds import load  # noqa: E402

MIN_N, MIN_CHAMPS, MIN_SOURCES, Z, BOOT = 12, 4, 2, 3.0, 300
STATS = ("damage", "magic", "true", "taken", "mitigated", "healing", "cc", "deaths")
SPELLS = {1: "Cleanse", 3: "Exhaust", 4: "Flash", 6: "Ghost", 7: "Heal", 13: "Clarity", 14: "Ignite", 21: "Barrier",
          32: "Mark", 2201: "Flee", 2202: "Flash"}
PLAIN = {"damage": "damage to champions", "magic": "magic share of own damage", "true": "true share of own damage",
         "taken": "damage taken", "mitigated": "damage mitigated", "healing": "healing", "cc": "crowd control time",
         "deaths": "deaths"}


def read_games(folder, min_seconds=600):
    """Mayhem games (KIWI) of 10+ minutes from the owner archive's client records."""
    games = []
    for path in sorted(glob.glob(os.path.join(folder, "*.json.gz"))):
        try:
            g = json.load(gzip.open(path, "rt", encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if g.get("gameMode") != "KIWI" or (g.get("gameDuration") or 0) < min_seconds or len(g.get("participants") or []) != 10:
            continue
        games.append(g)
    return games


def to_exports(games):
    """archive_check's input shape (players with final items, damage by type) and the real stat sheets."""
    players, damage, real = [], [], {}
    for g in games:
        gid = str(g["gameId"])
        patch = ".".join(str(g.get("gameVersion", "")).split(".")[:2])
        for p in g["participants"]:
            s = p.get("stats") or {}
            cid = p["championId"]
            players.append({"game": gid, "patch": patch, "champion_id": cid, "side": p["teamId"], "win": bool(s.get("win")),
                            "augments": [s[f"playerAugment{i}"] for i in range(1, 7) if s.get(f"playerAugment{i}")],
                            "items_in_order": [s[f"item{i}"] for i in range(6) if s.get(f"item{i}")]})
            damage.append({"game": gid, "champion_id": cid, "physical": s.get("physicalDamageDealtToChampions") or 0,
                           "magic": s.get("magicDamageDealtToChampions") or 0, "true": s.get("trueDamageDealtToChampions") or 0})
            real[(gid, cid)] = {"side": p["teamId"], "taken": s.get("totalDamageTaken") or 0,
                                "mitigated": s.get("damageSelfMitigated") or 0, "healing": s.get("totalHeal") or 0,
                                "cc": s.get("timeCCingOthers") or 0, "deaths": s.get("deaths") or 0,
                                "augs": [s[f"playerAugment{i}"] for i in range(1, 7) if s.get(f"playerAugment{i}")],
                                "spells": [x for x in (p.get("spell1Id"), p.get("spell2Id")) if x]}
    return players, damage, real


def shares(rows, real):
    """Per player: real and simulated team shares of each stat (points), keyed like the replay rows."""
    team = defaultdict(list)
    for r in rows:
        k = r["key"]
        if k in real:
            team[(k[0], real[k]["side"])].append(r)
    out = []
    for members in team.values():
        if len(members) != 5:
            continue
        sim_vals = {"taken": [m.get("taken") or 0 for m in members], "mitigated": [m.get("mit") or 0 for m in members],
                    "healing": [(m.get("heal") or 0) + (m.get("heal_allies") or 0) for m in members],
                    # The game's crowd control score (timeCCingOthers: slows 1/6 per second) once the sim reports
                    # cc_score (PR #1240); raw CC seconds before that, which over-count slows (Rylai's).
                    "cc": [m.get("cc_all") or 0 for m in members],
                    "deaths": [1 - (m.get("team_survival") if m.get("team_survival") is not None else 1) for m in members]}
        real_vals = {k: [real[m["key"]][k] for m in members] for k in sim_vals}
        for i, m in enumerate(members):
            res = {"damage": 100 * (m["real"] - m["sim"])}
            if m.get("st"):
                res["magic"] = 100 * (m["rt"][1] - m["st"][1])
                res["true"] = 100 * (m["rt"][2] - m["st"][2])
            for k in sim_vals:
                rs, ss = sum(real_vals[k]), sum(sim_vals[k])
                if rs > 0 and ss > 0:
                    res[k] = 100 * (real_vals[k][i] / rs - sim_vals[k][i] / ss)
            out.append({"key": m["key"], "c": m["c"], "items": m["items"], "res": res})
    return out


def features(p, champ_info, items_data, aug_data, aug_by_id, real):
    """(feature, kind) pairs for one player. kind: 'kit' (raw residual) or 'held' (against the same champion)."""
    f = [(f"champion:{p['c']}", "kit")]
    # No champion-class groups (Nico 2026-12-11: builds, items and augments change how a champion plays, so a class
    # says little). Build styles instead: an item role (on-hit, lethality, enchanter...) on 2+ of the player's
    # items, judged against other players of the same champion.
    roles = defaultdict(int)
    for k in p["items"]:
        for r in items_data.get(k, {}).get("roles") or []:
            roles[r] += 1
    f += [(f"build:{r}", "held") for r, n in roles.items() if n >= 2]
    for sp in real[p["key"]].get("spells") or []:  # summoner spells: the simulator models Mark only
        f.append((f"spell:{SPELLS.get(sp, sp)}", "held"))
    fx = set()
    for k in p["items"]:
        f.append((f"item:{k}", "held"))
        fx |= {(e, f"item:{k}") for e in (items_data.get(k, {}).get("effects") or {})}
    held = []
    for a in real[p["key"]]["augs"]:
        ak = aug_by_id.get(a)
        if ak:
            held.append(ak)
            f.append((f"augment:{ak}", "held"))
            fx |= {(e, f"augment:{ak}") for e in (aug_data.get(ak, {}).get("effects") or {})}
    # Augment pairs (Nico 2026-12-11, synergies such as Vulnerability + Big Shot): what the two together miss beyond
    # what each misses alone, against other players of the same champion.
    held = sorted(set(held))
    f += [(f"pair:{a}+{b}", "pair") for i, a in enumerate(held) for b in held[i + 1:]]
    return f, fx


def analyse(players, champ_info, items_data, aug_data, aug_by_id, real, seed=1):
    games = sorted({p["key"][0] for p in players})
    gi = {g: i for i, g in enumerate(games)}
    half = np.array([i % 2 for i in range(len(games))])
    rng = np.random.default_rng(seed)
    W = rng.multinomial(len(games), [1 / len(games)] * len(games), size=BOOT).astype(float)
    feats, fx_src, fx_champs, f_champs = [], defaultdict(set), defaultdict(set), defaultdict(set)
    for p in players:
        fl, fx = features(p, champ_info, items_data, aug_data, aug_by_id, real)
        for name, _ in fl:
            f_champs[name].add(p["c"])
        for e, src in fx:
            fx_src[f"fx:{e}"].add(src)
            fx_champs[f"fx:{e}"].add(p["c"])
        feats.append(fl + [(f"fx:{e}", "held") for e in {e for e, _ in fx}])
    out, base = {}, {}
    for stat in STATS:
        vals = [p["res"].get(stat) for p in players]
        have = [v for v in vals if v is not None]
        # The stat's miss over every player (e.g. true damage: summoner spells aren't simulated) is reported once as a
        # baseline; groups are judged against it, so a global offset doesn't flag every class.
        base[stat] = round(sum(have) / len(have), 2) if have else 0.0
        vals = [None if v is None else v - base[stat] for v in vals]
        by_c = defaultdict(list)
        for p, v in zip(players, vals):
            if v is not None:
                by_c[p["c"]].append(v)
        cmean = {c: sum(v) / len(v) for c, v in by_c.items() if len(v) >= 3}
        # Each augment's own miss (vs the same champion), so a pair is judged on what it misses beyond its two parts.
        single_s, single_n = defaultdict(float), defaultdict(int)
        for p, v, fl in zip(players, vals, feats):
            if v is None or p["c"] not in cmean:
                continue
            for name, kind in fl:
                if name.startswith("augment:"):
                    single_s[name] += v - cmean[p["c"]]
                    single_n[name] += 1
        single = {k: single_s[k] / single_n[k] for k in single_s}
        S = defaultdict(lambda: np.zeros(len(games)))
        N = defaultdict(lambda: np.zeros(len(games)))
        for p, v, fl in zip(players, vals, feats):
            if v is None:
                continue
            g = gi[p["key"][0]]
            for name, kind in fl:
                if kind in ("held", "pair"):
                    if p["c"] not in cmean:
                        continue
                    x = v - cmean[p["c"]]
                    if kind == "pair":
                        a, b = name.split(":", 1)[1].split("+")
                        x -= single.get(f"augment:{a}", 0.0) + single.get(f"augment:{b}", 0.0)
                else:
                    x = v
                S[name][g] += x
                N[name][g] += 1
        rows = []
        for name in S:
            n = int(N[name].sum())
            champs = len(fx_champs[name]) if name.startswith("fx:") else len(f_champs[name])
            if n < MIN_N or (name.startswith("fx:") and (len(fx_src[name]) < MIN_SOURCES or champs < MIN_CHAMPS)):
                continue
            eff = S[name].sum() / n
            bn = W @ N[name]
            ok = bn > 0
            boot = (W @ S[name])[ok] / bn[ok]
            se = float(np.std(boot)) if len(boot) > 10 else float("inf")
            hs = []
            for h in (0, 1):
                m = half == h
                hn = N[name][m].sum()
                hs.append(float(S[name][m].sum() / hn) if hn else 0.0)
            z = eff / se if se > 0 else 0.0
            rows.append({"feature": name, "players": n, "champions": champs, "effect": round(eff, 2), "se": round(se, 2),
                         "z": round(z, 1), "halves": [round(h, 2) for h in hs],
                         "sources": len(fx_src[name]) if name.startswith("fx:") else None})
        sus = [r for r in rows if abs(r["z"]) >= Z and r["halves"][0] * r["halves"][1] > 0 and r["halves"][0] * r["effect"] > 0]
        sus.sort(key=lambda r: -abs(r["z"]))
        out[stat] = sus
    return out, base, len(games)


def describe(stat, r):
    who = r["feature"].split(":", 1)
    kind = {"spell": "players taking ", "champion": "", "build": "builds with 2+ items of kind ", "item": "holders of ", "augment": "holders of ",
            "fx": "every item/augment with sim effect ",
            "pair": "holders of both "}[who[0]]
    side = "more" if r["effect"] > 0 else "less"
    vs = " than the sim gives them (vs other players of the same champions)" if who[0] in ("item", "augment", "fx", "spell", "build") else (
        " than the sim gives them beyond each augment alone (vs the same champions)" if who[0] == "pair" else "")
    vs = vs or " than the sim gives them"
    return (f"{kind}{who[1]}: real {PLAIN[stat]} share {abs(r['effect']):.1f} pts {side}{vs}; "
            f"{r['players']} players, {r['champions']} champions, z {r['z']}, halves {r['halves'][0]:+.1f}/{r['halves'][1]:+.1f}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("games_dir")
    ap.add_argument("--out", required=True)
    ap.add_argument("--md")
    ap.add_argument("--previous", help="last run's --out file: suspects not in it are marked NEW")
    ap.add_argument("--trials", default="60")
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--top", type=int, default=8, help="suspects per section in the report")
    a = ap.parse_args()

    games = read_games(a.games_dir)
    players, damage, real = to_exports(games)
    tmp = tempfile.mkdtemp(prefix="mechanic-gaps-")
    pp, dp = os.path.join(tmp, "players.json"), os.path.join(tmp, "damage.json")
    json.dump(players, open(pp, "w"))
    json.dump(damage, open(dp, "w"))
    extra = [x for s in a.set for x in ("--set", s)]
    rows, replayed, errors, _ = replay(pp, dp, trials=a.trials, extra=extra, seed=lambda g: int(g) % 1000003)
    for f in (pp, dp):
        os.remove(f)
    os.rmdir(tmp)

    _, aug_by_id = load()
    items_data = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    aug_data = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
    champ_info = {c["id"]: c for c in json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]}
    ps = shares(rows, real)
    found, base, ngames = analyse(ps, champ_info, items_data, aug_data, aug_by_id, real)

    prev = set()
    if a.previous and os.path.exists(a.previous):
        old = json.load(open(a.previous))
        prev = {(s, r["feature"]) for s, rs in old.get("suspects", {}).items() for r in rs}
    flat = [(s, r) for s, rs in found.items() for r in rs]
    for s, r in flat:
        r["new"] = (s, r["feature"]) not in prev
    res = {"date": datetime.date.today().isoformat(), "games": ngames, "players": len(ps), "replay_errors": errors,
           "baseline": base,
           "rule": f"{MIN_N}+ players, |z| >= {Z} (games resampled), same sign in both halves", "suspects": found}
    with open(a.out, "w") as f:
        json.dump(res, f, indent=1)
        f.write("\n")
    if a.md:
        lines = [f"## Suspected missing mechanics ({res['date']})", "",
                 f"{ngames} archived games replayed, {len(ps)} players. A suspect is a stat the simulator misses the same "
                 "way for everything that shares a champion, item, augment or effect, in both halves of the games. "
                 "Leads to model, not changes: each fix still has to pass the held-out gate.", "",
                 "Whole-archive misses (real minus sim, points of team share; groups below are judged against these): "
                 + ", ".join(f"{PLAIN[k]} {v:+.1f}" for k, v in base.items()), "",
                 f"**New this run: {sum(1 for _, r in flat if r['new'])}** of {len(flat)} suspects.", ""]
        sections = (("Mechanics (an effect shared by several items/augments)", ("fx",)),
                    ("Items, augments and summoner spells", ("item", "augment", "spell")),
                    ("Augment pairs (beyond each augment alone)", ("pair",)),
                    ("Champion kits", ("champion",)),
                    ("Build styles (2+ items of one kind, vs the same champion)", ("build",)))
        for title, kinds in sections:
            part = [(st_, r) for st_, r in flat if r["feature"].split(":", 1)[0] in kinds]
            part.sort(key=lambda x: (not x[1]["new"], -abs(x[1]["z"]) * min(1.0, abs(x[1]["effect"]) / 2)))
            lines += [f"### {title} ({len(part)})", ""]
            lines += [f"- {'NEW ' if r['new'] else ''}{describe(st_, r)}" for st_, r in part[:a.top]] + [""]
        with open(a.md, "w") as f:
            f.write("\n".join(lines) + "\n")
    print(f"{ngames} games, {len(ps)} players, {len(flat)} suspects ({sum(1 for _, r in flat if r['new'])} new), "
          f"{errors} replay errors")


if __name__ == "__main__":
    main()
