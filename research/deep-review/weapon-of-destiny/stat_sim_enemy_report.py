#!/usr/bin/env python3
"""Report and site data for stat_sim_enemy.py: which Weapon of Destiny stats and items the simulator picks, per
champion and class, and how the picks shift with the enemy team (Nico 2026-12-01).

1. Per champion, scenario and stat: the gain from T takedowns of that stat, scored two ways:
     role  the champion's role outcome (stat_sim.py, the version Nico chose): damage per fight; tanks damage taken +
           mitigated; juggernauts / specialists both; enchanters heals and shields given
     cal   the shared calibration (simulator/tools/calibration.py predict): expected win-rate points
2. Enemy shifts per class (Riot subclass; Enchanter anywhere -> Enchanter): each scenario's change of every stat's
   gain against the usual pool, the class mean with its standard error. A shift is KEPT only when it is clear
   (|mean| >= 2 standard errors and >= MIN_SHIFT); the rest count as zero. Generic: one number per class, stat and
   scenario, never per champion.
3. Additivity check: the one-at-a-time shifts, added up at a real tanky / squishy draft's enemy stats, against the
   simulator run on that draft (tanky_pool / squishy_pool) — the same item pick?
4. Real check, AramHex (16.22 has each champion's top 3 Weapons, 16.23 mostly 1): within each champion, pairs of
   Weapons whose real Weapon of Destiny win rates differ clearly (2+ standard errors): does the simulator order them
   the same way? Also the Destiny-only edge (Weapon lift minus the item's general lift). Correlated, not causal.
5. Real check, archive (DeepARAM-PC, every player's first Legendary, the owner left out): when the simulator says the
   enemy team makes a player's first item better than usual against the champion's other first items, do those
   players win more / score better? Fixed effects per champion and item, enemy-team effects per class. First items,
   not Weapons (158 holders are too few), so it tests the enemy shifts of the item's stats, not of Destiny itself.

    python3 stat_sim_enemy_report.py stat_sim_enemy_T10_N4.jsonl [--archive DIR --firstbuys FILE] [--site PATH]
Aggregates only.
"""
import collections, gzip, json, math, os, random, statistics as st, sys

import numpy as np

D = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(D, "..", "..", ".."))
sys.path.insert(0, os.path.join(R, "data", "estimates")); sys.path.insert(0, os.path.join(R, "simulator", "tools"))
import role_scores as rs  # noqa: E402
from calibration import predict  # noqa: E402

arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
SRC = os.path.join(D, sys.argv[1])
MIN_SHIFT = 0.005  # half a percent of the role outcome per 10 takedowns
MIN_GAMES_ITEM = 300  # an item the champion builds in this many AramHex games is a candidate Weapon
SHRINK = 400
UNITS = {"armor_up": 0.40, "armor_down": -0.25, "mr_up": 0.40, "mr_down": -0.25, "hp_up": 0.30, "phys_up": 0.25,
         "phys_down": -0.25, "antiheal": 1.0}
NAMES = {"omnivamp": "Omnivamp", "lifesteal": "Life Steal", "as": "Attack Speed", "ms_pct": "Move Speed",
         "lethality": "Lethality", "magic_pen": "Magic Pen", "ap": "AP", "ad": "AD", "mana": "Mana",
         "magic_pen_pct": "Magic Pen %", "armor_pen": "Armor Pen", "heal_shield_power": "Heal/Shield Power",
         "hp": "Health", "armor": "Armor", "mr": "Magic Resist", "crit": "Crit", "crit_damage": "Crit Damage", "ah": "Haste"}
SCN = {"armor_up": "enemy armor +40%", "armor_down": "enemy armor -25%", "mr_up": "enemy MR +40%",
       "mr_down": "enemy MR -25%", "hp_up": "enemy Health +30%", "phys_up": "enemies more AD (+0.25)",
       "phys_down": "enemies more AP (-0.25)", "antiheal": "enemies have anti-heal"}

latest = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["latest"]
P = lambda v, n: os.path.join(R, "data/aramhex/patches", v, n + ".json")
wod = json.load(open(os.path.join(R, "data/estimates/weapon_of_destiny.json")))["items"]
ids = {int(v): k for k, v in json.load(open(os.path.join(R, "web/src/data/champion-ids.json"))).items()}
it = json.load(open(os.path.join(R, "simulator/data/items.json")))["items"]
iname = {v["id"]: v["name"] for v in it.values() if isinstance(v.get("id"), int)}
champs_sim = {c["champion_id"]: c for c in json.load(open(os.path.join(R, "simulator/data/champions.json")))["champions"]}
role = json.load(open(os.path.join(R, "data/estimates/role_scores.json")))
SCORE = {int(c): (v if isinstance(v, str) else v.get("score")) for c, v in role.get("champions", {}).items()}
SUBS = rs.subclasses()
# Champions are pooled by what they build and what their role outcome is (measured), not by Riot's class (Nico
# 2026-12-11: no class generalizations): the measured build style (research/rare-items/champion-styles.json: Tank / AP /
# AD from real builds) and the role outcome the gain is scored on (kind_of: damage, support heals and shields, soak...).
STYLE = json.load(open(os.path.join(R, "research/rare-items/champion-styles.json")))
group = lambda c: f"{STYLE.get(str(c), '?')} {kind_of(c)}"
cname = lambda c: ids.get(int(c), str(c))


def kind_of(c):
    k = SCORE.get(c) or rs.default_score(c, SUBS)
    if k == "damage":
        main = (SUBS.get(c) or ("",))[0]
        k = "frontline" if main in ("Vanguard", "Warden") else "bruiser" if main == "Juggernaut" else k
    return k


def role_gain(b, w, kind):
    pick = {"damage": ("damage",), "kda": ("damage",), "frontline": ("soak",), "support": ("heal_shield_out",),
            "bruiser": ("damage", "soak")}[kind]
    val = lambda r, m: r["taken"] + r["mitigated"] if m == "soak" else r[m]
    return st.mean((val(w, m) / val(b, m) - 1) if val(b, m) > 0 else 0.0 for m in pick)


# ---- 1. gains ---------------------------------------------------------------------------------------------------
runs = collections.defaultdict(dict)
for line in open(SRC):
    r = json.loads(line)
    runs[r["champ"]][r["scenario"]] = r
STATS = sorted(next(iter(next(iter(runs.values())).values()))["stats"])
G = {"role": collections.defaultdict(dict), "cal": collections.defaultdict(dict)}
for c, sc in runs.items():
    k, cs = kind_of(c), champs_sim.get(c)
    for s, r in sc.items():
        G["role"][c][s] = {x: role_gain(r["base"], r["stats"][x], k) for x in STATS}
        if cs and cs.get("role"):
            G["cal"][c][s] = {x: predict(cs["id"], cs["role"], r["stats"][x], r["base"]) for x in STATS}
full = [c for c in runs if all(s in runs[c] for s in UNITS) and "base" in runs[c]]
print(f"{len(runs)} champions in {os.path.basename(SRC)}, {len(full)} with every enemy scenario\n")

# noise: the same shift on a second seed
for how in ("role",):
    d = [G[how][c]["armor_up"][x] - G[how][c]["base"][x] - (G[how][c]["armor_up_s2"][x] - G[how][c]["base_s2"][x])
         for c in full if "armor_up_s2" in G[how][c] for x in STATS]
    b = [G[how][c]["base"][x] - G[how][c]["base_s2"][x] for c in full if "base_s2" in G[how][c] for x in STATS]
    if d:
        print(f"Noise ({how}): one champion's shift for one stat varies by {100 * st.pstdev(d) / math.sqrt(2):.2f} points "
              f"between seeds; its gain by {100 * st.pstdev(b) / math.sqrt(2):.2f} points\n")

# ---- 2. class shifts --------------------------------------------------------------------------------------------
by_group = collections.defaultdict(list)
for c in full:
    by_group[group(c)].append(c)


def class_shifts(how):
    out = {}
    for g, cs in by_group.items():
        out[g] = {}
        for s in UNITS:
            for x in STATS:
                v = [G[how][c][s][x] - G[how][c]["base"][x] for c in cs if c in G[how] and s in G[how][c]]
                if len(v) < 3:
                    continue
                m, se = st.mean(v), st.stdev(v) / math.sqrt(len(v))
                thr = MIN_SHIFT if how == "role" else 0.1
                out[g].setdefault(s, {})[x] = (m, se, abs(m) >= 2 * se and abs(m) >= thr)
    return out


SH = {how: class_shifts(how) for how in G}
print("Stat order by class, usual enemies (mean gain per 10 takedowns of the stat alone, % of the role outcome)")
for g in sorted(by_group, key=lambda g: -len(by_group[g])):
    cs = by_group[g]
    m = {x: st.mean(G["role"][c]["base"][x] for c in cs) for x in STATS}
    print(f"  {g} ({len(cs)}): " + ", ".join(f"{NAMES[x]} {100 * v:+.1f}" for x, v in sorted(m.items(), key=lambda kv: -kv[1])[:8]))
print("\nClear enemy shifts by class (change of a stat's gain, points; kept = 2+ standard errors and 0.5+ points)")
for g in sorted(by_group, key=lambda g: -len(by_group[g])):
    rows = []
    for s in UNITS:
        kept = [(x, m) for x, (m, se, ok) in SH["role"][g].get(s, {}).items() if ok]
        if kept:
            rows.append(f"{SCN[s]}: " + ", ".join(f"{NAMES[x]} {100 * m:+.1f}" for x, m in sorted(kept, key=lambda kv: -abs(kv[1]))[:6]))
    print(f"  {g} ({len(by_group[g])})" + ("".join(f"\n      {r}" for r in rows) if rows else ": none"))


# ---- items ------------------------------------------------------------------------------------------------------
def cands(c, v=latest):
    gen = json.load(open(P(v, "items")))
    return [int(i) for i, (g, _) in gen.get(str(c), {"items": {}})["items"].items() if i in wod and g >= MIN_GAMES_ITEM]


# The real Weapon rows: AramHex lists each champion's top few Weapons per patch (16.22 top 3, since then mostly 1), so a
# Weapon players made in an earlier patch of the last three still counts (each patch's own games; newest first wins).
PATCHES = json.load(open(os.path.join(R, "data/aramhex/patches/index.json")))["patches"]


def made_weapons(c):
    """{item: its share of the most made Weapon's games in the patch that lists it} (shares compare within a patch: the
    tables' game counts differ by patch)."""
    out = {}
    for v in [p for p in reversed(PATCHES) if os.path.exists(P(p, "destiny"))][:3]:
        rows = json.load(open(P(v, "destiny"))).get(str(c), {"items": {}})["items"]
        top = max((n for n, _ in rows.values()), default=0)
        for i, (n, _) in rows.items():
            if top: out.setdefault(int(i), n / top)
    return out


def stat_value(how, c, x, ctx):
    """A stat's gain for champion c in an enemy context {scenario: weight in 0..1} (class shifts that are clear)."""
    v = G[how][c]["base"][x]
    for s, w in ctx.items():
        m = SH[how].get(group(c), {}).get(s, {}).get(x)
        if w and m and m[2]:
            v += w * m[0]
    return v


def item_value(how, c, i, ctx=None):
    return st.mean(stat_value(how, c, x, ctx or {}) for x in wod[str(i)]["per_takedown"])


def ctx_of(q_armor=1.0, q_mr=1.0, q_hp=1.0, phys=None, phys_avg=0.513, antiheal=False):
    """Enemy context weights from the enemy team's armor / MR / Health over usual, physical share and anti-heal; each
    capped at the size of the simulated shift (no extrapolation)."""
    cap = lambda z: max(0.0, min(1.0, z))
    w = {"armor_up": cap((q_armor - 1) / 0.40), "armor_down": cap((1 - q_armor) / 0.25), "mr_up": cap((q_mr - 1) / 0.40),
         "mr_down": cap((1 - q_mr) / 0.25), "hp_up": cap((q_hp - 1) / 0.30), "antiheal": 1.0 if antiheal else 0.0}
    if phys is not None:
        w["phys_up"] = cap((phys - phys_avg) / 0.25); w["phys_down"] = cap((phys_avg - phys) / 0.25)
    return w


# ---- 3. additivity check ----------------------------------------------------------------------------------------
def pool_ctx(factor):
    import subprocess
    sim = os.path.join(R, "simulator", "mayhem_sim")
    lst = json.loads(subprocess.run([sim, "--list", "--json"], capture_output=True, text=True, cwd=os.path.join(R, "simulator")).stdout)
    pool = json.load(open(os.path.join(R, "simulator/data/cn_enemy_pool.json")))["enemies"]
    w = {e["id"]: e["weight"] * (factor if e.get("role") == "tank" else 1) for e in pool}
    en = {e["id"]: e for e in lst["enemies"]}
    tot = sum(w[k] for k in w if k in en)
    mean = lambda key, ww: sum(ww[k] * en[k][key] for k in ww if k in en) / sum(ww[k] for k in ww if k in en)
    base_w = {e["id"]: e["weight"] for e in pool}
    q = {key: mean(key, w) / mean(key, base_w) for key in ("hp", "armor", "mr")}
    return ctx_of(q["armor"], q["mr"], q["hp"], mean("phys_share", w), mean("phys_share", base_w)), q, tot


for scen, factor in (("tanky_pool", 4.0), ("squishy_pool", 0.25)):
    have = [c for c in full if scen in runs[c]]
    if not have:
        continue
    ctx, q, _ = pool_ctx(factor)
    agree = moved_sim = moved_model = 0
    for c in have:
        cand = cands(c)
        if len(cand) < 2:
            continue
        direct = max(cand, key=lambda i: st.mean(G["role"][c][scen][x] for x in wod[str(i)]["per_takedown"]))
        usual = max(cand, key=lambda i: item_value("role", c, i))
        model = max(cand, key=lambda i: item_value("role", c, i, ctx))
        agree += direct == model; moved_sim += direct != usual; moved_model += model != usual
    n = sum(1 for c in have if len(cands(c)) >= 2)
    print(f"\nAdditivity, {scen} (enemy armor x{q['armor']:.2f}, MR x{q['mr']:.2f}, Health x{q['hp']:.2f}): "
          f"the model's pick = the simulator's direct pick on {agree}/{n} champions; the direct run changes "
          f"{moved_sim} picks from usual enemies, the model {moved_model}")


# ---- 4. real check, AramHex ---------------------------------------------------------------------------------------
def wilson(k, n, z=1.96):
    if not n: return (0, 0)
    p = k / n; d = 1 + z * z / n; c = (p + z * z / (2 * n)) / d; h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def real_pairs(v):
    try:
        des, gen, aug = (json.load(open(P(v, n))) for n in ("destiny", "items", "augments"))
    except OSError:
        return []
    out = []
    for c, d in des.items():
        c = int(c)
        g, w = d["all"]
        if w is None:
            row = aug.get(str(c), {}).get("3081")
            if not row or row[1] is None: continue
            g, w = row
        if not g: continue
        gi = gen.get(str(c))
        rows = []
        for i, (n, k) in d["items"].items():
            if n < 100 or i not in wod: continue
            p = k / n
            lift = (p - w / g) * n / (n + SHRINK)
            gl = None
            if gi and i in gi["items"] and gi["items"][i][0] >= 200:
                a, b = gi["items"][i]; ga, wa = gi["all"]
                gl = (b / a - wa / ga) * a / (a + SHRINK)
            rows.append((int(i), lift, math.sqrt(max(p * (1 - p), 1e-4) / n), None if gl is None else lift - gl, n))
        for x in range(len(rows)):
            for y in range(x + 1, len(rows)):
                out.append((c, rows[x], rows[y]))
    return out


print("\nReal check (AramHex, within champion): pairs of Weapons whose real Weapon of Destiny win rates differ by 2+ "
      "standard errors; share the simulator orders the same way")
for v in ("16.22", "16.23"):
    pairs = [p for p in real_pairs(v) if p[0] in G["role"] and "base" in G["role"][p[0]]]
    clear = [p for p in pairs if abs(p[1][1] - p[2][1]) >= 2 * math.hypot(p[1][2], p[2][2])]
    for how in ("role", "cal"):
        cl = [p for p in clear if p[0] in G[how] and "base" in G[how][p[0]]]
        ok = sum((item_value(how, c, a[0]) - item_value(how, c, b[0])) * (a[1] - b[1]) > 0 for c, a, b in cl)
        lo, hi = wilson(ok, len(cl))
        de = [p for p in pairs if p[1][3] is not None and p[2][3] is not None and p[0] in G[how]]
        ok2 = sum((item_value(how, c, a[0]) - item_value(how, c, b[0])) * (a[3] - b[3]) > 0 for c, a, b in de)
        print(f"  {v} {how:4s}: {ok}/{len(cl)} clear pairs ({100 * ok / max(1, len(cl)):.0f}%, 95% {100 * lo:.0f}-{100 * hi:.0f}%) "
              f"on {len({p[0] for p in cl})} champions; Destiny-only edge (all {len(de)} pairs): {100 * ok2 / max(1, len(de)):.0f}%")
    # Nico's hand weights (weighted.py draft) on the same pairs, for comparison
    W = {"omnivamp": 5, "lifesteal": 4.5, "as": 4, "ms_pct": 3.5, "lethality": 3.5, "magic_pen": 3.5, "ap": 3, "ad": 2.5,
         "mana": 2.5, "magic_pen_pct": 2.5, "armor_pen": 2.5, "heal_shield_power": 2, "hp": 2, "armor": 1.5, "mr": 1.5,
         "crit": 1.5, "crit_damage": 1.5, "ah": 1}
    hv = lambda i: st.mean(W[x] for x in wod[str(i)]["per_takedown"])
    ok = sum((hv(a[0]) - hv(b[0])) * (a[1] - b[1]) > 0 for c, a, b in clear if hv(a[0]) != hv(b[0]))
    n = sum(1 for c, a, b in clear if hv(a[0]) != hv(b[0]))
    print(f"  {v} hand weights (Nico's draft order): {ok}/{n} ({100 * ok / max(1, n):.0f}%)")

# ---- 5. real check, archive ---------------------------------------------------------------------------------------
A, FB = arg("--archive"), arg("--firstbuys")
if A and FB:
    bp = json.load(open(os.path.join(R, "web/src/data/breakpoints.json")))
    ANTI = {3076, 3075, 3033, 3123, 3165, 3916, 6609}
    b10 = lambda i: i % 10000 if i >= 100000 else i
    grow = lambda b, per, lvl: b + per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1))
    first = {json.loads(l)["game"]: json.loads(l)["first"] for l in open(FB)}
    rows = []
    for f in sorted(os.listdir(os.path.join(A, "games"))):
        gid = f.split(".")[0]
        try:
            g = json.load(gzip.open(os.path.join(A, "games", f)))
        except (OSError, ValueError):
            continue
        pr = rs.game_rows(g)
        if not pr or gid not in first:
            continue
        parts = {p["participantId"]: p for p in g["participants"]}
        teamctx = {}
        for t in (100, 200):
            en = [p for p in parts.values() if p["teamId"] != t]
            got = [0.0, 0.0, 0.0]; usual = [0.0, 0.0, 0.0]; n = 0
            for p in en:
                key = cname(p["championId"]).lower()
                cb = bp["champions"].get(key)
                if not cb: continue
                s = p["stats"]; lvl = s.get("champLevel", 18)
                its = [b10(s.get(f"item{k}", 0)) for k in range(6) if s.get(f"item{k}")]
                own = [sum(bp["items"].get(str(i), [0, 0, 0])[j] for i in its) for j in range(3)]
                fin = min(6, sum(1 for i in its if i in set(bp["finished"])))
                for j in range(3):
                    got[j] += grow(cb[j], cb[j + 3], lvl) + own[j]
                    usual[j] += grow(bp["avgChampion"][j], bp["avgChampion"][j + 3], lvl) + bp["refItems"][fin][j]
                n += 1
            phys = sum(p["stats"].get("physicalDamageDealtToChampions", 0) for p in en)
            tot = sum(p["stats"].get("totalDamageDealtToChampions", 0) for p in en) or 1
            anti = any(b10(p["stats"].get(f"item{k}", 0)) in ANTI for p in en for k in range(6))
            teamctx[t] = (got[0] / usual[0], got[1] / usual[1], got[2] / usual[2], phys / tot, anti) if n else None
        for r in pr:
            fb = first[gid].get(str(r["pid"]))
            t = parts[r["pid"]]["teamId"]
            if not fb or teamctx.get(t) is None:
                continue
            r.update(item=fb[0], ctx=teamctx[t])
            rows.append(r)
    owner = collections.Counter(r["puuid"] for r in rows if r["puuid"]).most_common(1)[0][0]
    rows = [r for r in rows if r["puuid"] != owner and r["champ"] in G["role"] and "base" in G["role"][r["champ"]]]
    rs.standardise(rows)
    for r in rows:
        r["score"] = rs.score(r, SCORE.get(r["champ"]) or rs.default_score(r["champ"], SUBS))
    phys_avg = st.mean(r["ctx"][3] for r in rows)
    print(f"\nReal check (archive): {len(rows)} players with a first Legendary the simulator scores (owner left out); "
          f"enemy physical share averages {phys_avg:.2f}")
    by = collections.defaultdict(list)
    for r in rows:
        by[r["champ"]].append(r)
    for how in ("role", "cal"):
        X, Y, S, F, cells = [], [], [], [], []
        for c, rr in by.items():
            if c not in G[how] or "base" not in G[how][c]: continue
            cnt = collections.Counter(r["item"] for r in rr if str(r["item"]) in wod)
            if len(cnt) < 2: continue
            alts = list(cnt)
            for r in rr:
                if str(r["item"]) not in wod: continue
                qa, qm, qh, ph, an = r["ctx"]
                ctx = ctx_of(qa, qm, qh, ph, phys_avg, an)
                shift = {i: item_value(how, c, i, ctx) - item_value(how, c, i) for i in alts}
                mean_alt = sum(cnt[i] * shift[i] for i in alts) / sum(cnt.values())
                X.append(shift[r["item"]] - mean_alt); Y.append(r["win"]); S.append(r["score"])
                F.append([qa - 1, qm - 1, qh - 1, ph - phys_avg, float(an)]); cells.append((c, r["item"], group(c)))
        if not X:
            continue
        X, Y, S, F = map(np.array, (X, Y, S, F))
        groups = sorted({g for _, _, g in cells})

        def fit(x, y):
            # demean within champion x item; enemy-team effects per class
            idx = collections.defaultdict(list)
            for n, (c, i, g) in enumerate(cells): idx[(c, i)].append(n)
            Z = np.column_stack([x] + [F[:, j] * np.array([g == gg for _, _, g in cells]) for gg in groups for j in range(F.shape[1])])
            Zd, yd = Z.copy(), y.astype(float).copy()
            for ns in idx.values():
                Zd[ns] -= Zd[ns].mean(0); yd[ns] -= yd[ns].mean()
            keep = np.abs(Zd).sum(0) > 0
            Zd = Zd[:, keep]
            beta, *_ = np.linalg.lstsq(Zd, yd, rcond=None)
            res = yd - Zd @ beta
            dof = max(1, len(yd) - Zd.shape[1] - len(idx))
            cov = np.linalg.pinv(Zd.T @ Zd) * (res @ res) / dof
            return beta[0], math.sqrt(cov[0, 0])
        sdx = X.std()
        for lab, y, scale in (("win", Y, 100), ("role score", S, 1)):
            b, se = fit(X, y)
            random.seed(1)
            plac = []
            for _ in range(200):
                perm = list(range(len(X)))
                # placebo: shuffle the simulator's shift within champion x item
                idx = collections.defaultdict(list)
                for n, cl in enumerate(cells): idx[cl[:2]].append(n)
                xp = X.copy()
                for ns in idx.values():
                    sh = ns[:]; random.shuffle(sh); xp[ns] = X[sh]
                plac.append(fit(xp, y)[0])
            p = sum(abs(z) >= abs(b) for z in plac) / len(plac)
            print(f"  {how:4s} {lab:10s}: per 1 SD of the simulator's enemy shift ({100 * sdx:.2f} points) "
                  f"{scale * b * sdx:+.3f} +- {scale * se * sdx:.3f} {'pts' if scale == 100 else 'SD'} "
                  f"(placebo p {p:.2f}; {len(X)} players, {len({c[:2] for c in cells})} champion x item cells)")

# ---- site / engine data -----------------------------------------------------------------------------------------
SITE = arg("--site")
if SITE:
    how = "role"
    out = {}
    real = json.load(open(P(latest, "destiny")))
    for c in sorted(full):
        # the items players make this champion's Weapon: 25%+ of its most made Weapon's games (the site's MIN_SHARE)
        made = made_weapons(c)
        cand = [i for i in made if str(i) in wod and made[i] >= 0.25]
        if not cand:
            continue
        opts = []
        for i in cand:
            stats = wod[str(i)]["per_takedown"]
            base = item_value(how, c, i)
            sl = {}
            for s in UNITS:
                d = item_value(how, c, i, {s: 1.0}) - base
                if abs(d) >= 1e-4: sl[s] = round(100 * d, 2)
            opts.append([i, round(100 * base, 2), sl])
        opts.sort(key=lambda o: -o[1])
        # every candidate is kept: the site restricts them to the items players make their Weapon (hybrid, Nico
        # 2026-12-03) and only then leaves out the ones another option beats against every enemy team
        out[str(c)] = opts
    json.dump({"patch": latest, "takedowns": 10,
               "note": "research/deep-review/weapon-of-destiny/stat_sim_enemy_report.py (simulator, estimated). Per champion: "
                       "[item, gain % of its role outcome vs usual enemies, {enemy shift: change at the full simulated shift}]",
               "shifts": {"armor_up": 0.40, "armor_down": 0.25, "mr_up": 0.40, "mr_down": 0.25, "hp_up": 0.30,
                          "phys_up": 0.25, "phys_down": 0.25},
               "champions": out}, open(os.path.join(R, SITE), "w"), separators=(",", ":"))
    open(os.path.join(R, SITE), "a").write("\n")
    print(f"\nSite data -> {SITE}: {len(out)} champions, {sum(map(len, out.values()))} options")
