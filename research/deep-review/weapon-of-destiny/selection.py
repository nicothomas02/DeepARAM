#!/usr/bin/env python3
"""Is a Weapon of Destiny item's win-rate edge the item, or the games it gets picked in? (Nico 2026-11-28)

The site ranks Weapon of Destiny items by how much more often a champion wins with that item as its Weapon than the
same champion's Weapon of Destiny average (AramHex, games and wins only). Nico: BotRK / Liandry's may be picked when
the champion already fights the enemy well (tanky enemy team, or already ahead), so their edge could be selection.

AramHex has no context per game, so this uses the 10-player archive (DeepARAM-PC archive/, ~1,250 games, all ten
players; the owner's own rows left out). Weapon of Destiny turns the first Legendary item into the Weapon, so for
EVERY player (holders are too few) it takes the first Legendary bought (an item that can be a Weapon) and asks,
within each champion (item-first players vs the champion's other players):

  context   enemy tanks in the draft (Vanguard / Warden / Juggernaut main subclass), enemy team's damage-taken share
            proxy is outcome-driven so not used; kill lead and minute at the purchase (timeline)
  outcome   win, and the champion's role score (role_scores.json: damage / support / frontline / kda / bruiser, each
            a mean of within-champion z of post-game stats)
  strata    outcome deltas within enemy tanks <= 1 and >= 2, and within behind / even / ahead at purchase

Usage: python3 selection.py /path/to/DeepARAM-PC/archive > selection.txt
Aggregates only.
"""
import collections, gzip, json, math, os, sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "data", "estimates"))
import role_scores as rs  # noqa: E402

A = sys.argv[1]
WOD = json.load(open(os.path.join(REPO, "data", "estimates", "weapon_of_destiny.json")))
ELIG = {int(k) for k in WOD["items"]}
ITEMS = json.load(open(os.path.join(REPO, "simulator", "data", "items.json")))["items"]
NAME = {}
for k, v in ITEMS.items():
    try:
        NAME[int(v.get("id", k))] = v.get("name", k)
    except (TypeError, ValueError):
        pass
base10k = lambda i: i % 10000 if i >= 100000 else i
SUBS = rs.subclasses()
TANK = {"Vanguard", "Warden", "Juggernaut"}
RS = json.load(open(os.path.join(REPO, "data", "estimates", "role_scores.json")))
SCORE_OF = {int(c): v if isinstance(v, str) else v.get("score") for c, v in RS.get("champions", {}).items()}

rows = []
for f in sorted(os.listdir(os.path.join(A, "games"))):
    try:
        g = json.load(gzip.open(os.path.join(A, "games", f)))
        tl = json.load(gzip.open(os.path.join(A, "timelines", f)))
    except (OSError, ValueError):
        continue
    pr = rs.game_rows(g)
    if not pr:
        continue
    team = {p["participantId"]: p["teamId"] for p in g["participants"]}
    champs = {p["participantId"]: p["championId"] for p in g["participants"]}
    first, kills = {}, []
    for fr in tl["frames"]:
        for e in fr["events"]:
            if e["type"] == "CHAMPION_KILL" and e.get("killerId") in team:
                kills.append((e["timestamp"], team[e["killerId"]]))
            elif e["type"] == "ITEM_PURCHASED" and e["participantId"] not in first and base10k(e["itemId"]) in ELIG:
                first[e["participantId"]] = (base10k(e["itemId"]), e["timestamp"])
    for r in pr:
        pid = r["pid"]
        if pid not in first:
            continue
        it, t = first[pid]
        my = team[pid]
        lead = sum(1 if tm == my else -1 for ts, tm in kills if ts <= t)
        etanks = sum(1 for q, c in champs.items() if team[q] != my and (SUBS.get(c) or ("",))[0] in TANK)
        r.update(item=it, minute=t / 60000, lead=lead, etanks=etanks, game=g["gameId"])
        rows.append(r)

# owner: the account in every game
owner = collections.Counter(r["puuid"] for r in rows if r["puuid"]).most_common(1)[0][0]
rows = [r for r in rows if r["puuid"] != owner]
rs.standardise(rows)
for r in rows:
    name = SCORE_OF.get(r["champ"]) or rs.default_score(r["champ"], SUBS)
    r["score"] = rs.score(r, name)
    r["wod"] = 3081 in r["augs"]

by = collections.defaultdict(list)
for r in rows:
    by[r["champ"]].append(r)


def delta(item, key, sel=lambda r: True):
    """Item-first players minus the same champion's other players, averaged over champions weighted by item-first
    players; with a standard error from the per-player spread."""
    num = den = 0.0
    var = 0.0
    for c, rs_ in by.items():
        rs_ = [r for r in rs_ if sel(r)]
        a = [r[key] for r in rs_ if r["item"] == item]
        b = [r[key] for r in rs_ if r["item"] != item]
        if not a or len(b) < 3:
            continue
        ma, mb = sum(a) / len(a), sum(b) / len(b)
        sd = math.sqrt(sum((x - mb) ** 2 for x in b) / max(1, len(b) - 1))
        num += len(a) * (ma - mb)
        den += len(a)
        var += len(a) * sd ** 2
    if not den:
        return None, 0, None
    return num / den, int(den), math.sqrt(var) / den


TOP = [2517, 3153, 6653, 6610, 3089, 6621, 3032, 3142, 3087, 4646, 4645, 6657, 3084, 3124]
names = lambda i: NAME.get(i, str(i))
print(f"Players with a first Legendary that can be a Weapon: {len(rows)} (owner left out), "
      f"Weapon of Destiny holders among them: {sum(r['wod'] for r in rows)}\n")
print("Context: item-first players minus the champion's other players (within champion)")
print(f"{'item':28} {'n':>5} {'enemy tanks':>13} {'kill lead':>11} {'minute':>9}")
for it in TOP:
    d1, n, s1 = delta(it, "etanks")
    if not n:
        continue
    d2, _, s2 = delta(it, "lead")
    d3, _, s3 = delta(it, "minute")
    print(f"{names(it):28} {n:5d} {d1:+6.2f}±{s1:4.2f} {d2:+5.2f}±{s2:4.2f} {d3:+5.2f}±{s3:4.2f}")

print("\nOutcome deltas (win in points, role score in within-champion SD), overall and by context")
hdr = ["all", "tanks<=1", "tanks>=2", "behind", "even", "ahead"]
sels = [lambda r: True, lambda r: r["etanks"] <= 1, lambda r: r["etanks"] >= 2,
        lambda r: r["lead"] <= -2, lambda r: -1 <= r["lead"] <= 1, lambda r: r["lead"] >= 2]
for key, scale, label in (("win", 100, "win"), ("score", 1, "role score")):
    print(f"\n[{label}]  {'item':26}" + "".join(f"{h:>16}" for h in hdr))
    for it in TOP:
        cells = []
        for s in sels:
            d, n, se = delta(it, key, s)
            cells.append(f"{d*scale:+6.2f}±{se*scale:4.2f}({n})" if n else f"{'-':>16}")
        if any(c.strip() != "-" for c in cells):
            print(f"{'':14}{names(it):26}" + "".join(f"{c:>16}" for c in cells))

print("\nWeapon of Destiny holders only (first Legendary = the Weapon): n per item")
c = collections.Counter(r["item"] for r in rows if r["wod"])
print(", ".join(f"{names(i)} {n}" for i, n in c.most_common(12)))
