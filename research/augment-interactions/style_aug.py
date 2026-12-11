"""Augment value by build style (Nico 2026-12-11, card "Yes, by planned style": Back To Basics vs Mad Scientist on enchanter
Lux). Real data can't split an augment by the style a player builds (AramHex augment rows are champion-level), so the
simulator measures each augment's value on each of the champion's played styles in 5v5 fights (team_mirror.py, level 16,
the style's boots + 6 items from the augment picks feed): value = win with the augment - win without, per seed.

  style shift = value on the style - value on the champion's default (first) style, in sim win points
  -> real points x SLOPE (0.30 real per sim point, team frame, aug-shift-2026-12-11)

Squashed softly toward +-CAP real points (tanh, like augment pair synergy: the simulator's biggest gaps are where it is
least reliable), kept where the style shift clears twice its seed standard error and MIN_PTS real points. Projected.
Input: style-aug/styles.json (champions with 2+ styles). Output rows: style-aug/shard-<i>.jsonl; --merge writes
web/src/data/style-aug-shift.json {champKey: {style: {augmentId: points}}}.
Usage: python3 style_aug.py --shard 0 --shards 24      (GitHub: .github/workflows/style-aug.yml)
       python3 style_aug.py --merge style-aug/shard-*.jsonl"""
import json, math, os, re, sys, statistics as st
from multiprocessing import Pool
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
SEEDS, TRIALS, SLOPE, MIN_PTS, CAP = (7, 8), 800, 0.30, 0.3, 3.0
key = lambda s: re.sub("[^a-z]", "", s.lower())


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def merge(paths):
    root = os.path.join(HERE, "..", "..")
    A = json.load(open(os.path.join(root, "simulator", "data", "augments.json")))["augments"]
    W = {}
    for p in paths:
        for l in open(p):
            r = json.loads(l)
            if r["win"] is not None: W.setdefault((r["champ"], r["style"], r["aug"]), {})[r["seed"]] = r["win"]
    out, n = {}, 0
    champs = {(c, s) for c, s, _ in W}
    styles = json.load(open(os.path.join(HERE, "style-aug", "styles.json")))["builds"]
    styled = []
    for alias, rows in styles.items():
        default = rows[0][0]
        base = W.get((alias, default, ""), {})
        for st_ in [r[0] for r in rows[1:]]:
            other = W.get((alias, st_, ""), {})
            rows_ = []
            for (c, s, a), v in W.items():
                if c != alias or s != st_ or not a: continue
                d = W.get((alias, default, a), {})
                seeds = [x for x in SEEDS if x in v and x in d and x in base and x in other]
                if len(seeds) < 2: continue
                diff = [100 * ((v[x] - other[x]) - (d[x] - base[x])) for x in seeds]
                rows_.append((a, st.mean(diff), st.stdev(diff) / len(diff) ** 0.5))
            if not rows_: continue
            styled.append(rows_)
            # Centered on the style's mean over every measured augment: a style that does less damage makes most augments
            # worth less (enchanter Lux -2.0 sim pts on average), which says nothing about which card to take and would
            # only push rerolls; the card moves by how this augment fares on the style relative to the others.
            level = st.mean(m for _, m, _ in rows_)
            rows_[:] = [(alias, st_, a, m - level, se) for a, m, se in rows_]
    # Two seeds give an unsteady noise estimate per row, so each row's noise is at least the pooled one (the spread of
    # per-seed differences over all rows: about 0.44 sim pts for the mean of two seeds on 26.24).
    pool = st.mean(se * se for rows_ in styled for *_, se in rows_) ** 0.5
    for rows_ in styled:
        for alias, st_, a, m, se in rows_:
            pts = round(CAP * math.tanh(m * SLOPE / CAP), 2)
            if abs(m) > 2 * max(se, pool, 0.25) and abs(pts) >= MIN_PTS:
                out.setdefault(key(alias), {}).setdefault(st_, {})[str(A[a]["id"])] = pts
                n += 1
    print(f"pooled noise {pool:.2f} sim pts")
    doc = {"about": __doc__.split("\n\n")[0].replace("\n", " ") + " Built by research/augment-interactions/style_aug.py.",
           "slope": SLOPE, "cap": CAP, "seeds": list(SEEDS), "trials": TRIALS, "champions": out}
    path = os.path.join(root, "web", "src", "data", "style-aug-shift.json")
    with open(path, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(out)} champions, {n} style shifts -> web/src/data/style-aug-shift.json")


def job(j):
    import team_mirror as tm
    alias, style, items, aug, seed = j
    r = tm.run((alias, items, aug or None, seed, TRIALS))
    return {"champ": alias, "style": style, "aug": aug, "seed": seed, "win": r["win"] if r else None}


def main():
    if "--merge" in sys.argv:
        return merge(sys.argv[sys.argv.index("--merge") + 1:])
    import combo as cb
    shard, shards = int(arg("--shard", "0")), int(arg("--shards", "1"))
    styles = json.load(open(os.path.join(HERE, "style-aug", "styles.json")))["builds"]
    A = json.load(open(os.path.join(HERE, "..", "..", "simulator", "data", "augments.json")))["augments"]
    modeled = {k for k, v in A.items() if v.get("stats") or v.get("effects")}
    sim = {c["id"]: c for c in cb.LIST["champions"]}
    only = set(arg("--champs").split(",")) if arg("--champs") else None
    jobs = []
    for alias in sorted(styles)[shard::shards]:
        if alias not in sim or (only and alias not in only): continue
        augs = [a for a in sim[alias].get("augments") or [] if a in modeled]
        for style, _share, boots, core, later in styles[alias]:
            items = [cb.ut.KEY[i] for i in (boots[:1] + core + later)[:7] if i in cb.ut.KEY]
            if len(items) < 5: continue
            for a in [""] + augs:
                for s in SEEDS: jobs.append((alias, style, items, a, s))
    out = arg("--out", os.path.join(HERE, "style-aug", f"shard-{shard}.jsonl"))
    print(len(jobs), "runs", flush=True)
    with Pool(os.cpu_count() or 4) as p, open(out, "w") as f:
        for r in p.imap_unordered(job, jobs, chunksize=4):
            f.write(json.dumps(r) + "\n")
    print("done", flush=True)


if __name__ == "__main__":
    main()
