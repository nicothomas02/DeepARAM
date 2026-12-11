"""Best-score item picks for held augments (Nico 2026-12-07: "is there a way we can have less played items that are best
score automatically considered rather than having to manually review each case"). Research only: nothing in the engine
reads the output yet.

Today the engine ranks an augment's items by how much MORE its holders BUILD them (augment-item-shift.json), so a
less-built item that wins more (Dusk and Dawn over Lich Bane with Ethereal Weapon) needs a hand verdict. This scores
every item an augment's holders pull (build shift z >= 3) on every champion with the augment in its Mayhem pool, at
every legendary slot of the engine's own no-augment path, in the team frame (5v5 win rate, team_mirror.py), with and
without the augment (aug_swaps.py screen + confirm). score.py then adds the real side and compares with the engine.

    python3 research/augment-interactions/best_score.py sweep --paths best-score/paths.json --shard K --of N --out DIR
    python3 research/augment-interactions/best_score.py list          # augments and candidates
Projected (simulator).
"""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
Z_MIN = 3.0


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def candidates():
    """augment key -> simulator keys of the items its holders build more (build shift > 0, z >= Z_MIN)."""
    shift = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json")))["pairs"]
    by_id = {v["id"]: k for k, v in cb.AUGK.items() if v.get("modeled")}
    out = {}
    for a, its in shift.items():
        k = by_id.get(int(a))
        if not k: continue
        keys = []
        for i, v in its.items():
            if v[0] > 0 and v[4] >= Z_MIN:
                s = cb.sim_items([int(i)])
                if s and cb.ut.KEY[s[0]] not in keys: keys.append(cb.ut.KEY[s[0]])
        if keys: out[k] = keys
    return dict(sorted(out.items()))


def sweep():
    cands = candidates()
    k, n = int(arg("--shard", "0")), int(arg("--of", "1"))
    mine = [a for i, a in enumerate(cands) if i % n == k]
    out = arg("--out", "/tmp/best-score")
    os.makedirs(out, exist_ok=True)
    for a in mine:
        f = os.path.join(out, f"swaps-{a}.jsonl")
        base = [sys.executable, os.path.join(HERE, "aug_swaps.py"), "--aug", a, "--cands", ",".join(cands[a]),
                "--paths", arg("--paths"), "--out", f, "--budget", "100000"]
        for stage in (["--stage", "screen"], ["--stage", "confirm", "--top", "2", "--trials", arg("--trials", "600")]):
            r = subprocess.run(base + stage, capture_output=True, text=True)
            print(a, stage[1], r.returncode, (r.stdout + r.stderr).strip().splitlines()[-1:] if (r.stdout + r.stderr).strip() else "", flush=True)


if __name__ == "__main__":
    if sys.argv[1:2] == ["list"]:
        c = candidates()
        print(len(c), "augments,", sum(len(v) for v in c.values()), "pairs")
        for a, v in c.items(): print(a, v)
    else:
        sweep()
