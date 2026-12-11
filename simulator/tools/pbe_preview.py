"""PBE build preview: run the PBE patch's numbers through the simulator and the build engine's data before patch day
(Nico 2026-11-28: "see if it can use PBE data"; get the engine ready for the patch and flag what will break).

Compares the simulator's live game data (data/) with the PBE patch (data/pbe/, refreshed by tools/refresh_pbe.sh) and:
  1. lists every item, champion, augment and augment-pool change the simulator can see;
  2. re-runs the best-build search (mayhem_sim --champ) on live and PBE numbers for each champion a change touches,
     plus that champion's live best build on PBE numbers (the change alone, same build);
  3. re-runs the pen and shred breakpoints the engine uses (research/item-timing/pen_breakpoints.py, penSecond) for
     the rows a change touches, and lists the clear breakpoints that would appear, move or vanish;
  4. checks the build engine's data for what a patch day would trip on: new augments without a name, icon or
     simulator effect, removed augments still named in engine data, changed items the engine has rules for, champions
     whose "{live}+" numbers will start fresh (lib/pool-change.ts), and PBE tracker changes the simulator can't see.
Everything here is an estimate: the PBE can still change, and server-side Mayhem modifiers (damage dealt/taken) are
not in the client files, so they only arrive with the patch notes (data/official/patch_notes.py on patch day).
Nothing on live tabs or apps reads this; it is for the PBE tab and for getting patch day right.

    python3 simulator/tools/pbe_preview.py [--all] [--procs 4] [--out data/pbe/build-preview.json]
        [--md research/pbe-preview/latest.md] [--live-data DIR --pbe-data DIR]
--all re-runs every champion's best build (about 20 minutes on 4 cores) instead of only the touched ones.
Needs the native simulator: make -C simulator mayhem_sim.
"""
import glob
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
SIMDIR = os.path.dirname(HERE)
ROOT = os.path.dirname(SIMDIR)
SIM = os.path.join(SIMDIR, "mayhem_sim")
LIVE, PBE = os.path.join(SIMDIR, "data"), os.path.join(SIMDIR, "data", "pbe")
# --live-data / --pbe-data DIR compare two other game-data folders (a backtest: last patch's PBE vs what shipped).
# The simulator's --game-data for each side (None = its default, the live data next to the rules file)
LIVE_ARG, PBE_ARG = None, "data/pbe"
if "--live-data" in sys.argv:
    LIVE = LIVE_ARG = os.path.abspath(sys.argv[sys.argv.index("--live-data") + 1])
if "--pbe-data" in sys.argv:
    PBE = PBE_ARG = os.path.abspath(sys.argv[sys.argv.index("--pbe-data") + 1])
SEED = "7"
# Pen/shred items the engine's penSecond rule reads (research/item-timing/pen_breakpoints.py PEN)
PEN_STAT = {3135: "mr", 3137: "mr", 8010: "mr", 3036: "armor", 3033: "armor", 6694: "armor", 3302: "armor", 3071: "armor"}
# Engine data files keyed by augment or item ids/names: what a removed or changed one could leave stale
ENGINE_DATA = sorted(glob.glob(os.path.join(ROOT, "web", "src", "data", "*.json"))) + [
    os.path.join(ROOT, "data", "augment-items.json"), os.path.join(ROOT, "data", "item-fit.json")]
ENGINE_CODE = sorted(glob.glob(os.path.join(ROOT, "web", "src", "lib", "engine", "*.ts")))
HISTORY_FILES = {"augment-names.json", "augment-large-icons.json", "descriptions.json"}
ORD = {1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th", 6: "6th"}
SKIP_KEYS = {"built_at", "note", "notes", "_note", "meta", "confidence"}


def load(d, name):
    with open(os.path.join(d, name + ".json"), encoding="utf-8") as f:
        return json.load(f)


def rel(path):
    return os.path.relpath(path, ROOT)


def deep_diff(a, b, path=""):
    """[(path, live, pbe)] for every leaf that differs; notes and build stamps don't count."""
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for k in sorted(set(a) | set(b), key=str):
            if k in SKIP_KEYS:
                continue
            p = f"{path}.{k}" if path else str(k)
            if k not in a or k not in b:
                out.append((p, a.get(k), b.get(k)))
            else:
                out += deep_diff(a[k], b[k], p)
        return out
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b) and all(isinstance(x, dict) for x in a + b):
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in deep_diff(x, y, f"{path}[{i}]")]
    return [] if a == b else [(path, a, b)]


def short(v):
    s = json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v
    return s if len(s) <= 80 else s[:77] + "..."


def modeled(aug):
    return bool(aug.get("stats") or aug.get("effects")) and not str(aug.get("note", "")).startswith("No effect")


def sim(champ, game_data=None, items=None, augs=None):
    cmd = [SIM, "--champ", champ, "--json", "--seed", SEED]
    if items:
        cmd += ["--items", ",".join(items)]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    if game_data:
        cmd += ["--game-data", game_data]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=SIMDIR)
    try:
        b = json.loads(out.stdout)["builds"][0]
        return {"items": b["build"]["items"], "augments": b["build"]["augments"], "dps": b["summary"]["mean_dps"],
                "ci95": b["summary"].get("ci95", 0.0)}
    except (ValueError, KeyError, IndexError):
        return None


def champ_job(name):
    live = sim(name, LIVE_ARG)
    pbe = sim(name, PBE_ARG)
    if not live or not pbe:
        return {"champion": name, "error": "simulator run failed"}
    same = sim(name, PBE_ARG, live["items"], live["augments"])
    changed = sorted(pbe["items"]) != sorted(live["items"]) or sorted(pbe["augments"]) != sorted(live["augments"])
    r = {"champion": name, "live": live, "pbe": pbe,
         "same_build_pbe_dps": same["dps"] if same else None,
         "change_alone_pct": round(100 * (same["dps"] / live["dps"] - 1), 2) if same and live["dps"] else None}
    # A different best build counts only when it beats the live build on PBE numbers by more than the noise
    r["best_build_changes"] = bool(changed and same and pbe["dps"] - same["dps"] > pbe["ci95"] + same["ci95"])
    return r


# The site's own builds on PBE numbers (Nico 2026-12-01: "re-run default builds with the simulator on PBE data so the PBE
# tab shows which builds change next patch"). Each champion page build tab (web/scripts/dump-site-builds.ts: boots, core,
# the two after it) is simulated as build_verdicts.py compares builds: six items, 5-enemy fights at level 17, the role
# score over UT_SEEDS seeds (role weights web/src/data/item-purpose.json; enchanter builds as support, tank as tank),
# live and PBE numbers on the same seeds, so a build nothing touches scores exactly 0.
SITE_TRIALS = "300"
SITE_SEEDS = [7, 8, 9, 10]
SITE_LEVEL = 17
MIN_AUG_PICKS = 200  # an augment case needs this many of the champion's live-patch picks (build_verdicts.py pools)


# The role whose weights score a damage tab's own change when the champion's role is support or tank.
DAMAGE_ROLE = {"crit": "marksman", "onhit": "marksman", "lethality": "assassin", "ap": "mage", "fighter": "fighter"}


def own_role(style, role):
    """The role that scores a tab's own change: a damage tab (crit, on-hit, lethality, AP, fighter) on a support or tank
    champion takes its damage role, since the support weights count damage against a build."""
    return DAMAGE_ROLE[style] if role in ("support", "tank") and style in DAMAGE_ROLE else role


def site_summary(task):
    """task = (champion, item keys, augment key or None, game data or None, seed) -> (task, simulator summary)."""
    champ, items, aug, game_data, seed = task
    cmd = [SIM, "--champ", champ, "--items", ",".join(items), "--trials", SITE_TRIALS, "--seed", str(seed), "--json",
           "--set", f"level={SITE_LEVEL},enemy_level={SITE_LEVEL},team_size=5"]
    if aug:
        cmd += ["--augs", aug]
    if game_data:
        cmd += ["--game-data", game_data]
    out = subprocess.run(cmd, capture_output=True, text=True, cwd=SIMDIR)
    try:
        return task, json.loads(out.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError):
        return task, None


def mean_se(v):
    m = sum(v) / len(v)
    se = (sum((x - m) ** 2 for x in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else 0.0
    return m, se


def site_case(champ, builds, aug, runs, score, need):
    """One champion (and augment) case from its simulated runs: each build's change on PBE numbers, and each other
    tab's lead over the default tab on live and on PBE numbers. A change counts when it clears need(se) (1%, or twice
    the seed noise): the smallest gap at which the simulator orders items the way real games do (upgrade_timing.py)."""
    out = []
    d = builds[0]
    for b in builds:
        lv = [runs.get((b["i"], aug, "live", s)) for s in SITE_SEEDS]
        pv = [runs.get((b["i"], aug, "pbe", s)) for s in SITE_SEEDS]
        if not all(lv) or not all(pv):
            out.append({**b["out"], "error": "simulator run failed"})
            continue
        ch, se = mean_se([score(a, p, b["own_role"]) for a, p in zip(lv, pv)])
        row = {**b["out"], "change_pct": round(ch, 2), "change_se": round(se, 2), "change_counts": abs(ch) > need(se)}
        if b is not d:
            dl = [runs.get((d["i"], aug, "live", s)) for s in SITE_SEEDS]
            dp = [runs.get((d["i"], aug, "pbe", s)) for s in SITE_SEEDS]
            if all(dl) and all(dp):
                ll, lse = mean_se([score(a, p, b["role"]) for a, p in zip(dl, lv)])
                pl, pse = mean_se([score(a, p, b["role"]) for a, p in zip(dp, pv)])
                sh, sse = mean_se([score(a2, p2, b["role"]) - score(a1, p1, b["role"])
                                   for a1, p1, a2, p2 in zip(dl, lv, dp, pv)])
                verdict = lambda m, e: "this" if m > need(e) else "default" if m < -need(e) else "close"  # noqa: E731
                row["vs_default"] = {"live": round(ll, 1), "pbe": round(pl, 1), "shift": round(sh, 2), "shift_se": round(sse, 2),
                                     # a damage tab on a support or tank champion shares no yardstick with the
                                     # default (Senna's crit tab "gained" on her enchanter default after the Big Shot nerf)
                                     "shift_counts": abs(sh) > need(sse) and b["own_role"] == b["role"],
                                     "live_winner": verdict(ll, lse), "pbe_winner": verdict(pl, pse)}
        out.append(row)
    return out


def site_builds(path, champs_l, changed_items, changed_aug_keys, augs_l, augs_p, pools_l, pools_p, own, everyone, procs):
    """Every touched champion's site builds on live and PBE numbers (module note above SITE_TRIALS). Touched: its own
    numbers changed, an item in one of its build tabs changed, or a changed augment it takes (MIN_AUG_PICKS+ picks on
    the live patch) has a simulator effect; that augment's case runs every tab holding it."""
    sys.path.insert(0, os.path.join(ROOT, "research", "build-verdicts"))
    import build_verdicts as bv  # its role score and build roles, so the PBE tab and the locked verdicts score alike
    lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=SIMDIR).stdout)
    key = {i["id"]: i["key"] for i in lst["items"] if i.get("modeled")}
    sim_id = {c["id"].lower(): c["id"] for c in champs_l["champions"]}
    crole = {c["id"].lower(): c.get("role") for c in champs_l["champions"]}
    site = json.load(open(path, encoding="utf-8"))["champions"]
    patches = sorted((p for p in os.listdir(os.path.join(ROOT, "data", "aramhex", "patches")) if p[0].isdigit()),
                     key=lambda p: [int(x) for x in p.split(".")])
    picks_file = os.path.join(ROOT, "data", "aramhex", "patches", patches[-1], "augments.json")
    picks = json.load(open(picks_file)) if os.path.exists(picks_file) else {}
    aug_id = {k: (augs_p.get(k) or augs_l.get(k))["id"] for k in changed_aug_keys}
    todo, cases = [], []
    for alias, c in sorted(site.items()):
        champ = sim_id.get(alias.lower())
        if not champ:
            continue
        builds = []
        for i, b in enumerate(c["builds"]):
            items = [key.get(x) or key.get(x % 10000) for x in b["items"]]
            if len(b["items"]) < 5 or not all(items):
                continue
            role = (bv.STYLE_ROLE.get(b["style"]) or bv.STYLE_ROLE.get(c["builds"][0]["style"]) or crole.get(alias.lower()) or "")
            # A tab's own change is scored by its own kind of build: a crit or AP tab on a tank or enchanter champion
            # is a damage build, and the support weights (which count damage against a build, Senna's crit tab with
            # the Big Shot nerf read +4.6%) would turn its losses into gains. Tab against default keeps one shared role.
            builds.append({"i": i, "keys": items, "role": role, "own_role": own_role(b["style"], role),
                           "out": {"style": b["style"], "default": b["default"], "niche": b["niche"], "items": b["items"]}})
        if not builds or not builds[0]["out"]["default"]:
            continue
        cid = str(c.get("id"))
        champ_picks = {}
        for t, v in (picks.get(cid) or {}).items():
            k = bv.key_of(int(t)) if t.isdigit() else None
            if k:
                champ_picks[k] = champ_picks.get(k, 0) + v[0]
        in_pool = set(pools_l.get(cid, [])) | set(pools_p.get(cid, []))
        augs = [a for a in sorted(changed_aug_keys) if a in in_pool and champ_picks.get(a, 0) >= MIN_AUG_PICKS]
        hit = champ in own or any(set(b["keys"]) & changed_items for b in builds)
        if everyone or hit:
            cases.append((alias, c, champ, builds, None))
        cases += [(alias, c, champ, builds, a) for a in augs]
    for alias, c, champ, builds, aug in cases:
        for b in builds:
            for side, gd in (("live", LIVE_ARG), ("pbe", PBE_ARG)):
                todo += [((champ, tuple(b["keys"]), aug, gd, s), (alias, b["i"], aug, side, s)) for s in SITE_SEEDS]
    print(f"pbe_preview: site builds: {len(cases)} cases ({len({c[0] for c in cases})} champions), {len(todo)} runs", flush=True)
    runs = {}
    with Pool(procs) as pool:
        for (task, s), tag in zip(pool.imap(site_summary, [t for t, _ in todo], chunksize=8), (g for _, g in todo)):
            runs[tag] = s
    out = []
    for alias, c, champ, builds, aug in cases:
        mine = {k[1:]: v for k, v in runs.items() if k[0] == alias}
        rows = site_case(champ, builds, aug, mine, bv.score, lambda se: max(FLOOR_PCT, 2 * (se or 0)))
        d = rows[0]
        moved = [r for r in rows if r.get("change_counts") or (r.get("vs_default") or {}).get("shift_counts")]
        overtakes = [r["style"] for r in rows[1:] if (r.get("vs_default") or {}).get("pbe_winner") == "this"
                     and r["vs_default"]["live_winner"] != "this"]
        falls = [r["style"] for r in rows[1:] if (r.get("vs_default") or {}).get("live_winner") == "this"
                 and r["vs_default"]["pbe_winner"] != "this"]
        out.append({"champion": alias, "name": c.get("name") or alias, "id": c.get("id"),
                    "augment": {"key": aug, "id": aug_id[aug], "name": (augs_p.get(aug) or augs_l.get(aug))["name"]} if aug else None,
                    "builds": rows, "default_change_pct": d.get("change_pct"), "moves": bool(moved),
                    "overtakes_default": overtakes, "falls_behind_default": falls})
    return out


# A whole build's change counts from 1% (upgrade_timing.FLOOR: under it the simulator orders items no better than a coin
# flip against real games) or twice its seed noise.
FLOOR_PCT = 1.0


def dump_site_builds():
    """The champion pages' build tabs (web/scripts/dump-site-builds.ts) in a temp file, or None without web/node_modules."""
    web = os.path.join(ROOT, "web")
    if not os.path.isdir(os.path.join(web, "node_modules")):
        return None
    import tempfile
    path = os.path.join(tempfile.mkdtemp(prefix="pbe-preview-"), "site-builds.json")
    r = subprocess.run(["npx", "vite-node", "--config", "vitest.config.ts", "scripts/dump-site-builds.ts", path], cwd=web,
                       capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(path):
        print("pbe_preview: dump-site-builds failed:", (r.stderr or r.stdout)[-2000:], flush=True)
        return None
    return path


def pen_job(args):
    """One breakpoint row on live and on PBE numbers, in the same run (the saved live file can be older than today's
    builds data, so it is no fair control)."""
    import pen_breakpoints
    pen_breakpoints.GAME_DATA = ["--game-data", LIVE_ARG] if LIVE_ARG else []
    live = pen_breakpoints.job(args)
    pen_breakpoints.GAME_DATA = ["--game-data", PBE_ARG]
    return live, pen_breakpoints.job(args)


def clear_slots(row, typical, role):
    """The slots make_pen_data.py would keep for this row: same damage type as the planned item, above typical."""
    st = PEN_STAT[row["pen"]]
    want = {"ap"} if st == "mr" else {"ad", "crit", "lethality", "ability_ad", "onhit"}
    out = {}
    for s in range(1, 7):
        planned = row["core"][s - 1] if len(row["core"]) >= s else None
        w = (row.get("wins_from") or {}).get(str(s), (row.get("wins_from") or {}).get(s))
        if planned is not None and role.get(planned, set()) & want and w is not None and w > typical[st][s - 1]:
            out[s] = w
    return out


def mentions(paths, needles):
    """{needle: [file, ...]} for each needle (id or name string) found in the files."""
    hits = {n: [] for n in needles}
    for p in paths:
        try:
            text = open(p, encoding="utf-8").read()
        except OSError:
            continue
        for n in needles:
            if not n:
                continue
            if n.isdigit():  # an id: a quoted key/value, a list element, or a bare number in engine code
                pat = rf'"{n}"|[\[,]\s*{n}\s*[,\]]' + (rf"|\b{n}\b" if p.endswith(".ts") else "")
                found = re.search(pat, text) is not None
            else:
                found = n in text
            if found:
                hits[n].append(rel(p))
    return {n: v for n, v in hits.items() if v}


def aramhex_history(aug_id):
    """[(patch, picks)] for the AramHex patches whose augment table has this augment."""
    out = []
    for d in sorted(glob.glob(os.path.join(ROOT, "data", "aramhex", "patches", "*", "augments.json"))):
        try:
            rows = json.load(open(d))
        except (OSError, ValueError):
            continue
        g = sum(v[0] for champ in rows.values() for k, v in champ.items() if k == str(aug_id))
        if g:
            out.append((os.path.basename(os.path.dirname(d)), g))
    return out


def fresh_start_champions(removed_ids, live_patch):
    """Champions lib/pool-change.ts will keep on the live patch alone: 5%+ of their live picks on removed augments."""
    path = os.path.join(ROOT, "data", "aramhex", "patches", live_patch, "augments.json")
    if not removed_ids or not os.path.exists(path):
        return []
    ids = json.load(open(os.path.join(ROOT, "web", "src", "data", "champion-ids.json")))
    alias = {str(v): k for k, v in ids.items()}
    out = []
    for cid, rows in json.load(open(path)).items():
        tot = sum(v[0] for v in rows.values())
        lost = sum(v[0] for k, v in rows.items() if k in removed_ids)
        if tot and lost / tot >= 0.05 and cid in alias:
            out.append({"champion": alias[cid], "share": round(lost / tot, 3)})
    return sorted(out, key=lambda r: -r["share"])


def main():
    argv = sys.argv[1:]
    opt = lambda k, d: argv[argv.index(k) + 1] if k in argv else d  # noqa: E731
    out_path = opt("--out", os.path.join(ROOT, "data", "pbe", "build-preview.json"))
    md_path = opt("--md", os.path.join(ROOT, "research", "pbe-preview", "latest.md"))
    procs = int(opt("--procs", "4"))
    if not os.path.exists(SIM):
        sys.exit("pbe_preview: build the simulator first (make -C simulator mayhem_sim)")

    items_l, items_p = load(LIVE, "items"), load(PBE, "items")
    champs_l, champs_p = load(LIVE, "champions"), load(PBE, "champions")
    augs_l, augs_p = load(LIVE, "augments")["augments"], load(PBE, "augments")["augments"]
    pools_l, pools_p = load(LIVE, "augment_pools")["pools"], load(PBE, "augment_pools")["pools"]
    versions = {"live": items_l["meta"].get("game_version"), "pbe": items_p["meta"].get("game_version")}

    # 1. What the simulator sees change
    il, ip = items_l["items"], items_p["items"]
    item_changes = []
    for k in sorted(set(il) | set(ip)):
        if k not in ip or k not in il:
            item_changes.append({"key": k, "id": (il.get(k) or ip.get(k))["id"], "name": (il.get(k) or ip.get(k))["name"],
                                 "kind": "removed" if k not in ip else "new"})
            continue
        d = deep_diff(il[k], ip[k])
        if d:
            item_changes.append({"key": k, "id": il[k]["id"], "name": il[k]["name"], "kind": "changed",
                                 "lines": [f"{p}: {short(a)} -> {short(b)}" for p, a, b in d]})
    cl = {c["name"]: c for c in champs_l["champions"]}
    cp = {c["name"]: c for c in champs_p["champions"]}
    champ_changes = []
    for n in sorted(set(cl) | set(cp)):
        if n not in cl or n not in cp:
            champ_changes.append({"champion": n, "kind": "removed" if n not in cp else "new"})
            continue
        d = deep_diff(cl[n], cp[n])
        if d:
            champ_changes.append({"champion": n, "kind": "changed", "lines": [f"{p}: {short(a)} -> {short(b)}" for p, a, b in d]})
    aug_changes = []
    for k in sorted(set(augs_l) | set(augs_p)):
        a = augs_l.get(k) or augs_p.get(k)
        if k not in augs_l or k not in augs_p:
            aug_changes.append({"key": k, "id": a["id"], "name": a["name"], "kind": "new" if k not in augs_l else "removed",
                                "modeled": modeled(augs_p.get(k) or a), "note": (augs_p.get(k) or a).get("note")})
            continue
        d = deep_diff(augs_l[k], augs_p[k])
        if d:
            aug_changes.append({"key": k, "id": a["id"], "name": a["name"], "kind": "changed", "modeled": modeled(augs_p[k]),
                                "lines": [f"{p}: {short(x)} -> {short(y)}" for p, x, y in d]})
    pool_moves = {}
    for cid in set(pools_l) | set(pools_p):
        for k in set(pools_p.get(cid, [])) - set(pools_l.get(cid, [])):
            pool_moves.setdefault(k, {"gained": 0, "lost": 0})["gained"] += 1
        for k in set(pools_l.get(cid, [])) - set(pools_p.get(cid, [])):
            pool_moves.setdefault(k, {"gained": 0, "lost": 0})["lost"] += 1

    # 2. Champions a change touches: their own numbers, an item or augment in their simulated best build, or a modeled
    # augment entering or leaving their pool
    best = {c["champion"]: c for c in json.load(open(os.path.join(SIMDIR, "viewer", "replay-data", "best-builds.json")))["champions"]}
    changed_items = {c["key"] for c in item_changes}
    changed_augs = {c["key"] for c in aug_changes if c["kind"] == "changed" or c["modeled"]}
    id_to_name = {str(c["id"]): c["name"] for c in champs_l["champions"]}
    touched = {c["champion"] for c in champ_changes if c["kind"] == "changed"}
    for name, b in best.items():
        if set(b["build"]["items"]) & changed_items or set(b["build"]["augments"]) & changed_augs:
            touched.add(b.get("name") or name)
    for cid in set(pools_l) | set(pools_p):
        if (set(pools_l.get(cid, [])) ^ set(pools_p.get(cid, []))) & changed_augs and cid in id_to_name:
            touched.add(id_to_name[cid])
    run = sorted(cl) if "--all" in argv else sorted(touched & set(cl))
    print(f"pbe_preview: {versions['live']} -> {versions['pbe']}: {len(item_changes)} item, {len(champ_changes)} champion, "
          f"{len(aug_changes)} augment changes; simulating {len(run)} champions", flush=True)
    builds = []
    for i, n in enumerate(run, 1):  # each run already uses every core
        r = champ_job(n)
        builds.append(r)
        print(f"  [{i}/{len(run)}] {n}: change alone {r.get('change_alone_pct')}%, best build changes: {r.get('best_build_changes')}", flush=True)

    # 2b. The site's own build tabs on PBE numbers: which of the builds the champion pages show move next patch
    site_path = opt("--site-builds", None) or dump_site_builds()
    # Both sides modeled: an augment the simulator models on one side only is a simulator change, not a game change
    # (the live file got a newer effect the PBE build hasn't picked up yet), so it never reaches the PBE tab.
    changed_aug_keys = {c["key"] for c in aug_changes
                        if c["kind"] == "changed" and modeled(augs_l[c["key"]]) and modeled(augs_p[c["key"]])}
    own_ids = {c["id"] for c in champs_l["champions"] if c["name"] in {x["champion"] for x in champ_changes}}
    site = (site_builds(site_path, champs_l, changed_items, changed_aug_keys, augs_l, augs_p, pools_l, pools_p, own_ids,
                        "--all" in argv, procs) if site_path else None)
    if site is None:
        print("pbe_preview: no site builds (npm ci in web/, or --site-builds FILE): skipping the site builds step", flush=True)

    # 3. Pen and shred breakpoints (engine penSecond) for the rows a change touches
    src = json.load(open(os.path.join(ROOT, "research", "item-timing", "pen_breakpoints.json")))
    state = {int(k): v for k, v in src["state"].items()}
    typical = {"armor": [state[s][2] for s in sorted(state)], "mr": [state[s][3] for s in sorted(state)]}
    lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=SIMDIR).stdout)
    role = {i["id"]: set(i.get("roles") or [i.get("role")]) for i in lst["items"]}
    item_name = {i["id"]: i.get("name") or i["key"] for i in lst["items"]}
    changed_item_ids = {c["id"] for c in item_changes}
    sys.path.insert(0, os.path.join(ROOT, "research", "item-timing"))
    import pen_breakpoints
    # the breakpoint runs hold no augments, so only a champion's own numbers or an item in the row can move them
    own = {c["champion"] for c in champ_changes if c["kind"] == "changed"}
    todo = [p for p in pen_breakpoints.pairs()
            if p[0] in own or p[1] in changed_item_ids or set(p[2] + p[3]) & changed_item_ids]
    pen = []
    if todo:
        with Pool(procs) as pool:
            for old, r in pool.imap_unordered(pen_job, todo):
                a, b = clear_slots(old, typical, role), clear_slots(r, typical, role)
                pen.append({"champion": r["champ"], "pen": r["pen"], "item": item_name.get(r["pen"], str(r["pen"])),
                            "live_clear": a, "pbe_clear": b, "live_wins_from": old["wins_from"],
                            "pbe_wins_from": r["wins_from"], "engine_changes": a != b})
    pen.sort(key=lambda r: (r["champion"], r["pen"]))

    # 4. Engine readiness
    names = json.load(open(os.path.join(ROOT, "web", "src", "data", "augment-names.json")))
    live_patch = sorted(os.listdir(os.path.join(ROOT, "data", "aramhex", "patches")),
                        key=lambda p: [int(x) for x in p.split(".")] if p[0].isdigit() else [0])[-1]
    flags, ok = [], []
    for a in (x for x in aug_changes if x["kind"] == "new"):
        aid = str(a["id"])
        if aid not in names:
            flags.append(f"New augment {a['name']} ({aid}) has no English name in web/src/data/augment-names.json: champion "
                         "pages show a blank (run web/scripts/fetch_names.py on patch day).")
        if not os.path.exists(os.path.join(ROOT, "web", "public", "icons", "augments", aid + ".webp")):
            flags.append(f"New augment {a['name']} ({aid}) has no icon yet (web/scripts/fetch_icons.py on patch day).")
        if not a["modeled"]:
            flags.append(f"New augment {a['name']}: the simulator has no effect for it ({a.get('note')}), so simulated builds "
                         "ignore it; the engine ranks it from game data only (augment prior on day 1).")
        pv = [int(x) for x in str(versions["pbe"]).split(".")[:2]]
        hist = [h for h in aramhex_history(aid) if [int(x) for x in h[0].split(".")] < pv]
        if hist:
            ok.append(f"{a['name']} returns: last seen {hist[-1][0]} ({hist[-1][1]:,} picks). Pooling won't carry those old "
                      "games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.")
    removed = [x for x in aug_changes if x["kind"] == "removed"]
    if removed:
        # names, icons and descriptions keep old augments on purpose (history pages); only rule data and code count
        rule_files = [p for p in ENGINE_DATA if os.path.basename(p) not in HISTORY_FILES] + ENGINE_CODE
        refs = mentions(rule_files, [str(x["id"]) for x in removed] + [x["name"] for x in removed])
        for x in removed:
            where = sorted(set(refs.get(str(x["id"]), []) + refs.get(x["name"], [])))
            if where:
                flags.append(f"Removed augment {x['name']} ({x['id']}) is still named in {', '.join(where)}: harmless while it "
                             "can't be offered, but rules built on it go quiet.")
    fresh = fresh_start_champions({str(x["id"]) for x in removed}, live_patch)
    if item_changes:
        refs = mentions(ENGINE_DATA + ENGINE_CODE, [str(c["id"]) for c in item_changes])
        for c in item_changes:
            where = refs.get(str(c["id"]))
            if where:
                flags.append(f"Item {c['name']} ({c['kind']}) has engine data in {', '.join(sorted(where))}: re-check those "
                             "rules once live data arrives.")
    # the tracker describes today's PBE build, so a backtest of other folders skips it
    tracker = {} if PBE_ARG != "data/pbe" else json.load(open(os.path.join(ROOT, "data", "pbe", "tracker.json")))
    seen = {c["champion"] for c in champ_changes} | {c["name"] for c in item_changes} | {c["name"] for c in aug_changes}
    unseen = [f"{e['kind']} {e['name']}" for e in tracker.get("entries", []) if e["name"] not in seen]
    for u in unseen:
        flags.append(f"PBE tracker change to {u} is not in the simulator's PBE numbers (server-side or not modeled): "
                     "no simulated estimate for it.")
    ok.append("Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; "
              "they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.")

    result = {
        "_about": "PBE build preview (simulator/tools/pbe_preview.py): the PBE patch's numbers run through the simulator and "
                  "checked against the build engine's data before patch day. Estimated; the PBE can still change. Only the PBE "
                  "tab reads it (site_builds: the \"Next patch's builds\" card); live tabs and apps don't.",
        "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "versions": versions,
        "changes": {"items": item_changes, "champions": champ_changes, "augments": aug_changes,
                    "pools": [{"augment": k, **v} for k, v in sorted(pool_moves.items())]},
        "builds": builds, "site_builds": site, "pen_breakpoints": pen, "fresh_start": fresh, "flags": flags, "checked_ok": ok,
        "summary": {"best_builds_change": [b["champion"] for b in builds if b.get("best_build_changes")],
                    "site_builds_move": sorted({c["champion"] for c in site or [] if c["moves"]}),
                    "pen_breakpoints_change": [f"{r['champion']}:{r['pen']}" for r in pen if r["engine_changes"]],
                    "flags": len(flags)},
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    json.dump(result, open(out_path, "w"), indent=1, ensure_ascii=False)
    os.makedirs(os.path.dirname(md_path), exist_ok=True)
    open(md_path, "w").write(markdown(result))
    print(f"pbe_preview: wrote {rel(out_path)} and {rel(md_path)}: {len(result['summary']['best_builds_change'])} best builds "
          f"change, {len(result['summary']['pen_breakpoints_change'])} pen breakpoint rows change, {len(flags)} flags")


def markdown(r):
    v = r["versions"]
    L = [f"# PBE build preview: {v['live']} -> {v['pbe']}", "",
         f"Built {r['built']} by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side "
         "Mayhem modifiers only arrive with the patch notes. Only the PBE tab reads this (its \"Next patch's builds\" card); live tabs and apps don't.", ""]
    c = r["changes"]
    L += ["## What the simulator sees change", ""]
    for x in c["champions"]:
        L.append(f"- Champion {x['champion']} ({x['kind']})" + ("".join(f"\n  - `{l}`" for l in x.get("lines", []))))
    for x in c["items"]:
        L.append(f"- Item {x['name']} ({x['kind']})" + ("".join(f"\n  - `{l}`" for l in x.get("lines", []))))
    for x in c["augments"]:
        L.append(f"- Augment {x['name']} ({x['kind']}{'' if x['modeled'] else ', no simulator effect'})"
                 + ("".join(f"\n  - `{l}`" for l in x.get("lines", []))))
    for x in c["pools"]:
        L.append(f"- Pool: {x['augment']} joins {x['gained']} and leaves {x['lost']} champions' pools")
    if not any(c.values()):
        L.append("- Nothing: the PBE's simulator numbers match live.")
    L += ["", "## Best builds (simulator, live vs PBE numbers)", ""]
    if r["builds"]:
        L += ["| Champion | Change alone (same build) | Best build changes | Live best | PBE best |", "|---|---|---|---|---|"]
        for b in r["builds"]:
            if "error" in b:
                L.append(f"| {b['champion']} | {b['error']} | | | |")
                continue
            L.append(f"| {b['champion']} | {b['change_alone_pct']:+.2f}% DPS | {'yes' if b['best_build_changes'] else 'no'} | "
                     f"{', '.join(b['live']['items'])} | {', '.join(b['pbe']['items'])} |")
    else:
        L.append("No champion is touched by a change the simulator can model.")
    L += ["", "## The site's builds on PBE numbers (the PBE tab's \"Next patch's builds\")", ""]
    if r.get("site_builds") is None:
        L.append("Not run: no site builds (npm ci in web/, or --site-builds FILE).")
    elif not r["site_builds"]:
        L.append("No champion's build tabs are reached by a change the simulator can model.")
    else:
        L += ["Each champion page build tab (boots, core, the two after it), six items, 5-enemy fights at level 17, role "
              f"score over seeds {', '.join(map(str, SITE_SEEDS))}; a change counts past 1% and twice its seed noise.", "",
              "| Champion | Augment | Build | Change on PBE | Vs default live | Vs default PBE | Shift | Counts |",
              "|---|---|---|---|---|---|---|---|"]
        for c in sorted(r["site_builds"], key=lambda c: (not c["moves"], c["champion"], c["augment"] is not None)):
            for b in c["builds"]:
                if "error" in b:
                    L.append(f"| {c['name']} | {(c['augment'] or {}).get('name', '')} | {b['style']} | {b['error']} | | | | |")
                    continue
                v = b.get("vs_default") or {}
                L.append(f"| {c['name']} | {(c['augment'] or {}).get('name', '')} | {b['style'] or 'main'}{' (default)' if b['default'] else ''} | "
                         f"{b['change_pct']:+.2f}% | {v.get('live', '')} | {v.get('pbe', '')} | "
                         f"{'' if not v else format(v['shift'], '+.2f')} | "
                         f"{'yes' if b.get('change_counts') or v.get('shift_counts') else 'no'} |")
    L += ["", "## Pen and shred breakpoints (engine penSecond)", ""]
    if r["pen_breakpoints"]:
        L += ["Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers "
              "simulated in the same run.", "",
              "| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |", "|---|---|---|---|---|"]
        for p in r["pen_breakpoints"]:
            fmt = lambda d: ", ".join(f"{ORD[int(s)]} past {w}" for s, w in sorted(d.items())) or "none"  # noqa: E731
            L.append(f"| {p['champion']} | {p['item']} | {fmt(p['live_clear'])} | {fmt(p['pbe_clear'])} | "
                     f"{'yes' if p['engine_changes'] else 'no'} |")
    else:
        L.append("No breakpoint row is touched.")
    L += ["", "## Patch-day flags", ""] + ([f"- {f}" for f in r["flags"]] or ["- None."])
    if r["fresh_start"]:
        L += ["", "Champions whose {live}+ numbers will start fresh (5%+ of live picks on removed augments): "
              + ", ".join(f"{x['champion']} ({100 * x['share']:.0f}%)" for x in r["fresh_start"])]
    L += ["", "## Checked, fine", ""] + [f"- {o}" for o in r["checked_ok"]] + [""]
    return "\n".join(L)


if __name__ == "__main__":
    main()
