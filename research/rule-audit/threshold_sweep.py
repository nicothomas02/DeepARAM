"""Card threshold sweep (2026-11-29 rule review): each constant at half and double, cards rebuilt (dump-cards.ts) and
scored with research/build-path/card_fair.py against today's. Edits each source file in place and restores it.
Run from the repo: python3 research/rule-audit/threshold_sweep.py [CONSTANT ...]  (results.json in $SWEEP_OUT)
"""
import json, os, re, subprocess, sys
import tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); OUT = os.environ.get("SWEEP_OUT", os.path.join(tempfile.gettempdir(), "threshold-sweep")); os.makedirs(OUT, exist_ok=True)
SW = [
 ("web/src/lib/card-score.ts", r"export const MIN_FOLLOWING = 0\.25;", "export const MIN_FOLLOWING = {};", [0.1, 0.5]),
 ("web/src/lib/card-score.ts", r"export const MIN_GAMES = 1000;", "export const MIN_GAMES = {};", [500, 2000]),
 ("web/src/lib/card-score.ts", r"export const SKIP_BOOTS = 0\.25;", "export const SKIP_BOOTS = {};", [0.15, 0.35]),
 ("web/src/lib/card-score.ts", r"const SLOT_SHARE = 0\.34;", "const SLOT_SHARE = {};", [0.25, 0.5]),
 ("web/src/lib/card-score.ts", r"const PRIOR = 0\.25;", "const PRIOR = {};", [0.1, 0.5]),
 ("web/src/lib/card-score.ts", r"const MEDIAN_GAMES = 1000;", "const MEDIAN_GAMES = {};", [500, 2000]),
 ("web/src/lib/champion-page.ts", r"const TEAR_CORE_SHARE = 0\.3;", "const TEAR_CORE_SHARE = {};", [0.2, 0.4]),
 ("web/src/lib/champion-page.ts", r"const EARLIER_CORE_SUPPORT = 0\.5;", "const EARLIER_CORE_SUPPORT = {};", [0.3, 0.7]),
 ("web/src/lib/champion-page.ts", r"const START_MIN_GAMES = 2000;", "const START_MIN_GAMES = {};", [1000, 4000]),
 ("web/src/lib/champion-page.ts", r"export const OWN_ITEM_MIN = 1000;", "export const OWN_ITEM_MIN = {};", [500, 2000]),
 ("web/src/lib/engine/build-engine.ts", r"export const TYPE_MIN = 0\.03;", "export const TYPE_MIN = {};", [0.01, 0.05]),
 ("web/src/lib/engine/build-engine.ts", r"export const KIT_PAIR_RATE = 0\.5;", "export const KIT_PAIR_RATE = {};", [0.35, 0.65]),
 ("web/src/lib/deepscore.ts", r"const Z = 1;", "const Z = {};", [0.5, 1.5]),
 ("data/estimates/core_strictness.py", r"MUST = 0\.5", "MUST = {}", [0.4, 0.6]),
]
only = sys.argv[1:]
def dump(name):
    p = f"{OUT}/cards-{name}.json"
    subprocess.run(f"cd {ROOT}/web && npx vite-node --config vitest.config.ts ../research/rule-audit/dump-cards.ts {p}", shell=True, check=True, capture_output=True)
    d = json.load(open(p)); json.dump({k: v["site"]["path"] for k, v in d.items()}, open(f"{OUT}/paths-{name}.json", "w")); return d
def fair(name):
    r = subprocess.run(f"cd {ROOT} && python3 research/build-path/card_fair.py {OUT}/paths-base.json {OUT}/paths-{name}.json", shell=True, capture_output=True, text=True)
    subprocess.run(f"cd {ROOT} && git checkout -q research/build-path/benchmark.json research/build-path/core_test.json", shell=True)
    try: return json.loads(r.stdout[r.stdout.index("{"):])
    except Exception: return {"err": r.stderr[-300:]}
base = json.load(open(f"{OUT}/cards-base.json")) if os.path.exists(f"{OUT}/cards-base.json") else dump("base")
res = json.load(open(f"{OUT}/results.json")) if os.path.exists(f"{OUT}/results.json") else {}
for f, pat, rep, vals in SW:
    cname = re.search(r"(?:const )?([A-Z_]+) =", rep).group(1)
    if only and cname not in only: continue
    src = open(f"{ROOT}/{f}").read(); assert re.search(pat, src), (f, pat)
    for v in vals:
        name = f"{cname}={v}"
        if name in res: continue
        open(f"{ROOT}/{f}", "w").write(re.sub(pat, rep.format(v), src))
        try:
            if f.endswith(".py"): subprocess.run(f"cd {ROOT} && python3 {f}", shell=True, check=True, capture_output=True)
            d = dump(name)
        finally:
            open(f"{ROOT}/{f}", "w").write(src)
            if f.endswith(".py"): subprocess.run(f"cd {ROOT} && git checkout -q web/src/data/core-strictness.json", shell=True)
        ch = lambda key: sum(1 for k in base if json.dumps(base[k]["site"].get(key)) != json.dumps(d.get(k, {}).get("site", {}).get(key)))
        r = {"paths": ch("path"), "starts": ch("start"), "situational": ch("situational"), "boots": ch("bootsAt"),
             "parity": sum(1 for k in d if d[k]["site"]["path"] == d[k]["app"]["path"]), "fair": fair(name)}
        res[name] = r; json.dump(res, open(f"{OUT}/results.json", "w"), indent=1)
        print(name, r["paths"], r["starts"], r["situational"], r["fair"].get("new vs old, fair (pp, SE)"), r["fair"].get("new vs old, augment-aware (pp, SE)"), flush=True)
