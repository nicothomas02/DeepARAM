"""ADAPt and escAPADe on every champion whose Mayhem pool has them: how the engine's path changes, and whether the
simulator backs that change (Nico 2026-12-06: in-depth look at augment build interactions, starting with these two).

For each champion: the engine's path with the augment held and without (engine_plan.ts), whether it switched style,
then in the simulator, both holding the augment, at the 6th legendary decision (five-enemy fights, role-weighted score,
seeds 7-10): the engine's WITH path against its WITHOUT path. A switch the simulator scores clearly worse (past the
simNoise bar) is a lead to check; one it scores clearly better that the engine doesn't make is too. AramHex pick and win
rate of the augment on the champion next to the champion's augment-weighted average (selection, not cause).
    python3 research/augment-interactions/converter_sweep.py [--augs adapt,escapade] [--out converter_sweep.json]
Estimated (simulator).
"""
import json, os, subprocess, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

a = sys.argv
KEYS = (a[a.index("--augs") + 1] if "--augs" in a else "adapt,escapade").split(",")
OUT = a[a.index("--out") + 1] if "--out" in a else os.path.join(cb.HERE, "converter_sweep.json")

asks = []
for c in cb.LIST["champions"]:
    for k in KEYS:
        if k in (c.get("augments") or []): asks.append({"champ": c["id"], "augs": [cb.AUGK[k]["id"]], "key": k, "cid": c["key"]})
inp, outp = "/tmp/conv_sweep_in.json", "/tmp/conv_sweep_out.json"
json.dump([{"champ": x["champ"], "augs": x["augs"]} for x in asks], open(inp, "w"))
r = subprocess.run(["npx", "vite-node", "--config", "vitest.config.ts", "../research/augment-interactions/engine_plan.ts", inp, outp],
                   cwd=os.path.join(cb.ROOT, "web"), capture_output=True, text=True, timeout=1800)
if r.returncode: raise SystemExit(r.stderr[-2000:])
plans = json.load(open(outp))


def hex_row(cid, k):
    try: b = json.load(open(os.path.join(cb.ROOT, "data/cn/builds", f"{cid}.json")))
    except FileNotFoundError: return None
    al = b["augments"].get("all", [])
    tot = sum(x["games"] for x in al)
    row = next((x for x in al if x["id"] in cb.ids_of(k)), None)
    if not row or not tot: return None
    return {"pick": round(100 * row["pick_rate"], 1), "win": round(100 * row["win_rate"], 1), "games": row["games"],
            "champ_avg": round(100 * sum(x["win_rate"] * x["games"] for x in al) / tot, 1)}


rows = []
with Pool(os.cpu_count() or 4) as pool:
    for ask, p in zip(asks, plans):
        if "error" in p: continue
        w, n = cb.sim_items(p["with"]["path"]), cb.sim_items(p["without"]["path"])
        row = {"champ": ask["champ"], "aug": cb.AUGK[ask["key"]]["name"], "with": [cb.nm(i) for i in p["with"]["path"]],
               "without": [cb.nm(i) for i in p["without"]["path"]], "switched": (p["with"].get("switched") or {}).get("style"),
               "changed": p["with"]["path"] != p["without"]["path"], "kit_short": ask["champ"].lower() in cb.KIT_SHORT,
               "hex": hex_row(ask["cid"], ask["key"])}
        if row["changed"] and len(w) >= 4 and len(n) >= 4:
            row["sim_lead"] = cb.whole2(ask["champ"], n, w, ask["key"], pool)
        # what the augment itself adds to the usual (no-augment) path
        if len(n) >= 4:
            st = cb.ut.STATE[6]
            jobs = [(ask["champ"], n, st, None, sd) for sd in cb.SEEDS] + [(ask["champ"], n, st, ask["key"], sd) for sd in cb.SEEDS]
            res = pool.map(cb.summ, jobs)
            row["aug_value"] = cb.lead(res[: len(cb.SEEDS)], res[len(cb.SEEDS):], ask["champ"])
        rows.append(row)
        print(row["champ"], row["aug"], row["switched"], row.get("sim_lead"), row.get("aug_value"), flush=True)
json.dump(rows, open(OUT, "w"), indent=1)
