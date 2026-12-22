"""What the True Damage headliner's stat anvils add to each augment (Nico 2026-12-22: "True Damage provides anvils
making stat conversion augments more valuable including Protein Shake").

Match data never says which headliner ran, but Stats! / Stats on Stats! / Stats on Stats on Stats! hand out the same
Stat Anvils (2 / 3 / 4: AmountOfStatAnvils in kiwi.bin). So for every augment, its real-game lift next to those
augments (win-rate points over the two added up, each champion centered on its own mean pair lift, champions pooled
with random effects, as research/synergy-scan does) divided by the anvils that augment gave is the lift per anvil.

True Damage's anvils per game come from the owner app's anvil log (owner-app games/<id>/offers.jsonl.gz rows with
"anvil": picked from orbs or while dead) in games whose headliner it read from the start announcement: the extra
anvils per True Damage game over the other headliners' games.

Every augment's lift per anvil is shrunk toward 0 (empirical Bayes: normal prior whose spread is fitted on all
augments, both patches pooled), then x anvils per game is its True Damage value. Estimated, correlated.

    python3 research/headliners/true_damage_anvils.py RAW_OLD RAW_NEW OLD NEW OWNER_GAMES_DIR > web/src/data/headliner-anvils.json
"""
import collections, glob, gzip, json, math, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
GIVERS = {1404: 2, 1403: 3, 1402: 4}  # Stats!, Stats on Stats!, Stats on Stats on Stats! -> Stat Anvils
NOT_PICKS = {1237, 1238, 1243, 237, 238, 243, 12317, 317, *range(3170, 3177)}
MIN_GAMES = 300


def logit(p):
    return math.log(p / (1 - p))


def per_anvil(raw, perf):
    """{augment: [(lift per anvil, variance, games)]}, one row per champion and giver."""
    out = collections.defaultdict(list)
    for cid, rows in raw["champions"].items():
        c = perf["champions"].get(cid)
        if not c:
            continue
        base = c["win_rate"]
        own = {a: base + lift for a, _g, lift, *_ in c["augments"]}
        got = []
        for a, b, n, wr, *_ in rows:
            if n < MIN_GAMES or a not in own or b not in own or not all(0 < x < 1 for x in (own[a], own[b], wr)):
                continue
            exp = 1 / (1 + math.exp(logit(base) - logit(own[a]) - logit(own[b])))
            got.append((a, b, 100 * (wr - exp), 1e4 * wr * (1 - wr) / n, n))
        if not got:
            continue
        mean = sum(x[2] for x in got) / len(got)  # the champion's own mean pair lift
        for a, b, lift, var, n in got:
            for g, q in ((a, b), (b, a)):
                if g in GIVERS and q not in GIVERS and q not in NOT_PICKS:
                    k = GIVERS[g]
                    out[q].append(((lift - mean) / k, var / k ** 2, n))
    return out


def pool(rows):
    """Random-effects mean and its standard error (DerSimonian-Laird)."""
    w = [1 / v for _, v, _ in rows]
    m = sum(x * wi for (x, _, _), wi in zip(rows, w)) / sum(w)
    q = sum(wi * (x - m) ** 2 for (x, _, _), wi in zip(rows, w))
    c = sum(w) - sum(wi * wi for wi in w) / sum(w)
    tau2 = max(0.0, (q - (len(rows) - 1)) / c) if c > 0 else 0.0
    w2 = [1 / (v + tau2) for _, v, _ in rows]
    return sum(x * wi for (x, _, _), wi in zip(rows, w2)) / sum(w2), sum(w2) ** -0.5


def anvils_per_game(owner_games):
    """Extra Stat Anvils picked from orbs or while dead in True Damage games over the other headliners' games."""
    n, got = collections.Counter(), collections.Counter()
    for g in glob.glob(os.path.join(owner_games, "*")):
        try:
            h = next((json.loads(l)["r"]["headliner"][0] for l in gzip.open(os.path.join(g, "shadow-readers.jsonl.gz"))
                      if b'"headliner"' in l), None)
        except (OSError, StopIteration, KeyError):
            h = None
        if not h or not os.path.exists(os.path.join(g, "offers.jsonl.gz")):
            continue
        td = h == "True Damage"
        n[td] += 1
        for l in gzip.open(os.path.join(g, "offers.jsonl.gz")):
            r = json.loads(l)
            if "anvil" in r and r.get("from") in ("orbs", "death"):
                got[td] += 1
    return got[True] / n[True] - got[False] / n[False], n[True], n[False]


def main():
    r0, r1, v0, v1, owner = sys.argv[1:6]
    load = lambda p: json.load(open(p, encoding="utf-8"))
    tabs = [per_anvil(load(r), load(os.path.join(ROOT, f"data/cn/augment_perf/{v}.json"))) for r, v in ((r0, v0), (r1, v1))]
    est = {}
    for q in set(tabs[0]) | set(tabs[1]):
        rows = [x for t in tabs for x in t.get(q, [])]
        if len(rows) >= 4:
            est[q] = (*pool(rows), sum(x[2] for x in rows))
    # Prior spread of true per-anvil lifts across augments: observed variance minus the average sampling variance.
    ms = [m for m, _, _ in est.values()]
    mu = sum(ms) / len(ms)
    tau2 = max(1e-6, sum((m - mu) ** 2 for m in ms) / len(ms) - sum(s * s for _, s, _ in est.values()) / len(ms))
    anvils, n_td, n_other = anvils_per_game(owner)
    out = {}
    for q, (m, s, games) in sorted(est.items()):
        shrunk = m * tau2 / (tau2 + s * s)
        v = round(shrunk * anvils, 2)
        if abs(v) >= 0.1:
            out[str(q)] = v
    json.dump({"_note": "Win-rate points a True Damage game adds to an augment through its Stat Anvils, from "
               "research/headliners/true_damage_anvils.py: the augment's real-game lift per anvil next to Stats! / Stats "
               "on Stats! / Stats on Stats on Stats! (shrunk toward 0) x the extra anvils a True Damage game gives. "
               "Estimated, correlated; only values of 0.1+ points kept.",
               "patches": [v0, v1], "anvils_per_game": round(anvils, 2), "games": {"true_damage": n_td, "other": n_other},
               "prior_sd": round(tau2 ** 0.5, 3), "true_damage": out}, sys.stdout, indent=1)
    print(file=sys.stderr)
    print(f"anvils/game {anvils:.2f} ({n_td} TD vs {n_other} other); prior sd {tau2 ** .5:.3f}; {len(est)} augments, {len(out)} kept", file=sys.stderr)


if __name__ == "__main__":
    main()
