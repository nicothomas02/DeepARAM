#!/usr/bin/env python3
"""How do real Mayhem team fights play out? (Nico 2026-11-30: "Learn how Mayhem fights play out")

Reads the owner's archived lobbies (DeepARAM-PC archive/: games/ and timelines/, gzip JSON, all ten players) and
measures, from champion kills, what the simulator's fight model has to match:

  timing      when the first kill comes, how long fights last, how long the lull between fights is, how long
              all ten champions stand alive before the next fight's first kill (an upper bound on the poke phase),
              how long deaths last
  targeting   which roles die first in a fight (against how many of that role took part), whether the first
              victim is one of its team's top damage dealers, which roles' damage lands on which roles (lift over
              an even spread on the enemy team), how many enemies share each death
  dives       where in a fight assassins (and every other role) kill and die: early (opening pick, failed dive)
              or late (cleanup)
  snowball    how often the team with a fight's first kill wins the fight, the next kill's side by numbers
              advantage, winning the next fight after winning one, buildings taken after a won fight
  kill value  fight won by the side that killed first, split by who died first (top-2 damage dealer or not, role)

Kills are grouped into fights as in research/fight-sizes (a kill joins the running fight within GAP seconds and
RADIUS units). Fights without a kill are invisible, so pokes that end in a retreat are not seen. Everything is a
correlation in real games, not a cause. Writes AGGREGATES only (fight-flow.json next to this file): never a game,
a player or a build.

    python3 research/fight-flow/fight_flow.py /path/to/DeepARAM-PC/archive [--gap 12] [--radius 2500]
"""
import argparse
import gzip
import json
import math
import os
import statistics
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
ROLES = ["tank", "fighter", "assassin", "mage", "marksman", "support"]


def load(path):
    raw = open(path, "rb").read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    d = json.loads(raw)
    return d.get("info", d)


def roles_by_id():
    champs = json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json")))
    champs = champs.get("champions", champs)
    return {int(c["champion_id"]): c.get("role", "?") for c in (champs.values() if isinstance(champs, dict) else champs)}


HARD_CC = {"stun", "knockup", "suppress", "charm", "taunt", "fear", "sleep", "polymorph"}


def engage_flags():
    """Generic, from each champion's own kit (no champion list): an ENGAGER has a dash or blink of 500+ units on an
    ability with hard crowd control (Vi R, Malphite R, Amumu Q, Nautilus Q); a CATCHER has hard crowd control reaching
    900+ units without moving (Blitzcrank Q) and is a tank or fighter (a mage's, marksman's or enchanter's long stun is
    poke or peel, not a catch). Roots count only on a dash (Leona E); slows never count."""
    champs = json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json")))
    champs = champs.get("champions", champs)
    eng, catch = set(), set()
    for c in (champs.values() if isinstance(champs, dict) else champs):
        for ab in c.get("abilities", []):
            cc = (ab.get("cc") or {}).get("type")
            geo = ab.get("geometry") or {}
            rng = geo.get("range") or 0
            dash = geo.get("move") in ("dash", "blink") and rng >= 500
            if dash and (cc in HARD_CC or cc == "root"):
                eng.add(int(c["champion_id"]))
            elif cc in HARD_CC and rng >= 900 and c.get("role") in ("tank", "fighter"):
                catch.add(int(c["champion_id"]))
    return eng, catch


def engage_reach():
    """Continuous, from each kit: the longest reach (game units) of an ability that puts hard crowd control on an
    enemy (roots only on a dash), split into reach with a dash or blink (the caster goes in) and reach standing
    still (a hook or long stun). 0 when the kit has none."""
    champs = json.load(open(os.path.join(ROOT, "simulator", "data", "champions.json")))
    champs = champs.get("champions", champs)
    out = {}
    for c in (champs.values() if isinstance(champs, dict) else champs):
        go, stand = 0.0, 0.0
        for ab in c.get("abilities", []):
            cc = (ab.get("cc") or {}).get("type")
            geo = ab.get("geometry") or {}
            rng = float(geo.get("range") or 0)
            if geo.get("move") in ("dash", "blink") and (cc in HARD_CC or cc == "root"):
                go = max(go, rng)
            elif cc in HARD_CC:
                stand = max(stand, rng)
        out[int(c["champion_id"])] = (go, stand)
    return out


def q(xs, ps=(0.25, 0.5, 0.75)):
    xs = sorted(xs)
    if not xs:
        return {}
    out = {"n": len(xs), "mean": round(statistics.fmean(xs), 2)}
    for p in ps:
        i = min(len(xs) - 1, max(0, int(round(p * (len(xs) - 1)))))
        out[f"p{int(p * 100)}"] = round(xs[i], 2)
    return out


def rate(num, den):
    return {"rate": round(num / den, 4) if den else None, "n": den}


def group_fights(kills, team_of, gap, radius):
    fights = []
    for e in kills:
        t = e["timestamp"] / 1000.0
        pos = e.get("position") or {}
        x, y = pos.get("x"), pos.get("y")
        who = {e.get("killerId"), e.get("victimId"), *(e.get("assistingParticipantIds") or [])}
        for part in e.get("victimDamageReceived") or []:
            if part.get("type") == "OTHER" and part.get("participantId"):
                who.add(part["participantId"])
        for part in e.get("victimDamageDealt") or []:
            if part.get("participantId"):
                who.add(part["participantId"])
        who = {p for p in who if p in team_of}
        f = fights[-1] if fights else None
        near = f is not None and t - f["end"] <= gap and (
            x is None or f["x"] is None or math.hypot(x - f["x"], y - f["y"]) <= radius)
        if near:
            f["who"] |= who
            f["end"] = t
            f["kills"].append(e)
            n = len(f["kills"])
            if x is not None and f["x"] is not None:
                f["x"] += (x - f["x"]) / n
                f["y"] += (y - f["y"]) / n
        else:
            fights.append({"start": t, "end": t, "kills": [e], "who": set(who), "x": x, "y": y})
    return fights


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--gap", type=float, default=12.0)
    ap.add_argument("--radius", type=float, default=2500.0)
    ap.add_argument("--min-duration", type=float, default=600.0, help="skip remakes and very short games (s)")
    ap.add_argument("--out", default=os.path.join(HERE, "fight-flow.json"))
    a = ap.parse_args()
    role_of_champ = roles_by_id()
    engagers, catchers = engage_flags()
    reach = engage_reach()
    gdir, tdir = os.path.join(a.archive, "games"), os.path.join(a.archive, "timelines")

    queues = Counter()
    games = 0
    first_kill, fight_span, kills_per_fight, lull, all_alive = [], [], Counter(), [], []
    lull_by_min = defaultdict(list)
    fights_n = 0
    # targeting
    first_death_role, present_role = Counter(), Counter()
    first_death_rank = Counter()            # victim's damage rank in its own team (1 = top damage dealer)
    death_rank = Counter()
    death_order = defaultdict(list)         # role -> normalised order of its deaths within fights (0 first, 1 last)
    kill_order = defaultdict(list)          # killer role -> normalised order of its kills
    first_killer_role = Counter()
    killer_victim = defaultdict(Counter)    # killer role -> victim role (kill counts)
    dmg_recv = defaultdict(Counter)         # attacker role -> victim role, damage onto victims who died
    dmg_recv_base = defaultdict(Counter)    # same weight spread over the attacker's enemy team composition
    dmg_dealt = defaultdict(Counter)        # the dying champion's own damage onto each enemy role (victimDamageDealt)
    dmg_dealt_base = defaultdict(Counter)
    attackers_per_death, top_attacker_share = [], []
    assassin_victim_rank = Counter()
    # snowball and kill value
    fk_win = [0, 0]                          # fights the first-kill side won, decided fights
    fk_multi = [0, 0, 0]                     # fights of 2+ kills: first-kill side won, tied, all
    next_kill_by_adv = defaultdict(lambda: [0, 0])   # numbers advantage of side A -> [A got next kill, kills]
    # After each kill: "standing on the victim's side v standing on the other" -> [another kill followed, kills], for
    # fights where both sides had 4+ champions taking part (team fights) and for all fights (Nico 2026-12-06: fights end in
    # an ace or with one side backing off depending on the situation; the simulator's back-off is fitted to this).
    go_on_big = defaultdict(lambda: [0, 0])
    go_on_all = defaultdict(lambda: [0, 0])
    size_of_fights = Counter()  # "a v b" champions taking part, smaller side first
    # The same keyed by each whole team's champions up (five minus those still dead), unbiased by who shows in kills.
    go_on_team = defaultdict(lambda: [0, 0])
    first_kill_state = Counter()  # whole-team "victim side v other" right after a fight's first kill
    win_after_win = [0, 0]
    win_after_win_quick = [0, 0]             # next fight starts within 30 s of the last
    first_fight_game = [0, 0]
    fight_win_by_first_victim = defaultdict(lambda: [0, 0])   # key -> [killer side won fight, decided fights]
    building_after = [0, 0]
    building_delay = []
    ace_fights = [0, 0]
    eng_games = defaultdict(lambda: defaultdict(list))
    pace = defaultdict(lambda: defaultdict(list))
    start_diff = defaultdict(lambda: [0, 0])
    eng_one = defaultdict(Counter)

    # Pass 1: compact records, and how long a death keeps a champion out of the fights. The archived games carry
    # no death lengths, so a death lasts until the victim next kills or dies (assist credit and kill recaps can name
    # damage from before the death), and the time back in a fight by level is a low percentile of that.
    recs = []
    reappear_by_level = defaultdict(list)
    for f in sorted(os.listdir(tdir)):
        gp = os.path.join(gdir, f)
        if not os.path.exists(gp):
            continue
        try:
            g, t = load(gp), load(os.path.join(tdir, f))
        except (OSError, ValueError):
            continue
        parts = g.get("participants", [])
        if len(parts) != 10:
            continue
        dur = g.get("gameDuration", 0)
        dur = dur / 1000.0 if dur > 20000 else dur
        if dur < a.min_duration:
            continue
        st = {p["participantId"]: (p.get("stats") or p) for p in parts}
        team_of = {p["participantId"]: p.get("teamId") for p in parts}
        role = {p["participantId"]: role_of_champ.get(int(p.get("championId", 0)), "?") for p in parts}
        champ = {p["participantId"]: int(p.get("championId", 0)) for p in parts}
        engage = {}
        starters = {}  # champions per team whose kit can start a fight: hard CC on a 500+ dash, or reaching 900+
        for tm in set(team_of.values()):
            mine = [reach.get(champ[pid], (0.0, 0.0)) for pid in team_of if team_of[pid] == tm]
            starters[tm] = {"go_in": sum(1 for g_, s_ in mine if g_ >= 500),
                            "long_cc": sum(1 for g_, s_ in mine if g_ < 500 and s_ >= 900)}
        total_dmg = sum((st[pid].get("totalDamageDealtToChampions") or 0) for pid in team_of)
        for tm in set(team_of.values()):
            mine = [champ[pid] for pid in team_of if team_of[pid] == tm]
            engage[tm] = {"strict": any(c in engagers for c in mine),
                          "broad": any(c in engagers or c in catchers for c in mine)}
        win_team = {p.get("teamId") for p in parts if st[p["participantId"]].get("win")}
        for tm in g.get("teams", []):
            if tm.get("win") in (True, "Win"):
                win_team.add(tm.get("teamId"))
        rank = {}
        for team in set(team_of.values()):
            mates = sorted((p for p in team_of if team_of[p] == team),
                           key=lambda pid: -(st[pid].get("totalDamageDealtToChampions") or 0))
            for i, pid in enumerate(mates):
                rank[pid] = i + 1
        frames = t.get("frames", [])
        level_at = []  # per minute: pid -> level
        for fr in frames:
            pf = fr.get("participantFrames") or {}
            level_at.append({int(k): v.get("level", 0) for k, v in pf.items()})
        events = [e for fr in frames for e in fr.get("events", [])]
        kills = sorted((e for e in events if e.get("type") == "CHAMPION_KILL"), key=lambda e: e.get("timestamp", 0))
        building_team = [(e.get("timestamp", 0) / 1000.0, e.get("teamId")) for e in events if e.get("type") == "BUILDING_KILL"]
        if not kills:
            continue
        seen = defaultdict(list)  # pid -> times it killed or died (assists and damage can come from before a death)
        for e in kills:
            ts = e["timestamp"] / 1000.0
            for pid in (e.get("killerId"), e.get("victimId")):
                if pid in team_of:
                    seen[pid].append(ts)

        def level(pid, ts):
            i = min(len(level_at) - 1, int(ts // 60)) if level_at else -1
            return level_at[i].get(pid, 0) if i >= 0 else 0

        for e in kills:
            v, ts = e.get("victimId"), e["timestamp"] / 1000.0
            nxt = [x for x in seen.get(v, []) if x > ts + 5]
            if nxt and v in team_of:
                reappear_by_level[level(v, ts)].append(min(nxt) - ts)
        recs.append(dict(queue=g.get("queueId"), dur=dur, team_of=team_of, role=role, win_team=win_team, rank=rank,
                         kills=kills, building_team=building_team, level=level, engage=engage,
                         starters=starters, total_dmg=total_dmg))

    def pct(xs, p):
        xs = sorted(xs)
        return xs[min(len(xs) - 1, int(p * (len(xs) - 1)))] if xs else None

    back_after = {lv: pct(xs, 0.10) for lv, xs in reappear_by_level.items() if len(xs) >= 50}
    back_levels = sorted(back_after)

    def back_time(lv):
        if lv in back_after:
            return back_after[lv]
        near = min(back_levels, key=lambda x: abs(x - lv)) if back_levels else None
        return back_after[near] if near is not None else 30.0

    for rec in recs:
        team_of, role, win_team, rank = rec["team_of"], rec["role"], rec["win_team"], rec["rank"]
        kills, building_team, level, dur = rec["kills"], rec["building_team"], rec["level"], rec["dur"]
        queues[rec["queue"]] += 1
        games += 1
        enemy_roles = {team: Counter(role[p] for p in team_of if team_of[p] != team) for team in set(team_of.values())}
        first_kill.append(kills[0]["timestamp"] / 1000.0)
        dead_until = []  # (death time, back in the fight, pid)
        for e in kills:
            v = e.get("victimId")
            if v in team_of:
                td = e["timestamp"] / 1000.0
                dead_until.append((td, td + back_time(level(v, td)), v))

        def last_all_alive_before(ts):
            back = [b for d, b, _ in dead_until if d < ts]
            return max(back) if back else 0.0

        fights = group_fights(kills, team_of, a.gap, a.radius)
        prev = None
        for fi, fight in enumerate(fights):
            sides = Counter(team_of[p] for p in fight["who"])
            if len(sides) < 2:
                continue
            fights_n += 1
            ks = fight["kills"]
            fight_span.append(fight["end"] - fight["start"])
            kills_per_fight[min(len(ks), 6)] += 1
            if prev is not None:
                gap_s = fight["start"] - prev["end"]
                lull.append(gap_s)
                lull_by_min[min(int(fight["start"] // 300) * 5, 30)].append(gap_s)
            back = last_all_alive_before(fight["start"])
            if back <= fight["start"]:
                since = fight["start"] - max(back, prev["end"] if prev else 0.0)
                all_alive.append(since)

            # targeting
            n = len(ks)
            for i, e in enumerate(ks):
                v, k = e.get("victimId"), e.get("killerId")
                pos = i / (n - 1) if n > 1 else 0.0
                if v in role:
                    death_order[role[v]].append(pos)
                    death_rank[rank.get(v)] += 1
                if k in role:
                    kill_order[role[k]].append(pos)
                    if v in role:
                        killer_victim[role[k]][role[v]] += 1
                        if role[k] == "assassin":
                            assassin_victim_rank[rank.get(v)] += 1
                contrib = Counter()
                for part in e.get("victimDamageReceived") or []:
                    pid = part.get("participantId")
                    if part.get("type") != "OTHER" or pid not in role or v not in role:
                        continue
                    d = (part.get("physicalDamage", 0) or 0) + (part.get("magicDamage", 0) or 0) + (part.get("trueDamage", 0) or 0)
                    contrib[pid] += d
                    dmg_recv[role[pid]][role[v]] += d
                    er = enemy_roles[team_of[pid]]
                    tot = sum(er.values())
                    for r, c in er.items():
                        dmg_recv_base[role[pid]][r] += d * c / tot
                if contrib:
                    attackers_per_death.append(len(contrib))
                    top_attacker_share.append(max(contrib.values()) / (sum(contrib.values()) or 1))
                for part in e.get("victimDamageDealt") or []:
                    pid = part.get("participantId")
                    if part.get("type") != "OTHER" or pid not in role or v not in role or team_of.get(pid) == team_of.get(v):
                        continue
                    d = (part.get("physicalDamage", 0) or 0) + (part.get("magicDamage", 0) or 0) + (part.get("trueDamage", 0) or 0)
                    dmg_dealt[role[v]][role[pid]] += d
                    er = enemy_roles[team_of[v]]
                    tot = sum(er.values())
                    for r, c in er.items():
                        dmg_dealt_base[role[v]][r] += d * c / tot
            fv = ks[0].get("victimId")
            if fv in role:
                first_death_role[role[fv]] += 1
                first_death_rank[rank.get(fv)] += 1
            for p in fight["who"]:
                present_role[role[p]] += 1
            if ks[0].get("killerId") in role:
                first_killer_role[role[ks[0]["killerId"]]] += 1

            # snowball within the fight
            deaths = Counter(team_of.get(e.get("victimId")) for e in ks if e.get("victimId") in team_of)
            teams = sorted(set(team_of.values()))
            winner = None
            if deaths[teams[0]] != deaths[teams[1]]:
                winner = teams[1] if deaths[teams[0]] > deaths[teams[1]] else teams[0]
            fv_team = team_of.get(fv)
            fk_team = next((tm for tm in teams if tm != fv_team), None) if fv_team else None
            if fk_team is not None and len(ks) >= 2:
                fk_multi[2] += 1
                if winner is None:
                    fk_multi[1] += 1
                else:
                    fk_multi[0] += winner == fk_team
            if winner is not None and fk_team is not None:
                fk_win[1] += 1
                fk_win[0] += winner == fk_team
            if winner is not None and fk_team is not None and len(ks) >= 2:
                fk_role = role.get(ks[0].get("killerId"), "unknown")
                keys = ["all", f"first_victim_role:{role.get(fv)}",
                        "first_victim_top2_damage" if rank.get(fv, 9) <= 2 else "first_victim_not_top2_damage",
                        f"first_victim_damage_rank:{rank.get(fv)}",
                        f"first_killer:{fk_role}|victim:{'front' if role.get(fv) in ('tank', 'fighter') else 'back'}"]
                for key in keys:
                    fight_win_by_first_victim[key][1] += 1
                    fight_win_by_first_victim[key][0] += winner == fk_team
            if max(deaths.values() or [0]) >= 5:
                ace_fights[0] += 1
            ace_fights[1] += 1
            alive = {tm: sides[tm] for tm in teams}
            for i, e in enumerate(ks):
                vt = team_of.get(e.get("victimId"))
                if vt not in alive:
                    continue
                if i > 0:
                    adv = alive[teams[0]] - alive[teams[1]]
                    key = max(-3, min(3, adv))
                    got = vt == teams[1]  # teams[0] got this kill
                    next_kill_by_adv[key][1] += 1
                    next_kill_by_adv[key][0] += got
                    next_kill_by_adv[-key][1] += 1
                    next_kill_by_adv[-key][0] += not got
                alive[vt] -= 1
                other = teams[1] if vt == teams[0] else teams[0]
                st_key = f"{max(0, alive[vt])}v{max(0, alive[other])}"
                # The whole team (not only champions seen in the fight's kills): five minus those still down.
                ts = e["timestamp"] / 1000.0
                down = Counter(team_of[p] for d0, b0, p in dead_until if d0 <= ts < b0 and p in team_of)
                team_key = f"{max(0, 5 - down[vt])}v{max(0, 5 - down[other])}"
                go_on_team[team_key][1] += 1
                go_on_team[team_key][0] += i < len(ks) - 1
                if i == 0:
                    first_kill_state[team_key] += 1
                more = i < len(ks) - 1
                for tbl in ((go_on_all, go_on_big) if min(sides[teams[0]], sides[teams[1]]) >= 4 else (go_on_all,)):
                    tbl[st_key][1] += 1
                    tbl[st_key][0] += more
            size_of_fights[f"{min(sides[teams[0]], sides[teams[1]])}v{max(sides[teams[0]], sides[teams[1]])}"] += 1

            # across fights
            if winner is not None:
                if prev is not None and prev.get("winner") is not None:
                    win_after_win[1] += 1
                    win_after_win[0] += winner == prev["winner"]
                    if fight["start"] - prev["end"] <= 30:
                        win_after_win_quick[1] += 1
                        win_after_win_quick[0] += winner == prev["winner"]
                if fi == 0 or prev is None:
                    first_fight_game[1] += 1
                    first_fight_game[0] += winner in win_team
                margin = abs(deaths[teams[0]] - deaths[teams[1]])
                if margin >= 2:
                    building_after[1] += 1
                    nxt = [ts for ts, tm in building_team if fight["end"] <= ts <= fight["end"] + 45 and tm != winner]
                    # BUILDING_KILL teamId is the team that LOST the building
                    if nxt:
                        building_after[0] += 1
                        building_delay.append(min(nxt) - fight["end"])
            fight["winner"] = winner
            fight["fk_team"] = fk_team
            prev = fight

        # pace by how many fight starters the game has (both teams), and wins by the difference between teams
        real = [fg for fg in fights if fg.get("winner", "x") != "x" and len(Counter(team_of[p] for p in fg["who"])) == 2]
        kills_n = len(kills)
        teams_ = sorted(set(team_of.values()))
        for kind in ("go_in", "long_cc"):
            n_start = sum(rec["starters"][tm][kind] for tm in teams_)
            bucket = f"{kind}:{min(n_start, 6)}" + ("+" if n_start >= 6 else "")
            pace[bucket]["game_min"].append(dur / 60.0)
            pace[bucket]["first_kill_s"].append(kills[0]["timestamp"] / 1000.0)
            pace[bucket]["kills_per_min"].append(kills_n / (dur / 60.0))
            pace[bucket]["damage_per_kill"].append(rec["total_dmg"] / max(1, kills_n))
            pace[bucket]["single_pick_share"].append(sum(1 for fg in real if len(fg["kills"]) == 1) / max(1, len(real)))
            pace[bucket]["big_fight_share"].append(sum(1 for fg in real if len(fg["kills"]) >= 4) / max(1, len(real)))
            ta, tb = teams_
            diff = rec["starters"][ta][kind] - rec["starters"][tb][kind]
            for tm, d in ((ta, diff), (tb, -diff)):
                k = f"{kind}:{max(-3, min(3, d))}"
                start_diff[k][1] += 1
                start_diff[k][0] += tm in win_team

        # engage: does a team with an engager (or catcher) start and win more fights, and are games without one slower?
        teams_ = sorted(set(team_of.values()))
        real = [fg for fg in fights if fg.get("winner", "x") != "x" and len(Counter(team_of[p] for p in fg["who"])) == 2]
        gaps = [b["start"] - a_["end"] for a_, b in zip(real, real[1:])]
        for kind in ("strict", "broad"):
            n_eng = sum(rec["engage"][tm][kind] for tm in teams_)
            key = f"{kind}:{n_eng}_teams"
            eng_games[key]["first_kill_s"].append(kills[0]["timestamp"] / 1000.0)
            eng_games[key]["lull_s"].extend(gaps)
            eng_games[key]["fights_per_10min"].append(len(real) / (dur / 600.0))
            if n_eng == 1:
                et = next(tm for tm in teams_ if rec["engage"][tm][kind])
                eng_one[kind]["games"] += 1
                eng_one[kind]["engage_team_won_game"] += et in win_team
                for fg in real:
                    if fg.get("fk_team") is not None:
                        eng_one[kind]["fights"] += 1
                        eng_one[kind]["engage_team_first_kill"] += fg["fk_team"] == et
                    if fg.get("winner") is not None:
                        eng_one[kind]["decided"] += 1
                        eng_one[kind]["engage_team_won_fight"] += fg["winner"] == et

    def lift(obs, base):
        out = {}
        for a_ in ROLES:
            tot_o, tot_b = sum(obs[a_].values()), sum(base[a_].values())
            if not tot_o or not tot_b:
                continue
            out[a_] = {v: round((obs[a_][v] / tot_o) / (base[a_][v] / tot_b), 3) if base[a_][v] else None for v in ROLES}
            out[a_]["_damage_share"] = {v: round(obs[a_][v] / tot_o, 3) for v in ROLES}
        return out

    def shares(c):
        tot = sum(c.values()) or 1
        return {str(k): round(v / tot, 4) for k, v in sorted(c.items(), key=lambda kv: str(kv[0]))}

    out = {
        "games": games, "fights": fights_n, "queues": {str(k): v for k, v in queues.items()},
        "gap_s": a.gap, "radius": a.radius,
        "timing": {
            "first_kill_s": q(first_kill),
            "fight_span_first_to_last_kill_s": q(fight_span),
            "kills_per_fight": shares(kills_per_fight),
            "lull_between_fights_s": q(lull),
            "lull_by_game_minute": {str(k): q(v) for k, v in sorted(lull_by_min.items())},
            "all_ten_alive_before_next_first_kill_s": q(all_alive),
            "back_in_a_fight_after_death_by_level_s": {str(k): q(v, (0.05, 0.1, 0.25, 0.5)) for k, v in sorted(reappear_by_level.items()) if len(v) >= 50},
            "back_in_a_fight_used_p10_by_level_s": {str(k): round(v, 1) for k, v in sorted(back_after.items())},
        },
        "targeting": {
            "first_death_ratio_by_role": {r: round((first_death_role[r] / max(1, sum(first_death_role.values())))
                                                   / (present_role[r] / max(1, sum(present_role.values()))), 3)
                                          for r in ROLES if present_role[r]},
            "first_death_damage_rank": shares(first_death_rank),
            "any_death_damage_rank": shares(death_rank),
            "assassin_kill_victim_damage_rank": shares(assassin_victim_rank),
            "first_killer_role": shares(first_killer_role),
            "death_order_by_role_mean": {r: round(statistics.fmean(v), 3) for r, v in death_order.items() if r in ROLES and v},
            "kill_order_by_role_mean": {r: round(statistics.fmean(v), 3) for r, v in kill_order.items() if r in ROLES and v},
            "killer_victim_share": {k: shares(c) for k, c in killer_victim.items() if k in ROLES},
            "damage_on_victims_lift": lift(dmg_recv, dmg_recv_base),
            "damage_by_victims_lift": lift(dmg_dealt, dmg_dealt_base),
            "attackers_per_death": q(attackers_per_death),
            "top_attacker_share_of_death": q(top_attacker_share),
        },
        "snowball": {
            "first_kill_side_wins_fight": rate(*fk_win),
            "fights_of_2plus_kills_first_kill_side": {"won": round(fk_multi[0] / max(1, fk_multi[2]), 4),
                                                     "tied": round(fk_multi[1] / max(1, fk_multi[2]), 4),
                                                     "lost": round(1 - (fk_multi[0] + fk_multi[1]) / max(1, fk_multi[2]), 4),
                                                     "n": fk_multi[2]},
            "next_kill_by_numbers_advantage": {str(k): rate(*v) for k, v in sorted(next_kill_by_adv.items())},
            "win_next_fight_after_winning": rate(*win_after_win),
            "win_next_fight_after_winning_within_30s": rate(*win_after_win_quick),
            "first_fight_winner_wins_game": rate(*first_fight_game),
            "building_within_45s_after_fight_won_by_2plus": rate(*building_after),
            "building_delay_s": q(building_delay),
            "ace_share_of_fights": rate(*ace_fights),
            "another_kill_after_kill_by_standing_team_fights": {k: rate(*v) for k, v in sorted(go_on_big.items())},
            "another_kill_after_kill_by_standing_all": {k: rate(*v) for k, v in sorted(go_on_all.items())},
            "champions_taking_part": shares(size_of_fights),
            "another_kill_after_kill_by_team_up": {k: rate(*v) for k, v in sorted(go_on_team.items())},
            "team_up_after_first_kill": shares(first_kill_state),
        },
        "kill_value_fights_of_2plus_kills": {k: rate(*v) for k, v in sorted(fight_win_by_first_victim.items())},
        "pace_by_fight_starters_in_game": {
            "definition": "go_in = champions (both teams) whose kit has hard CC on a 500+ unit dash or blink; long_cc = "
                          "other champions with hard CC reaching 900+ units (hooks, long stuns, any role). damage_per_kill = all champion damage in the game "
                          "/ kills (higher = more damage that kills nobody, i.e. poke).",
            "by_starters": {k: {m: q(v) for m, v in d.items()} for k, d in sorted(pace.items())},
            "team_win_by_starter_difference": {k: rate(*v) for k, v in sorted(start_diff.items(), key=lambda kv: (kv[0].split(":")[0], int(kv[0].split(":")[1])))},
        },
        "engage": {
            "definition": "engager = dash/blink of 500+ with hard CC; catcher = hard CC reaching 900+ without moving "
                          "(stun, knockup, suppress, charm, taunt, fear, sleep, polymorph). strict = engagers only, "
                          "broad = engagers or catchers. From each kit in simulator/data/champions.json.",
            "champions": {"engagers": len(engagers), "catchers_only": len(catchers - engagers)},
            "by_teams_with_engage": {k: {m: q(v, (0.25, 0.5, 0.75)) for m, v in d.items()} for k, d in sorted(eng_games.items())},
            "games_where_only_one_team_has_it": {k: {
                "games": c["games"],
                "engage_team_wins_game": round(c["engage_team_won_game"] / max(1, c["games"]), 4),
                "engage_team_gets_fights_first_kill": round(c["engage_team_first_kill"] / max(1, c["fights"]), 4),
                "engage_team_wins_fight": round(c["engage_team_won_fight"] / max(1, c["decided"]), 4),
                "fights": c["fights"]} for k, c in eng_one.items()},
        },
        "note": ("Aggregates only. Fights are groups of champion kills (gap/radius); fights with no kill are not seen. "
                 "Lifts compare where a role's damage landed with an even spread over its enemy team's roles "
                 "(1 = even, above 1 = favoured). damage_on_victims uses victimDamageReceived (only champions who died); "
                 "damage_by_victims uses victimDamageDealt (what the dying champion hit, alive or not). Time back in a fight "
                 "after a death is the 10th percentile, by level, of the time until the champion next kills or dies. Correlations in real games, not causes."),
    }
    with open(a.out, "w") as fh:
        json.dump(out, fh, indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
