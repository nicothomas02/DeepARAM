"""Which items an augment should pull into the build, in the team frame (5v5, team_mirror.py), for every champion with the
augment in its Mayhem pool (Nico 2026-12-07: "Make sure heavy hitter changes builds for all champs not just Irelia";
"Is the gift of the drowned worth it on any champions?").

screen:  with the augment, the usual build (boots + 6) and every candidate item in place of each of the usual legendaries
         2-6 (one seed, --screen-trials). Order doesn't matter in the team frame (everyone is level 16 with all items),
         so a swap is "which usual item gives way".
confirm: the best --top swaps per champion, plus the usual build, each with AND without the augment at SEEDS x --trials.
         gain  = swap - usual (with the augment)      -> is the swap better once you hold it
         none  = swap - usual (without the augment)   -> how much of that the item does anyway
         shift = gain - none                          -> what the augment adds to the item
         aug   = usual with - usual without           -> the augment's own value on the usual build
Resumable: rows go to --out as they finish; run it again with the same args to continue (foreground chunks, --budget s).
    python3 research/augment-interactions/aug_swaps.py --aug heavy_hitter --cands heartsteel,warmogs,... \
        [--stage screen|confirm] [--budget 560] [--out file.jsonl]
Projected (simulator).
"""
import json, os, sys, time
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
import team_mirror as tm  # noqa: E402

ut = cb.ut


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def key(r):
    return (r["champ"], tuple(r["items"]), r["aug"] or "", r["seed"], r["trials"])


def job(j):
    champ, items, aug, seed, trials, tag = j
    return {"champ": champ, "items": list(items), "aug": aug, "seed": seed, "trials": trials, "tag": tag,
            "res": tm.run((champ, list(items), aug, seed, trials))}


PATHS = None  # --paths: the shared engine's own no-augment path per champion (engine_plan.ts "without"), as simulator keys


def usual(c):
    if PATHS is not None:
        ks = PATHS[c["id"]]["keys"]
        boots = [k for k in ks if k in BOOTS]
        return boots, [k for k in ks if k not in BOOTS]
    b, u, _ = cb.usual_path(c["key"])
    return [ut.KEY[i] for i in b], [ut.KEY[i] for i in u]


BOOTS = {"berserkers", "sorcerers", "plated", "mercurys", "swiftness", "lucidity", "symbiotic", "boots", "boots_t1", "gluttonous", "ionian"}


def main():
    global PATHS
    if arg("--paths"): PATHS = json.load(open(arg("--paths")))
    augs = [cb.resolve_aug(a) for a in arg("--aug").split(",")]  # "a,b": the pair held together (Nico 12-07 combos)
    aug = ",".join(augs)
    bcands = arg("--boots", "").split(",") if arg("--boots") else []  # boots to try in place of the usual boots
    cands = arg("--cands").split(",") if arg("--cands") else []  # none: boots only (--boots)
    stage = arg("--stage", "screen")
    budget = float(arg("--budget", "560"))
    out = arg("--out", f"/mnt/project-files/research/augment-interactions/swaps-{aug.replace(',', '+')}.jsonl")
    st = int(arg("--screen-trials", "400"))
    ct = int(arg("--trials", "1000"))
    top = int(arg("--top", "3"))
    seeds = [int(x) for x in arg("--seeds", "7,8").split(",")]
    only = set(arg("--champs").split(",")) if arg("--champs") else None
    champs = [c for c in cb.LIST["champions"] if all(a in (c.get("augments") or []) for a in augs) and (not only or c["id"] in only) and (PATHS is None or c["id"] in PATHS)]
    done = {}
    if os.path.exists(out):
        for l in open(out):
            if l.strip():
                r = json.loads(l); done[key(r)] = r
    jobs = []
    for c in champs:
        try: boots, u = usual(c)
        except Exception: continue
        if stage == "screen":
            jobs.append((c["id"], boots + u, aug, 7, st, "usual"))
            for b in bcands:
                if boots and b not in boots: jobs.append((c["id"], [b] + u, aug, 7, st, f"{b}>{boots[0]}"))
            for k in range(0 if PATHS is not None else 1, len(u)):
                for it in cands:
                    if it in u: continue
                    v = u[:k] + [it] + u[k + 1:]
                    jobs.append((c["id"], boots + v, aug, 7, st, f"{it}>{u[k]}"))
        else:
            rows = [r for r in done.values() if r["champ"] == c["id"] and r["trials"] == st and r["aug"] == aug and r["res"]]
            base = next((r for r in rows if r["tag"] == "usual"), None)
            if not base: continue
            best = sorted((r for r in rows if r["tag"] != "usual"), key=lambda r: -r["res"]["win"])
            picked, seen_items = [], set()
            if arg("--items"):  # confirm-items: each listed item's best screened drop, whatever its rank
                for it in arg("--items").split(","):
                    r = next((r for r in best if r["tag"].split(">")[0] == it), None)
                    if r: picked.append(r)
                best = []
            for r in best:  # distinct items first: the best drop for each of the top items
                it = r["tag"].split(">")[0]
                if it in seen_items: continue
                seen_items.add(it); picked.append(r)
                if len(picked) == top: break
            for r in [base] + picked:
                for a in (aug, None):
                    for s in seeds:
                        jobs.append((c["id"], r["items"], a, s, ct, r["tag"]))
    todo = [j for j in jobs if (j[0], tuple(j[1]), j[2] or "", j[3], j[4]) not in done]
    print(f"{stage}: {len(jobs)} jobs, {len(todo)} to do", flush=True)
    t0 = time.time()
    with Pool(os.cpu_count() or 4) as p, open(out, "a") as f:
        for r in p.imap_unordered(job, todo, chunksize=1):
            f.write(json.dumps(r) + "\n"); f.flush()
            if time.time() - t0 > budget:
                p.terminate(); print("budget hit; run again to continue", flush=True); return
    print("stage complete", flush=True)


if __name__ == "__main__":
    main()
