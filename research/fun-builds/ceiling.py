#!/usr/bin/env python3
"""Fun builds: off-meta builds judged by their ceiling, not their average (Nico 2026-11-30).

Nico: "Can compare to top 5% for fun builds (maybe make different section). There's often scenarios where a perfect
combination can make off-meta build outperform a typical one when considering anvils to make up stats, synergies, etc"

Method (estimated, simulator, Realistic mode):
  1. Usual build U: the champion's most-played core + boots + its next most-built items of the same damage type, with its
     most-picked modeled augments (data/cn/builds).
  2. Perfect combination: every build, U included (like for like), gets its best augments from the champion's own Mayhem
     pool (greedy, theme augments kept) and its best ANVILS Gold Stat Anvil shards (greedy). U_best is the usual build's
     own ceiling.
  3. Fun candidates: for each theme (a low-pick augment from the pool, or a pair of them, or "no theme"), a greedy item
     search over every modeled legendary with at most MAX_COMMON items the champion's players commonly build (>= 5% of
     its games), so what comes out is off-meta by construction.
  4. Situations: K enemy teams drawn like the simulator's enemy pool (by play rate), each fought as a skirmish
     (team_size 1) and a teamfight (team_size 5), T fights each, the same fights for every build (common random numbers).
     Per situation the gain is the champion role's fitted score (web/src/data/item-purpose.json) of the build over U_best.
  5. Ceiling = the 95th percentile of those gains (the 5% of situations that suit the build best), with a bootstrap
     interval over situations and a noise floor (the same 95th percentile for U_best against itself at another seed).
     Also reported: average gain (the cost of playing it everywhere) and the share of situations it wins.

Top 5% of SITUATIONS, not of single fights: a single fight's rate swings with crit luck and fight length, which would
crown burst builds (simulator README, Optimizer). A situation's mean over T fights only moves with who you fight.

    python3 research/fun-builds/ceiling.py Akshan [--themes marksmage+phenomenal_evil,escapade+jeweled_gauntlet]
           [--out research/fun-builds/out] [--procs 4]
"""
import argparse, glob, json, os, random, subprocess, sys
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIMDIR = os.path.join(ROOT, "simulator")
SIM = os.environ.get("SIM") or os.path.join(SIMDIR, "mayhem_sim")
RULES = os.path.join(SIMDIR, "data", "mayhem_rules.json")

ANVILS = int(os.environ.get("FB_ANVILS", "2"))  # Stat Anvils at full build: ASSUMPTION (Stat Bonus 750 g each, or Stats!)
MAX_COMMON = 2      # at most this many of the champion's commonly built items in a fun build
COMMON = 0.05       # an item is common on a champion when it is in 5%+ of its games
LOW_PICK = 0.02     # a theme augment is taken in under 2% of the champion's games
K_TEAMS = int(os.environ.get("FB_TEAMS", "60"))
T_EVAL = int(os.environ.get("FB_TRIALS", "200"))
T_SEARCH = int(os.environ.get("FB_SEARCH_TRIALS", "120"))
SIZES = (1, 5)

LIST = json.loads(subprocess.run([SIM, "--rules", RULES, "--list", "--json"], capture_output=True, text=True, cwd=SIMDIR).stdout)
ITEMS = {i["key"]: i for i in LIST["items"] if i.get("modeled")}
LEGENDARY = sorted(k for k, i in ITEMS.items() if i.get("slot") == "legendary")
BOOTS = sorted(k for k, i in ITEMS.items() if i.get("slot") == "boots")
KEY_OF_ID = {i["id"]: k for k, i in ITEMS.items()}
AUGS = json.load(open(os.path.join(SIMDIR, "data", "augments.json")))["augments"]
AUG_OF_ID = {a["id"]: k for k, a in AUGS.items()}
NAME = {**{k: i["name"] for k, i in ITEMS.items()}, **{k: a["name"] for k, a in AUGS.items()}}
SHARDS = {k: v for k, v in json.load(open(os.path.join(SIMDIR, "data", "headliners.json")))["augments"].items()
          if v.get("headliner") == "anvil" and v.get("rarity") == "gold"}
NAME.update({k: v["name"] for k, v in SHARDS.items()})


def item_styles(ro):
    """As web/src/lib/champion-page.ts labelStyles(): an item's damage styles, plus tank and enchanter. An AP item with
    some health (ap_tank: Liandry's, Riftmaker, Rylai's, Bloodletter's) is AP, not tank (Nico 2026-12-06: Yunara's
    tank playstyle held one tank item, Titanic Hydra; the rest were AP)."""
    r, out = set(ro or []), []
    if "crit" in r: out.append("crit")
    if r & {"onhit", "ap_onhit"}: out.append("onhit")
    if "lethality" in r: out.append("lethality")
    if r & {"ap", "ap_onhit", "ap_tank"}: out.append("ap")
    if r & {"ad", "ability_ad", "bruiser"} and not r & {"crit", "lethality", "onhit"}: out.append("fighter")
    if "tank" in r: out.append("tank")
    if "support" in r: out.append("enchanter")
    return out


STYLE_ITEMS = {}
for _k in LEGENDARY:
    for _st in item_styles(ITEMS[_k].get("roles") or [ITEMS[_k].get("role")]):
        STYLE_ITEMS.setdefault(_st, set()).add(_k)
POOL = json.load(open(os.path.join(SIMDIR, "data", "augment_pools.json")))["pools"]
ENEMIES = LIST["enemies"]
CHAMPS = {c["id"]: c for c in json.load(open(os.path.join(SIMDIR, "data", "champions.json")))["champions"]}
WEIGHTS = {r: v["weights"] for r, v in json.load(open(os.path.join(ROOT, "web/src/data/item-purpose.json")))["roles"].items()}
METRIC = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
          "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds"}
DD = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/champion.json")),
            key=lambda p: [int(x) for x in p.split("/dd/")[1].split("/")[0].split(".")])[-1]
CID = {k: int(v["key"]) for k, v in json.load(open(DD))["data"].items()}


def run(job):
    """job = (champ, items, augs, extra, team, size, trials, seed) -> summary dict or None."""
    champ, items, augs, extra, team, size, trials, seed = job
    cmd = [SIM, "--rules", RULES, "--champ", champ, "--items", ",".join(items), "--trials", str(trials), "--seed", str(seed),
           "--threads", "1", "--json", "--set", f"team_size={size}"]
    if augs: cmd += ["--augs", ",".join(augs)]
    if extra: cmd += ["--extra-augs", ",".join(extra)]
    if team: cmd += ["--team", ",".join(team)]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=SIMDIR)
    try:
        return json.loads(out.stdout)["builds"][0]["summary"]
    except Exception:
        return None


class Runner:
    def __init__(self, procs):
        self.pool = Pool(procs)
        self.cache = {}

    def many(self, jobs):
        jobs = [(j[0], tuple(j[1]), tuple(j[2]), tuple(j[3]), tuple(j[4]) if j[4] else None, j[5], j[6], j[7]) for j in jobs]
        todo = [j for j in dict.fromkeys(jobs) if j not in self.cache]
        for j, r in zip(todo, self.pool.map(run, todo, chunksize=4)):
            self.cache[j] = r
        return [self.cache[j] for j in jobs]


def score(w, s, ref):
    """Relative change of summary s over ref, in %: the simulator's own objective, damage per second over all the time
    fought (mean_dps), for every role.
    Not damage per fight: in fights that last until you die it doubles with a revive (Hellbent) and rewards Hubris'
    in-fight kill stacks. Not the fitted role score (web/src/data/item-purpose.json): it was fitted on one item's lift at
    a time and carries negative weights (tanks: damage -0.08, mitigated -0.18), so across whole builds it ranked an Amumu
    build first for dealing less damage and mitigating less while healing more. Tanks and supports get a role-job check
    instead (job_loss)."""
    if not s or not ref: return None
    return 100 * (s["mean_dps"] / ref["mean_dps"] - 1) if ref.get("mean_dps") else None


JOB_FLOOR = -15.0  # a fun tank may lose up to 15% of its time alive or damage mitigated before it is penalised
JOB = {"tank": ("time_alive", "damage_mitigated"), "support": ("heal_shield_out", "shielding"), "fighter": ("time_alive",)}


def job_loss(role, s, ref):
    """Worst relative change (%) of the role's job metrics, or None: a fun tank must still tank."""
    keys = JOB.get(role)
    if not keys or not s or not ref: return None
    v = [100 * (s[k] / ref[k] - 1) for k in keys if ref.get(k, 0) > 0]
    return min(v) if v else None


class Champ:
    def __init__(self, name, R):
        self.name, self.R = name, R
        self.id = CID[name]
        self.role = CHAMPS[name]["role"]
        self.w = WEIGHTS.get(self.role) or {"damage": 1.0}
        b = json.load(open(os.path.join(ROOT, "data/cn/builds", f"{self.id}.json")))
        it = b["items"]
        self.pick = {AUG_OF_ID.get(a["id"]): a.get("pick_rate", 0) for a in (b.get("augments") or {}).get("all", [])}
        self.share = {KEY_OF_ID.get(r["items"][0]): r.get("pick_rate", 0) for r in it.get("other") or []}
        self.common = {k for k, v in self.share.items() if k and v >= COMMON}
        core = [KEY_OF_ID[i] for i in ((it.get("core") or [{}])[0].get("items") or []) if i in KEY_OF_ID]
        self.boots = next((KEY_OF_ID[r["items"][0]] for r in it.get("boots") or [] if r["items"][0] in KEY_OF_ID), "berserkers")
        rest = [k for k, _ in sorted(self.share.items(), key=lambda kv: -kv[1]) if k in LEGENDARY and k not in core]
        self.usual_items = [self.boots] + (core + rest)[:5]
        self.pool_all = [a for a in POOL.get(str(self.id)) or [] if a in AUGS and (AUGS[a].get("effects") or AUGS[a].get("stats"))]
        # The perfect combination draws only from augments whose model is checked against the tooltip ("verified"):
        # approximate models (Heavy Is The Crown with 4 Burden stacks always on, Triggered Inferno every 8 s) won the
        # first prototype's augment fill for Akshan, Amumu and Sylas alike while real players take them in 0.2-2.6% of
        # games. A theme may still name an approximate augment; it is marked.
        self.pool = [a for a in self.pool_all if AUGS[a].get("confidence") == "verified" or os.environ.get("FB_APPROX") == "1"]
        self.usual_augs = [a for a, _ in sorted(self.pick.items(), key=lambda kv: -kv[1]) if a in self.pool][:4]

    # --- search on random fights (the simulator's own enemy draw), skirmish and teamfight ---
    def search_jobs(self, items, augs, extra=(), seed=11):
        return [(self.name, items, augs, extra, None, s, T_SEARCH, seed) for s in SIZES]

    def search_score(self, cands, ref):
        """cands: list of (items, augs, extra); score each vs ref summaries (per size) on the search fights."""
        jobs = [j for c in cands for j in self.search_jobs(*c)]
        res = self.R.many(jobs)
        out = []
        for i in range(len(cands)):
            v = [score(self.w, res[i * len(SIZES) + k], ref[k]) for k in range(len(SIZES))]
            if any(x is None for x in v):
                out.append(None); continue
            # tanks, supports, fighters must keep doing their job: each point of job lost past JOB_FLOOR costs 2 points
            j = [job_loss(self.role, res[i * len(SIZES) + k], ref[k]) for k in range(len(SIZES))]
            pen = sum(2 * min(0.0, x - JOB_FLOOR) for x in j if x is not None) / len(SIZES)
            out.append(sum(v) / len(v) + pen)
        return out

    def ref(self, items, augs, extra=()):
        return self.R.many(self.search_jobs(items, augs, extra))

    def fill_augs(self, items, fixed, ref, extra=(), exclude=()):
        augs = list(fixed)
        while len(augs) < 4:
            cands = [a for a in self.pool if a not in augs and a not in exclude]
            sc = self.search_score([(items, augs + [a], extra) for a in cands], ref)
            best = max((s, a) for s, a in zip(sc, cands) if s is not None)
            augs.append(best[1])
        return augs

    def fill_anvils(self, items, augs, ref):
        extra = []
        for _ in range(ANVILS):
            cands = sorted(SHARDS)
            sc = self.search_score([(items, augs, extra + [s]) for s in cands], ref)
            extra.append(max((s, a) for s, a in zip(sc, cands) if s is not None)[1])
        return extra

    def item_search(self, augs, ref, max_common=MAX_COMMON, style=None, flex=1):
        """Greedy 5 legendaries + boots. style: every item but `flex` of them must carry that build style."""
        chosen, ranking = [], {}
        inside = STYLE_ITEMS.get(style, set()) if style else None
        ok = lambda x, rest: inside is None or x in inside or sum(1 for y in rest if y not in inside) < flex
        for slot in range(5):
            n_common = sum(1 for x in chosen if x in self.common)
            cands = [x for x in LEGENDARY if x not in chosen and not (x in self.common and n_common >= max_common) and ok(x, chosen)]
            sc = self.search_score([([self.boots] + chosen + [x], augs, ()) for x in cands], ref)
            good = sorted(((s, x) for s, x in zip(sc, cands) if s is not None), reverse=True)
            if slot == 0: ranking = [x for _, x in good[:20]] + ([x for _, x in good[20:] if x in inside][:10] if inside else [])
            chosen.append(good[0][1])
        # one swap pass over the 20 best openers
        for i in range(5):
            rest = chosen[:i] + chosen[i + 1:]
            n_common = sum(1 for x in rest if x in self.common)
            cands = [x for x in ranking if x not in rest and not (x in self.common and n_common >= max_common) and ok(x, rest)]
            sc = self.search_score([([self.boots] + rest[:i] + [x] + rest[i:], augs, ()) for x in cands], ref)
            best = max(((s, x) for s, x in zip(sc, cands) if s is not None), default=None)
            if best: chosen = rest[:i] + [best[1]] + rest[i:]
        sc = self.search_score([([b] + chosen, augs, ()) for b in BOOTS], ref)
        boots = max((s, b) for s, b in zip(sc, BOOTS) if s is not None)[1]
        return [boots] + chosen

    def perfect(self, items, theme, ref):
        augs = self.fill_augs(items, theme, ref)
        return augs, self.fill_anvils(items, augs, ref)

    def themes_auto(self, n=4):
        """Screen low-pick pool augments: best 3-item fun core with the augment alone, vs the usual build's ref."""
        ref = self.ref(self.usual_items, self.usual_augs)
        low = [a for a in self.pool if self.pick.get(a, 0) < LOW_PICK]
        res = []
        for a in low:
            chosen = []
            for _ in range(3):
                n_common = sum(1 for x in chosen if x in self.common)
                cands = [x for x in LEGENDARY if x not in chosen and not (x in self.common and n_common >= MAX_COMMON)]
                sc = self.search_score([([self.boots] + chosen + [x], [a], ()) for x in cands], ref)
                chosen.append(max((s, x) for s, x in zip(sc, cands) if s is not None)[1])
            s = self.search_score([([self.boots] + chosen, [a], ())], ref)[0]
            # the same 3 items without the augment: what the augment itself adds to that core
            s0 = self.search_score([([self.boots] + chosen, [], ())], ref)[0]
            res.append({"aug": a, "core": chosen, "score": s, "aug_adds": None if s is None or s0 is None else s - s0})
            print(f"  screen {a:28s} {s:7.1f} (augment adds {res[-1]['aug_adds']:+.1f})  {chosen}", file=sys.stderr, flush=True)
        res.sort(key=lambda r: -(r["score"] or -1e9))
        return res


def mean_job(role, rows, refs):
    v = [x for x in (job_loss(role, a, b) for a, b in zip(rows, refs)) if x is not None]
    return round(sum(v) / len(v), 1) if v else None


def situations(champ, seed=5):
    rnd = random.Random(seed)
    pool = [e for e in ENEMIES if e["id"] != champ]
    teams = []
    for _ in range(K_TEAMS):
        left, team = list(pool), []
        while len(team) < 5:
            tot = sum(e["weight"] for e in left)
            r, acc = rnd.random() * tot, 0
            for e in left:
                acc += e["weight"]
                if acc >= r: break
            team.append(e); left.remove(e)
        teams.append(team)
    return [(t, s) for t in teams for s in SIZES]


def describe(team):
    n = len(team)
    return {"hp": sum(e["hp"] for e in team) / n, "armor": sum(e["armor"] for e in team) / n, "mr": sum(e["mr"] for e in team) / n,
            "phys": sum(e["phys_share"] for e in team) / n, "cc": sum(e["cc"] for e in team) / n}


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(p * (len(v) - 1)))]


def evaluate(C, builds, sits, seed=21):
    """builds: name -> (items, augs, extra). Returns name -> per-situation summaries (same fights for all)."""
    out = {}
    for name, (items, augs, extra) in builds.items():
        out[name] = C.R.many([(C.name, items, augs, extra, [e["id"] for e in t], s, T_EVAL, seed) for t, s in sits])
    return out


def ceiling_stats(C, res, base, name, sits, boot=1000):
    g = [score(C.w, a, b) for a, b in zip(res[name], res[base])]
    keep = [(x, s) for x, s in zip(g, sits) if x is not None]
    g = [x for x, _ in keep]
    rnd = random.Random(3)
    bs = sorted(pct([rnd.choice(g) for _ in g], 0.95) for _ in range(boot))
    top = sorted(keep, key=lambda kv: -kv[0])[:max(1, len(keep) // 20)]
    feat_all = [describe(t) | {"size": s} for _, (t, s) in keep]
    feat_top = [describe(t) | {"size": s} for _, (t, s) in top]
    avg = lambda rows, k: sum(r[k] for r in rows) / len(rows)
    return {"mean": sum(g) / len(g), "p95": pct(g, 0.95), "p95_lo": bs[int(0.025 * boot)], "p95_hi": bs[int(0.975 * boot)],
            "p50": pct(g, 0.5), "p5": pct(g, 0.05), "win_share": sum(1 for x in g if x > 0) / len(g), "n": len(g),
            "top_situations": {k: round(avg(feat_top, k), 2) for k in ("hp", "armor", "mr", "phys", "cc", "size")},
            "all_situations": {k: round(avg(feat_all, k), 2) for k in ("hp", "armor", "mr", "phys", "cc", "size")}}


def own_style(C, builds):
    """The champion's own playstyle among the searched ones: the style build sharing 3+ legendaries with the usual build,
    else the style most of the usual legendaries carry (3+), else None (e.g. enchanters, whose style isn't searched)."""
    usual = set(C.usual_items[1:])
    styles = {k: b for k, b in builds.items() if k.startswith("style:")}
    ov = sorted(((len(set(b[0][1:]) & usual), k) for k, b in styles.items()), reverse=True)
    if ov and ov[0][0] >= 3: return ov[0][1]
    n = {}
    for x in usual:
        for st in item_styles(ITEMS[x].get("roles") or [ITEMS[x].get("role")]) if x in ITEMS else []:
            if f"style:{st}" in styles: n[f"style:{st}"] = n.get(f"style:{st}", 0) + 1
    best = max(n.items(), key=lambda kv: kv[1], default=(None, 0))
    return best[0] if best[1] >= 3 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("champ")
    ap.add_argument("--themes", default="", help="comma list of theme augment sets joined by + (skips the screen)")
    ap.add_argument("--builds", default="", help="explicit candidates: label=item,item,...:aug,aug;label2=... (augments and anvils are completed)")
    ap.add_argument("--styles", default="", help="comma list of build styles (ap, onhit, crit, lethality, fighter, tank, enchanter): each gets its best style-locked build")
    ap.add_argument("--items-only", action="store_true", help="also the unconstrained off-meta item search")
    ap.add_argument("--no-screen", action="store_true", help="no automatic theme screen when --themes is empty")
    ap.add_argument("--theme-common", type=int, default=MAX_COMMON, help="commonly built items a theme build may keep (5: any; combo playstyles)")
    ap.add_argument("--auto", type=int, default=3, help="best screened single themes to keep")
    ap.add_argument("--out", default=os.path.join(ROOT, "research/fun-builds/out"))
    ap.add_argument("--procs", type=int, default=os.cpu_count() or 4)
    a = ap.parse_args()
    R = Runner(a.procs)
    C = Champ(a.champ, R)
    print(f"{C.name} ({C.role}) usual {C.usual_items} {C.usual_augs}; common {sorted(C.common)}", file=sys.stderr)
    ref_typ = C.ref(C.usual_items, C.usual_augs)
    # the usual build's own perfect combination (like for like)
    u_augs, u_anv = C.perfect(C.usual_items, [], ref_typ)
    builds = {"usual": (C.usual_items, C.usual_augs, []), "usual_best": (C.usual_items, u_augs, u_anv)}
    print(f"  usual_best: {u_augs} {u_anv}", file=sys.stderr, flush=True)
    ref = C.ref(*builds["usual_best"])
    themes = [t.split("+") for t in a.themes.split(",") if t]
    screen = []
    if not themes and not a.no_screen:
        screen = C.themes_auto()
        top = [r["aug"] for r in screen[:a.auto]]
        themes = [[x] for x in top] + [[top[i], top[j]] for i in range(len(top)) for j in range(i + 1, len(top))]
    if a.items_only: themes.append([])  # no theme: off-meta items only (the simulator's raw favourite; see README)
    for th in themes:
        items = C.item_search(th, ref, max_common=a.theme_common)
        augs, anv = C.perfect(items, th, ref)
        items = C.item_search(augs, ref, max_common=a.theme_common)  # re-search items with the full augment set
        anv = C.fill_anvils(items, augs, ref)
        label = "+".join(th) or "items-only"
        builds[f"fun:{label}"] = (items, augs, anv)
        if len(th) == 2:
            # Risk of a combo: the same items when only one of the pair shows up (the other slot gets the best fill).
            for keep in th:
                part = C.fill_augs(items, [x for x in augs if x not in th or x == keep], ref, exclude=th)
                builds[f"only:{keep}|{label}"] = (items, part, anv)
        print(f"  {label}: {items} {augs} {anv}", file=sys.stderr, flush=True)
    for st in [x for x in a.styles.split(",") if x]:
        items = C.item_search([], ref, max_common=5, style=st)          # augment-free style core
        augs, anv = C.perfect(items, [], ref)
        items = C.item_search(augs, ref, max_common=5, style=st)        # re-search with its augments
        anv = C.fill_anvils(items, augs, ref)
        builds[f"style:{st}"] = (items, augs, anv)
        print(f"  style {st}: {items} {augs} {anv}", file=sys.stderr, flush=True)
    for spec in [x for x in a.builds.split(";") if x]:
        label, rest = spec.split("=", 1)
        it, _, au = rest.partition(":")
        items = it.split(",")
        th = [x for x in au.split(",") if x]
        augs, anv = C.perfect(items, th, ref)
        builds[f"fun:{label}"] = (items, augs, anv)
        print(f"  {label}: {items} {augs} {anv}", file=sys.stderr, flush=True)
    # Like for like on items too: each style's items are searched, so the comparison line is the usual playstyle with
    # its items searched the same way (when that beats the usual items). Against the fixed usual items, half of all
    # styles came out "ahead" in the first all-champion run only because their items were tuned and the usual ones weren't.
    base, own = "usual_best", own_style(C, builds)
    if own:
        sb, so = C.search_score([builds["usual_best"], builds[own]], ref)
        if sb is not None and so is not None and so > sb: base = own
    print(f"  reference: {base} (own style {own})", file=sys.stderr, flush=True)
    # what each fun build's theme augments add: the same items with them swapped for the usual build's best fill
    theme_adds = {}
    for name, (items, augs, anv) in builds.items():
        if name.startswith("only:"): continue
        th = [x for x in augs if x in (name.split(":", 1)[1].split("+") if ":" in name else [])]
        if not th: continue
        base_augs = [x for x in augs if x not in th]
        base_augs = C.fill_augs(items, base_augs, ref) if len(base_augs) < 4 else base_augs
        w, wo = C.search_score([(items, augs, anv), (items, base_augs, anv)], ref)
        theme_adds[name] = {"without": base_augs, "adds": None if w is None or wo is None else round(w - wo, 1)}
    sits = situations(C.name)
    res = evaluate(C, builds, sits)
    null = evaluate(C, {"reference@seed2": builds[base]}, sits, seed=99)
    res.update(null)
    report = {"champion": C.name, "role": C.role, "anvils": ANVILS, "teams": K_TEAMS, "sizes": SIZES, "trials": T_EVAL,
              "screen": screen, "reference": base, "own_style": own, "builds": {}}
    for name, (items, augs, extra) in builds.items():
        st = ceiling_stats(C, res, base, name, sits) if name != base else None
        mean_raw = {"dps": sum(s["mean_dps"] for s in res[name] if s) / len([s for s in res[name] if s])} | {k: sum(s[METRIC[k]] for s in res[name] if s) / len([s for s in res[name] if s]) for k in ("damage", "alive", "healing", "shielding", "heal_shield_out", "mitigated")}
        report["builds"][name] = {"items": items, "augments": augs, "anvils": extra,
                                  "names": {"items": [NAME[x] for x in items], "augments": [NAME[x] for x in augs], "anvils": [NAME[x] for x in extra]},
                                  "off_meta_items": [x for x in items[1:] if x not in C.common],
                                  "item_share": {x: round(C.share.get(x, 0), 4) for x in items},
                                  "aug_pick": {x: round(C.pick.get(x, 0), 4) for x in augs},
                                  "vs_usual_best": st, "raw": mean_raw, "theme": theme_adds.get(name), "approx_augments": [x for x in augs if AUGS.get(x, {}).get("confidence") != "verified"],
                                  "job_loss": None if name == base else mean_job(C.role, res[name], res[base])}
    report["noise_floor_p95"] = nf = ceiling_stats(C, res, base, "reference@seed2", sits)["p95"]
    for name, b in report["builds"].items():
        st = b["vs_usual_best"]
        if not st or name == base or not name.startswith(("fun:", "style:")): continue
        if st["mean"] > nf and st["win_share"] >= 0.8: v = "tech"           # ahead on average: a Tier List Tech question, needs real games
        elif st["p95_lo"] > nf: v = "high-ceiling"                          # behind on average, ahead in its best 5% of matchups
        elif st["p95"] > -nf: v = "close"                                   # its best matchups reach the usual build, within noise
        else: v = "behind"
        if b["theme"] and (b["theme"]["adds"] or 0) <= nf: v += ", theme unused"
        if b.get("job_loss") is not None and b["job_loss"] < JOB_FLOOR: v += ", gives up its role job"
        b["verdict"] = v
    os.makedirs(a.out, exist_ok=True)
    json.dump(report, open(os.path.join(a.out, f"{C.name}.json"), "w"), indent=1)
    for name, b in report["builds"].items():
        st = b["vs_usual_best"]
        if st: print(f"{name:40s} [{b.get('verdict', '')}] theme {b['theme'] and b['theme']['adds']} job {b.get('job_loss')} mean {st['mean']:+6.1f}%  p95 {st['p95']:+6.1f}% [{st['p95_lo']:+.1f},{st['p95_hi']:+.1f}]  wins {st['win_share']:.0%}  {b['names']['items']} {b['names']['augments']} {b['names']['anvils']}")
    print(f"noise floor p95: {report['noise_floor_p95']:+.1f}%")


if __name__ == "__main__":
    main()
