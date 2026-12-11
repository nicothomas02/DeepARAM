"""Augment pair synergy in the team frame (5v5, team_mirror.py) on the engine's own no-augment path
(Nico 2026-12-07: "see if Light 'Em Up recommends Shiv, Runaan's, Guinsoo's, Dual Wield, Double Tap, Ethereal, BEES";
"Master of Duality might want to be weighed higher when ADAPt/escAPADe taken"; "Mystic Punch ... strong potential synergy").

For each (champion, A, B): team win with none, A, B and A+B (seeds 7-8, --trials). synergy = (A+B) - A - B + none
(win-rate points): what holding both adds beyond each alone. Items: --paths (best-score/paths.json) unless --items-for
gives a JSON {champ: [keys]} (e.g. an on-hit build), so "does the pair want different items" can be asked too.
    python3 research/augment-interactions/team_pairs.py --jobs jobs.json --out out.jsonl [--trials 1000] [--budget 3000]
jobs.json: [{"champ": "Twitch", "a": "light_em_up", "b": "dual_wield", "build": "usual"|"<name>", "items": [...]?}]
Resumable. Projected (simulator).
"""
import json, os, sys, time
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import team_mirror as tm  # noqa: E402


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def job(j):
    champ, items, augs, seed, trials = j
    return {"champ": champ, "items": list(items), "augs": augs, "seed": seed, "trials": trials,
            "res": tm.run((champ, list(items), augs, seed, trials))}


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    paths = json.load(open(arg("--paths", os.path.join(here, "best-score/paths.json"))))
    jobs_in = json.load(open(arg("--jobs")))
    out, trials, budget = arg("--out"), int(arg("--trials", "1000")), float(arg("--budget", "3000"))
    seeds = [int(s) for s in arg("--seeds", "7,8").split(",")]
    done = set()
    if os.path.exists(out):
        for l in open(out):
            if l.strip():
                r = json.loads(l); done.add((r["champ"], tuple(r["items"]), r["augs"], r["seed"], r["trials"]))
    todo, seen = [], set()
    for j in jobs_in:
        items = j.get("items") or paths[j["champ"]]["keys"]
        combos = [""] + [x for x in (j.get("a"), j.get("b")) if x]
        if j.get("a") and j.get("b"): combos.append(f'{j["a"]},{j["b"]}')
        for a in combos:
            for s in seeds:
                k = (j["champ"], tuple(items), a, s, trials)
                if k in done or k in seen: continue
                seen.add(k); todo.append((j["champ"], items, a, s, trials))
    print(f"{len(todo)} runs to do", flush=True)
    t0 = time.time()
    with Pool(os.cpu_count() or 4) as p, open(out, "a") as f:
        for r in p.imap_unordered(job, todo, chunksize=1):
            f.write(json.dumps(r) + "\n"); f.flush()
            if time.time() - t0 > budget:
                p.terminate(); print("budget hit; run again to continue", flush=True); return
    print("complete", flush=True)


if __name__ == "__main__":
    main()
