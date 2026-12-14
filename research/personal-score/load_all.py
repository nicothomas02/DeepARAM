"""Every player in Nico's archived Mayhem games as one row: champion, team, win, build style (from items), stat shares
inside the player's own team, and the public expectation (champion + team vs enemy champion win rates that patch).
Private archive (DeepARAM-PC archive/games); prints rates only. PC=/path/to/DeepARAM-PC PUB=/path/to/DeepARAM."""
import gzip, json, math, os, glob
PC = os.environ.get("PC", "/home/user/deeparam-pc")
PUB = os.environ.get("PUB", "/home/user/DeepARAM")
logit = lambda p: math.log(p / (1 - p))
STATS = ["dmg", "tank", "heal", "cc", "kp", "dth"]

def item_family():
    items = json.load(open(f"{PUB}/web/public/assets/dd/16.24.1/data/en_US/item.json"))["data"]
    fam = {}
    for k, v in items.items():
        s = v.get("stats", {}); gold = v.get("gold", {}).get("total", 0)
        ap = s.get("FlatMagicDamageMod", 0) / 20
        ad = s.get("FlatPhysicalDamageMod", 0) / 20 + s.get("FlatCritChanceMod", 0) * 2.5 + s.get("PercentAttackSpeedMod", 0) * 2.5
        df = s.get("FlatHPPoolMod", 0) / 200 + (s.get("FlatArmorMod", 0) + s.get("FlatSpellBlockMod", 0)) / 25
        tot = ap + ad + df
        if tot > 0 and gold >= 1500:
            fam[int(k)] = (ap / tot, ad / tot, df / tot)
    return fam

def style(items, fam):
    v = [0.0, 0.0, 0.0]
    for i in items:
        f = fam.get(i)
        if f:
            for j in range(3): v[j] += f[j]
    if sum(v) == 0: return "none"
    return ["ap", "ad", "tank"][max(range(3), key=lambda j: v[j])]

def load():
    owner = json.load(open(f"{PC}/archive/meta.json"))["puuid"]
    feed = json.load(open(f"{PUB}/data/cn/history/by_patch.json"))["champions"]
    feed = {p: {r["id"]: r for r in rows} for p, rows in feed.items()}
    pk = lambda p: tuple(map(int, p.split(".")))
    known = sorted(feed, key=pk)
    fam = item_family()
    def wr(patch, c):
        r = feed.get(patch, {}).get(c)
        return min(0.8, max(0.2, r["win_rate"])) if r else 0.5
    rows = []
    for f in glob.glob(f"{PC}/archive/games/*.json.gz"):
        g = json.load(gzip.open(f))
        dur = g.get("gameDuration") or 0
        dur = dur / 1000 if dur > 10_000 else dur
        if dur < 300 or g.get("queueId") not in (2400, None) or len(g.get("participants") or []) != 10:
            continue
        me = next((pi["participantId"] for pi in g.get("participantIdentities") or []
                   if (pi.get("player") or {}).get("puuid") == owner), None)
        v = str(g.get("gameVersion", "")).split(".")
        cands = [q for q in known if pk(q) <= (int(v[0]), int(v[1]))] if len(v) > 1 else []
        if not cands:
            continue
        patch = max(cands, key=pk)
        P = g["participants"]
        team = {}
        for t in (100, 200):
            m = [x["stats"] for x in P if x["teamId"] == t]
            team[t] = dict(dmg=sum(s["totalDamageDealtToChampions"] for s in m),
                           tank=sum(s["totalDamageTaken"] + s.get("damageSelfMitigated", 0) for s in m),
                           heal=sum(s.get("totalHeal", 0) for s in m), cc=sum(s.get("timeCCingOthers", 0) for s in m),
                           k=sum(s["kills"] for s in m), d=sum(s["deaths"] for s in m))
        G = {k: team[100][k] + team[200][k] for k in team[100]}
        for x in P:
            s = x["stats"]; T = team[x["teamId"]]
            allies = [y["championId"] for y in P if y["teamId"] == x["teamId"] and y is not x]
            enemies = [y["championId"] for y in P if y["teamId"] != x["teamId"]]
            items = [s.get(f"item{i}", 0) for i in range(6)]
            sh = lambda a, b: a / b if b > 0 else 0.2
            rows.append(dict(
                game=g["gameId"], t=g["gameCreation"], patch=patch, champ=x["championId"], team=x["teamId"],
                me=x["participantId"] == me, win=1 if s.get("win") else 0, mins=dur / 60, style=style(items, fam),
                dmg=sh(s["totalDamageDealtToChampions"], T["dmg"]),
                tank=sh(s["totalDamageTaken"] + s.get("damageSelfMitigated", 0), T["tank"]),
                heal=sh(s.get("totalHeal", 0), T["heal"]), cc=sh(s.get("timeCCingOthers", 0), T["cc"]),
                kp=sh(s["kills"] + s["assists"], T["k"]), dth=sh(s["deaths"], T["d"]),
                g_dmg=sh(s["totalDamageDealtToChampions"], G["dmg"]), g_tank=sh(s["totalDamageTaken"] + s.get("damageSelfMitigated", 0), G["tank"]),
                g_heal=sh(s.get("totalHeal", 0), G["heal"]), g_cc=sh(s.get("timeCCingOthers", 0), G["cc"]),
                g_kp=sh(s["kills"] + s["assists"], G["k"]), g_dth=sh(s["deaths"], G["d"]),
                m_dmg=s["totalDamageDealtToChampions"] / (dur / 60) / 1000, m_tank=(s["totalDamageTaken"] + s.get("damageSelfMitigated", 0)) / (dur / 60) / 1000,
                s_tank=s["totalDamageTaken"] / (dur / 60) / 1000, m_heal=s.get("totalHeal", 0) / (dur / 60) / 1000, m_cc=s.get("timeCCingOthers", 0) / (dur / 60),
                m_kp=(s["kills"] + s["assists"]) / (dur / 60), m_mit=s.get("damageSelfMitigated", 0) / (dur / 60) / 1000,
                units=s.get("totalUnitsHealed", 0), m_dth=s["deaths"] / (dur / 60),
                pub=logit(wr(patch, x["championId"])),
                comp=sum(logit(wr(patch, a)) for a in allies) - sum(logit(wr(patch, e)) for e in enemies)))
    rows.sort(key=lambda r: (r["t"], r["game"]))
    return rows
