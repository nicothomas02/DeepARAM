"""Patch-change alerts (Nico 2026-11-30): on each new live patch, every champion's default build and its other build
styles (the overlay feed's `builds`, the same list the champion page and both apps show) are run through the Realistic
simulator, and champions whose simulated best style flipped since the last patch are listed, before the real games
catch up.

Scoring: each style's build (its core: three legendaries and boots, as the feed lists it) at level 16 (the archive's
median level when the 4th legendary is bought) against the simulator's default
enemy team and fight settings (Realistic, whatever the rules file sets), scored with the champion role's fitted
weights (web/src/data/item-purpose.json: damage per fight, time alive, damage taken, mitigated, healing, shielding,
heals and shields on allies, CC), as a % lead over the default style, over SEEDS seeds with the same fights for every
style. The best style is "clear" only when it beats the runner-up by max(FLOOR %, 2 x seed noise).

Alerts, against the previous patch: with --before DIR (that patch's simulator game data, as the Simulator patch data
workflow saves it before refreshing) the same simulator and builds run on both patches' numbers, so only the patch's
changes count; without it, against the last saved research/patch-alerts/<patch>.json (simulator changes since then
show up too):
  - flipped: the clear best style changed (both patches clear);
  - moved: the default style's gap to the best moved by MOVE points or more, past twice the noise.
Writes research/patch-alerts/<patch>.json and research/patch-alerts/latest.md (read by the daily website run, which
tells Nico). Estimated: the simulator, not real games.
    python3 simulator/tools/patch_alerts.py FEEDS_DIR [--patch 16.24] [--before DIR --before-patch 16.23] [--procs 4] [--only Ahri,Jinx]
FEEDS_DIR: web/scripts/dump-feeds.ts output (overlay.json).
"""
import json, os, subprocess, sys, glob
from multiprocessing import Pool
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIM = os.path.join(ROOT, "simulator", "mayhem_sim")
OUT = os.path.join(ROOT, "research", "patch-alerts")
SEEDS = [11, 12, 13]
TRIALS = os.environ.get("PA_TRIALS", "600")
FLOOR, MOVE = 1.0, 3.0
METRIC = {"damage": "damage_per_fight", "alive": "time_alive", "taken": "damage_taken", "mitigated": "damage_mitigated",
          "healing": "healing", "shielding": "shielding", "heal_shield_out": "heal_shield_out", "cc": "cc_seconds"}
lst = json.loads(subprocess.run([SIM, "--list", "--json"], capture_output=True, text=True, cwd=os.path.dirname(SIM)).stdout)
KEY = {i["id"]: i["key"] for i in lst["items"] if i.get("modeled")}
WEIGHTS = {r: v["weights"] for r, v in json.load(open(os.path.join(ROOT, "web/src/data/item-purpose.json")))["roles"].items()}
CROLE = {c["id"].lower(): c.get("role") for c in json.load(open(os.path.join(ROOT, "simulator/data/champions.json")))["champions"]}


def base_id(i):
    """The simulator's id: Mayhem-only items keep their own id (Hubris 126697, Rite of Ruin 123430); other Mayhem
    copies (22xxxx) are the base item."""
    return i if i in KEY or i < 100000 else i % 10000


GAME_DATA = []  # --before DIR: that patch's game data (set per worker)


def run(champ, items, seed):
    out = subprocess.run([SIM, "--champ", champ, "--items", ",".join(items), "--trials", TRIALS, "--seed", str(seed),
                          "--json", "--set", "level=16,enemy_level=16", "--threads", "1"] + GAME_DATA, capture_output=True, text=True, cwd=os.path.dirname(SIM))
    try: return json.loads(out.stdout)["builds"][0]["summary"]
    except Exception: return None


def job(c):
    champ, styles, gd = c
    GAME_DATA[:] = ["--game-data", gd] if gd else []
    w = WEIGHTS.get(CROLE.get(champ.lower()) or "", {"damage": 1.0})
    runs = {s["style"]: [run(champ, s["keys"], seed) for seed in SEEDS] for s in styles}
    d = styles[0]["style"]
    if any(x is None for x in runs[d]): return {"champ": champ, "error": "default build did not run"}
    res = {}
    for s in styles:
        v = []
        for a, p in zip(runs[d], runs[s["style"]]):
            if not p: break
            ms = [m for m, wt in w.items() if wt and a.get(METRIC[m], 0) > 0]
            v.append(100 * sum(w[m] * (p[METRIC[m]] / a[METRIC[m]] - 1) for m in ms) / max(sum(abs(w[m]) for m in ms), 1e-9))
        if len(v) < len(SEEDS): continue
        mu = sum(v) / len(v)
        se = (sum((x - mu) ** 2 for x in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5
        res[s["style"]] = {"lead": round(mu, 2), "se": round(se, 2), "items": s["ids"], "default": s["style"] == d}
    order = sorted(res, key=lambda k: -res[k]["lead"])
    best = order[0]
    clear = len(order) == 1 or res[best]["lead"] - res[order[1]]["lead"] >= max(FLOOR, 2 * max(res[best]["se"], res[order[1]]["se"]))
    return {"champ": champ, "default": d, "best": best, "clear": clear, "gap": res[best]["lead"], "styles": res}


DD = sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/champion.json")), key=lambda p: [int(x) for x in p.split("/dd/")[1].split("/")[0].split(".")])[-1]
NUM = {k.lower(): v["key"] for k, v in json.load(open(DD))["data"].items()}
BOOTS = {int(k) for k, v in json.load(open(DD.replace("champion.json", "item.json")))["data"].items() if "Boots" in (v.get("tags") or [])}
ALT_CORES = 3  # the champion's most built ordered cores (data/cn/builds), as alternatives to the default's first three


def styles_of(c):
    """The default build (the page's first style), the page's other styles, and the default with its first three
    legendaries swapped for each of the champion's other most built cores (champions with one style get alternatives too)."""
    out = []
    for b in c.get("builds") or [{"style": "default", "items": c.get("items") or []}]:  # one style: the page's core
        ids = [base_id(int(i["id"])) for i in (b.get("items") or []) if i.get("id")][:6]
        if len(ids) < 3 or any(i not in KEY for i in ids): continue  # a core: three legendaries (boots when bought)
        out.append({"style": b.get("style") or "default", "ids": ids, "keys": [KEY[i] for i in ids]})
    if not out: return out
    d = out[0]["ids"]
    boots = [i for i in d if i in BOOTS][:1]
    legs = [i for i in d if i not in BOOTS]
    f = os.path.join(ROOT, "data/cn/builds", f"{NUM.get(c['id'].lower())}.json")
    cores = (json.load(open(f)).get("items") or {}).get("core") or [] if os.path.exists(f) else []
    for r in cores[:ALT_CORES]:
        core = [base_id(int(i)) for i in r["items"]]
        if core == legs[:3] or any(i not in KEY for i in core): continue
        ids = core + [i for i in legs if i not in core][: max(0, len(legs) - len(core))]
        ids = ids[:1] + boots + ids[1:] if boots else ids
        if any(o["ids"] == ids for o in out): continue
        name = "core " + "/".join(str(i) for i in core)
        out.append({"style": name, "ids": ids, "keys": [KEY[i] for i in ids]})
    return out


if __name__ == "__main__":
    feeds = sys.argv[1]
    arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    ov = json.load(open(os.path.join(feeds, "overlay.json")))
    patch = arg("--patch") or ov.get("patch") or "unknown"
    only = set((arg("--only") or "").split(",")) - {""}
    todo, skipped = [], []
    for c in ov["champions"]:
        if only and c["id"] not in only: continue
        s = styles_of(c)
        (todo if len(s) >= 2 else skipped).append((c["id"], s))
    print(len(todo), "champions with 2+ simulated builds;", len(skipped), "skipped (an item the simulator lacks, or no alternative)", flush=True)
    before = arg("--before")
    with Pool(int(arg("--procs", "4"))) as pool:
        rows = sorted(pool.map(job, [(c, st, None) for c, st in todo]), key=lambda r: r["champ"])
        if before:  # the same simulator on the previous patch's game data: only the patch's numbers differ
            prev_rows = sorted(pool.map(job, [(c, st, before) for c, st in todo]), key=lambda r: r["champ"])
    os.makedirs(OUT, exist_ok=True)
    if before:
        prev, prev_patch = {r["champ"]: r for r in prev_rows}, arg("--before-patch") or "the previous patch"
    else:  # fallback: the last saved run (simulator changes since then also show up)
        prev_files = sorted((f for f in glob.glob(os.path.join(OUT, "*.json")) if os.path.basename(f)[:-5] != patch),
                            key=lambda p: [int(x) if x.isdigit() else 0 for x in os.path.basename(p)[:-5].split(".")])
        prev = {r["champ"]: r for r in json.load(open(prev_files[-1]))["rows"]} if prev_files else {}
        prev_patch = os.path.basename(prev_files[-1])[:-5] if prev_files else None
    flips, moves = [], []
    for r in rows:
        p = prev.get(r["champ"])
        if not p or "error" in r or "error" in p: continue
        same = lambda k: k in r["styles"] and k in p["styles"] and r["styles"][k]["items"] == p["styles"][k]["items"]
        # a flip only between builds both patches ran (a changed build list on the page is the data moving, not the patch)
        if r["clear"] and p["clear"] and r["best"] != p["best"] and same(r["best"]) and same(p["best"]): flips.append((r, p))
        dn, dp = r["styles"][r["best"]]["lead"], p["styles"].get(p["best"], {}).get("lead", 0)
        se = max(r["styles"][r["best"]]["se"], 0.01)
        if abs(dn - dp) >= max(MOVE, 2 * se) and r["best"] == p["best"] and r["best"] != r["default"] and same(r["best"]) and same(r["default"]): moves.append((r, p, dn - dp))
    json.dump({"patch": patch, "previous": prev_patch, "seeds": SEEDS, "trials": int(TRIALS), "rows": rows,
               "previous_rows": prev_rows if before else None}, open(os.path.join(OUT, f"{patch}.json"), "w"), indent=1)
    L = [f"# Patch-change alerts: {patch}", "", f"{len(rows)} champions checked; {len(skipped)} skipped (a build item the simulator lacks, or no alternative): {', '.join(c for c, _ in skipped)}.", "",
         f"Simulator (Realistic, level 16, role-weighted score), each champion's build styles as on its page. Compared with {prev_patch or 'nothing yet (first run: this is the baseline)'}. Estimated: real games decide.", ""]
    if not prev_patch:
        L.append(f"Baseline: {len(rows)} champions; the simulator's clear best differs from the default for {sum(1 for r in rows if r.get('clear') and r.get('best') != r.get('default'))}.")
    else:
        L.append(f"## Best style flipped ({len(flips)})")
        L += [f"- {r['champ']}: {p['best']} -> {r['best']} (default {r['default']}; now {r['gap']:+.1f}% over it)" for r, p in flips] or ["- none"]
        L += ["", f"## Gap to the default moved {MOVE:.0f}+ points ({len(moves)})"]
        L += [f"- {r['champ']}: {r['best']} over default {r['default']} {p['gap']:+.1f}% -> {r['gap']:+.1f}%" for r, p, _ in moves] or ["- none"]
    open(os.path.join(OUT, "latest.md"), "w").write("\n".join(L) + "\n")
    print("\n".join(L))
