"""Breakpoints: when this game's enemies are tanky enough that penetration or %-health items and augments are worth more
than usual (Nico 2026-11-25, "use the simulator's math to find breakpoints, e.g. Thread the Needle, BotRK").

The app estimates each enemy's armor, magic resist and health from champion base stats at their level plus their items
(Data Dragon; the Live Client API reports both), and compares the team with a typical one. A game is "tanky" when the
ratio is in the top 16% of recorded moments. Plain resist / %-health math, no simulation.

Both sides are measured on recorded shop moments (2026-12-27):
- `typical`: the stats an average enemy's items give at the gold it has in items, starting items, parts and boots
  included. Before, only finished items counted for the typical team while everything counted for this game's enemies, so
  39-59% of teams read as tanky in the first 4 minutes against 18% later, and the last item flipped back and forth.
- `habit` and `fade`: how far each champion's items usually end over typical, and how much of that is still to come. What
  an enemy holds says little about the rest of the game early on (R2 under 2,000 gold: health 0.32, armor 0.06, magic
  resist 0.02); with its champion's habit it says 0.73, 0.42 and 0.37. The item you pick has to work for the
  rest of the game, not at this second.
- `later`: how many levels and how much item gold are still to come on average over the rest of the game. Both teams are
  compared there, so a champion's late items aren't held against a level 3 body.
- `attackers`: how likely a player ends as an auto attacker (attackerCount: most finished legendaries give attack speed
  or crit), from how often the champion's players do and the legendaries held so far. Until 2026-12-27 the Marksman
  class stood in before the first legendary: wrong for 18% of players there against 8%.
- item stats are the live mode's plain ids. Until 2026-12-27 another mode's copies overwrote them (Thornmail with 100
  armor and no health, Warmog's with 920 health, Heartsteel with 500).

Writes web/src/data/breakpoints.json for the build engine (rule `breakpoints`).
Run: python3 data/estimates/breakpoints.py <archive-players.json> (champions, items), then
     python3 data/estimates/breakpoints.py --typical <states.jsonl> (DeepARAM-PC tools/before-after/export.py)
"""
import collections, glob, json, math, os, re, statistics, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
DDS = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US")))
DD = DDS[-1]
OUT = os.path.join(ROOT, "web/src/data/breakpoints.json")
STATS = ("hp", "armor", "spellblock")
MODS = ("FlatHPPoolMod", "FlatArmorMod", "FlatSpellBlockMod")
KNOTS = [0, 1500, 3500, 6000, 9000, 12000, 16000]  # item gold at which `typical` is given, straight lines between
key = lambda s: re.sub(r"[^a-z]", "", s.lower())
base = lambda i: i % 10000 if i >= 100000 else i


def grow(base, per, lvl):
    return base + per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))


def item_rows():
    """id -> [hp, armor, mr, gold]; an item gone from the newest patch keeps its last one (recorded games hold it)."""
    it = {}
    for dd in DDS:
        for i, x in json.load(open(os.path.join(dd, "item.json")))["data"].items():
            row = [x.get("stats", {}).get(m, 0) for m in MODS] + [x.get("gold", {}).get("total", 0)]
            if any(row) and (int(i) < 10000 or str(base(int(i))) not in it):
                it[str(base(int(i)))] = row
    return dict(sorted(it.items(), key=lambda kv: int(kv[0])))


def typical_at(bp, gold):
    """[hp, armor, mr] an average enemy's items give at this much item gold."""
    k, table = bp["typical"]["gold"], bp["typical"]["stats"]
    gold = min(k[-1], gold)
    n = max(i for i in range(len(k) - 1) if gold >= k[i])
    f = (gold - k[n]) / (k[n + 1] - k[n])
    return [table[n][j] + f * (table[n + 1][j] - table[n][j]) for j in range(3)]


def rest_of_game(bp, champ, level, items):
    """An enemy's and a typical enemy's [hp, armor, mr] over the rest of the game, as the engine's enemyStats without
    fight stats. champ: its key in `champions`."""
    c, avg, last = bp["champions"][champ], bp["avgChampion"], bp["typical"]["gold"][-1]
    rows = [bp["items"].get(str(base(i))) or (0, 0, 0, 0) for i in items]
    gold = min(last, sum(r[3] for r in rows))
    (la, lb), (ga, gb) = bp["later"]["level"], bp["later"]["gold"]
    lvl, now = min(18, level + max(0, la + lb * level)), typical_at(bp, gold)
    then, habit = typical_at(bp, gold + max(0, ga + gb * gold)), bp["habit"].get(champ, (0, 0, 0))
    got = [grow(c[j], c[j + 3], lvl) + then[j] + sum(r[j] for r in rows) - now[j] + habit[j] * (bp["fade"][j][0] + bp["fade"][j][1] * gold / last) for j in range(3)]
    return got, [grow(avg[j], avg[j + 3], lvl) + then[j] for j in range(3)]


def main(players_path):
    champs = json.load(open(os.path.join(DD, "champion.json")))["data"]
    items = json.load(open(os.path.join(DD, "item.json")))["data"]
    ch, by_id = {}, {}
    for c in champs.values():
        row = [round(c["stats"][s], 1) for s in STATS] + [round(c["stats"][s + "perlevel"], 2) for s in STATS]
        ch[key(c["id"])] = ch[key(c["name"])] = by_id[int(c["key"])] = row
    fin = {int(i) % 10000 for i, x in items.items() if x.get("gold", {}).get("total", 0) >= 2000 and not x.get("into") and "Boots" not in x.get("tags", [])}
    rows = [by_id[p["champion_id"]] for p in json.load(open(players_path)) if "items_in_order" in p and p["champion_id"] in by_id]
    bp = json.load(open(OUT)) if os.path.exists(OUT) else {}
    bp.update(about=__doc__.split("\n\n")[0], champions=ch,  # key -> [hp, armor, mr, hp/lvl, armor/lvl, mr/lvl]
              finished=sorted(fin), avgChampion=[round(statistics.mean(r[j] for r in rows), 2) for j in range(6)])
    json.dump(bp, open(OUT, "w"), separators=(",", ":"))


def attackers(states_path):
    """`attackers`: habit (log-odds that a champion's player ends as an auto attacker) and fit, per finished legendaries
    held (0-4+): [weight of the habit, of attack-speed/crit legendaries minus the others, constant]."""
    import numpy as np
    dd = json.load(open(os.path.join(DD, "item.json")))["data"]
    hits = {int(i) for i, x in dd.items() if x.get("stats", {}).get("PercentAttackSpeedMod") or x.get("stats", {}).get("FlatCritChanceMod")}
    full = {int(i) for i, x in dd.items() if x.get("gold", {}).get("total", 0) >= 2000 and "Boots" not in x.get("tags", [])}
    ids = {int(c["key"]): c for c in json.load(open(os.path.join(DD, "champion.json")))["data"].values()}
    tags = {v["id"]: v for v in json.load(open(os.path.join(ROOT, "champions/tags.json")))["champions"].values()}
    marksman = lambda c: "Marksman" in ((tags.get(c) or {}).get("subclasses") or (tags.get(c) or {}).get("classes") or [])
    seen = collections.defaultdict(dict)
    for line in open(states_path):
        s = json.loads(line)
        for e in s["allies"] + s["enemies"]:
            legs = [base(i) for i in e["items"] if base(i) in full]
            seen[(s["g"], e["champion_id"])][s["t"]] = (len(legs), sum(i in hits for i in legs))
    players = []  # game, champion, the (legendaries, attack ones) it held on the way, ended as an attacker (3+ legendaries)
    for (g, c), at in seen.items():
        n, a = at[max(at)]
        if n >= 3 and c in ids:
            players.append((g, c, set(at.values()), 2 * a > n))
    by, cls = collections.defaultdict(list), collections.defaultdict(list)
    for g, c, _, y in players:
        by[c].append((g % 5, y))
        cls[marksman(c)].append(y)
    prior = {m: statistics.mean(v) for m, v in cls.items()}  # worth 8 games: what stands in for a champion with few games

    def odds(c, without=None):
        ys = [y for f, y in by[c] if f != without]
        p = (sum(ys) + 8 * prior[marksman(c)]) / (len(ys) + 8)
        return math.log(p / (1 - p))

    # each game is read with a habit taken from the other games, as a new game will be
    rows = np.array([(min(n, 4), odds(c, g % 5), 2 * a - n, 1, y) for g, c, held, y in players for n, a in held], float)
    fit = []
    for n in range(5):
        x, y = rows[rows[:, 0] == n, 1:4], rows[rows[:, 0] == n, 4]
        w = np.zeros(3)
        for _ in range(30):
            p = 1 / (1 + np.exp(-x @ w))
            w += np.linalg.solve((x * (p * (1 - p))[:, None]).T @ x + 1e-3 * np.eye(3), x.T @ (y - p))
        fit.append(w.round(2).tolist())
        print(n, "legendaries:", len(y), "states, wrong", round(float(np.mean((p > 0.5) != y)), 3), fit[-1])
    share = statistics.mean(y for *_, y in players)
    bp = json.load(open(OUT))
    bp["attackers"] = {"habit": {n: round(odds(i), 2) for i, c in ids.items() for n in sorted({key(c["id"]), key(c["name"])})},
                       "any": round(math.log(share / (1 - share)), 2), "fit": fit}
    json.dump(bp, open(OUT, "w"), separators=(",", ":"))
    print("players", len(players), "attackers", round(share, 3), "class shares", prior)


def typical(states_path):
    """items, typical, habit, fade, refAugment and cut from recorded shop moments; the rest of the file stays."""
    import numpy as np
    bp = json.load(open(OUT))
    bp["about"] = __doc__.split("\n\n")[0]
    bp["items"] = item_rows()
    dd = list(json.load(open(os.path.join(DD, "champion.json")))["data"].values())
    fight = json.load(open(os.path.join(ROOT, "web/src/data/enemy-fight-stats.json")))
    kit = {int(c["key"]): bp["champions"][key(c["id"])] for c in dd if key(c["id"]) in bp["champions"]}

    def augment_stats(e, items):
        """[hp, armor, mr] an enemy's augments add (the engine's fightStats)."""
        l, rows = e["level"], [fight["augments"][str(a)] for a in e["augments"] if str(a) in fight["augments"]]
        at = lambda r, s: r.get(s, 0) + r.get(s + "L1", 0) + (r.get(s + "L18", 0) - r.get(s + "L1", 0)) * (min(max(l, 1), 18) - 1) / 17 + (r.get("adaptive", 0) / 2 if s != "hp" else 0)
        flat = [sum(at(r, s) for r in rows) for s in ("hp", "armor", "mr")]
        for j, s in ((1, "armorPct"), (2, "mrPct")):
            flat[j] += (items[j] + flat[j]) * sum(r.get(s, 0) for r in rows)
        whole, c = math.prod(1 + r.get("hpPct", 0) for r in rows), kit[e["champion_id"]]
        flat[0] += (grow(c[0], c[3], l) + items[0] + flat[0]) * (whole - 1)
        return flat

    rows, held_items = [], []  # one per enemy, five per team
    for line in open(states_path):
        s = json.loads(line)
        if len(s["enemies"]) != 5 or any(e["champion_id"] not in kit for e in s["enemies"]):
            continue
        for e in s["enemies"]:
            its = [bp["items"].get(str(base(i))) or (0, 0, 0, 0) for i in e["items"]]
            own = [sum(r[j] for r in its) for j in range(4)]
            rows.append([s["g"], e["champion_id"], s["t"] / 60, min(max(e["level"], 1), 18), len(e["augments"]), *own, *augment_stats(e, own)])
            held_items.append(e["items"])
    d = np.array(rows)
    champ, t, lvl, augs, held, gold = d[:, 1].astype(int), d[:, 2], d[:, 3], d[:, 4], d[:, 5:8], np.minimum(d[:, 8], KNOTS[-1])
    # typical: straight lines between the knots, fitted to every enemy at every moment
    k = np.array(KNOTS, float)
    i = np.clip(np.searchsorted(k, gold, side="right") - 1, 0, len(k) - 2)
    f = (gold - k[i]) / (k[i + 1] - k[i])
    hat = np.zeros((len(d), len(k)))
    hat[np.arange(len(d)), i], hat[np.arange(len(d)), i + 1] = 1 - f, f
    table = np.maximum(0, np.linalg.lstsq(hat, held, rcond=None)[0]).round(1)
    over = held - hat @ table
    # where each enemy ends (7,000+ gold in items), and its average over the rest of the game (3+ minutes on)
    seen = collections.defaultdict(dict)
    for n in range(len(d)):
        seen[(d[n, 0], champ[n])].setdefault(round(t[n], 1), n)  # several buyers see the same enemy at one moment
    ends, later, ahead = collections.defaultdict(list), {}, {}
    for (_, c), at in seen.items():
        ts = sorted(at)
        if gold[at[ts[-1]]] >= 7000:
            ends[c].append(over[at[ts[-1]]])
        for u in ts:
            rest = [at[x] for x in ts if x >= u + 3]
            if rest:
                later[at[u]], ahead[at[u]] = over[rest].mean(0), (lvl[rest].mean(), gold[rest].mean())
    habit = {c: np.sum(v, 0) / (len(v) + 8) for c, v in ends.items()}
    hs = np.array([habit.get(c, np.zeros(3)) for c in champ])
    idx = np.array(sorted(later))
    rest = np.array([later[n] for n in idx]) - over[idx]
    share = gold / k[-1]
    fade = [np.linalg.lstsq(np.c_[hs[idx, j], hs[idx, j] * share[idx]], rest[:, j], rcond=None)[0].round(2) for j in range(3)]
    more = np.array([ahead[n] for n in idx]) - np.c_[lvl[idx], gold[idx]]
    aug = np.linalg.lstsq(np.c_[augs, augs * lvl], d[:, 9:12], rcond=None)[0]
    bp.pop("refItems", None)
    bp["typical"] = {"gold": KNOTS, "stats": table.tolist()}  # item gold -> [hp, armor, mr] from an average enemy's items
    bp["habit"] = {n: [round(float(x), 1) for x in habit[int(c["key"])]] for c in dd if int(c["key"]) in habit for n in sorted({key(c["id"]), key(c["name"])})}
    bp["fade"] = [x.tolist() for x in fade]  # share of the habit still to come: [with no items, change by the last knot]
    line = lambda x, y: np.linalg.lstsq(np.c_[np.ones(len(x)), x], y, rcond=None)[0]
    bp["later"] = {"level": line(lvl[idx], more[:, 0]).round(2).tolist(), "gold": line(gold[idx], more[:, 1]).round(3).tolist()}  # still to come: [flat, per level or gold now]
    bp["refAugment"] = [[round(float(aug[0][j] + aug[1][j] * l), 1) for j in range(3)] for l in (1, 18)]  # what a read augment adds on average
    names = {int(c["key"]): key(c["id"]) for c in dd}
    both = np.array([rest_of_game(bp, names[c], l, its) for c, l, its in zip(champ, lvl, held_items)])
    q = both[:, 0].reshape(-1, 5, 3).mean(1) / both[:, 1].reshape(-1, 5, 3).mean(1)
    bp["cut"] = {s: round(float(np.quantile(q[:, j], 0.84)), 3) for j, s in enumerate(("hp", "armor", "mr"))}
    bp["teams"] = len(q)
    json.dump(bp, open(OUT, "w"), separators=(",", ":"))
    at = t.reshape(-1, 5)[:, 0]
    print("moments", len(q), "mean", q.mean(0).round(3), "cut", bp["cut"], "augment", bp["refAugment"], "fade", bp["fade"], "later", bp["later"])
    for j, s in enumerate(("hp", "armor", "mr")):
        print(s, "share over the cut by minute", {f"{a}-{b}": round(float((q[(at >= a) & (at < b), j] >= bp["cut"][s]).mean()), 2) for a, b in ((0, 3), (3, 6), (6, 10), (10, 40))})


if __name__ == "__main__":
    if sys.argv[1] == "--typical":
        typical(sys.argv[2])
        attackers(sys.argv[2])
    else:
        main(sys.argv[1])
