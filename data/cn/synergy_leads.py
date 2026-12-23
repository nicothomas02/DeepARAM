"""Synergies the app has no rule for, and rules real games contradict (Nico 2026-12-22: "proactively look for possible
things you haven't considered").

augment_pairs.py keeps a pair only when one champion alone proves it, so a link that holds on 30 champions with a few
thousand games each never shows. This pools every fetched pair over champions (random effects) after taking out each
champion's average pair lift, and saves

    synergy_leads/<version>.json   every pair with MIN_CHAMPIONS+ champions: [a, b, lift, se, champions, games]
    synergy_leads/leads.json       what to bring to Nico: `missing` (clear lift, no rule in the app), `clash` (clearly
                                   worse together, app says nothing) and `wrong_rules` (the app adds points, real games
                                   say worse), on two patches in a row, without the pairs in reviewed.json

    python3 data/cn/augment_pairs.py --raw raw.json && python3 data/cn/synergy_leads.py raw.json

Leads are questions, never scores: a lift can also come from two augments that belong to one build. Lifts are win-rate
points and stay in the repo; pages never show them (web/src/lib/augment-policy.ts).
"""
import collections
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
OUT = os.path.join(HERE, "synergy_leads")
MIN_GAMES = 500  # per champion and pair
MIN_CHAMPIONS = 4
CLEAR_POINTS = 1.0  # the whole 95% range past this, on both patches together
SHOWN = 40
# Random-draw cards (what you end up holding is the draw, not a pick) and Pentakill's marker and Empowers
NOT_PICKS = {1237, 1238, 1243, 237, 238, 243, 12317, 317, *range(3170, 3177)}
FIELDS = ["a", "b", "lift", "se", "champions", "games"]


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def logit(p):
    return math.log(p / (1 - p))


def lifts(raw, perf, min_games=MIN_GAMES):
    """{(a, b): {champion: (lift, variance, games)}} in win-rate points over the two augments added up (logit scale),
    each champion centered on its own mean pair lift."""
    out = collections.defaultdict(dict)
    for cid, rows in raw["champions"].items():
        c = perf["champions"].get(cid)
        if not c:
            continue
        base = c["win_rate"]
        own = {a: base + lift for a, _games, lift, *_ in c["augments"]}
        got = []
        for a, b, n, wr, *_ in rows:
            if n < min_games or a not in own or b not in own or not all(0 < x < 1 for x in (own[a], own[b], wr)):
                continue
            expected = 1 / (1 + math.exp(logit(base) - logit(own[a]) - logit(own[b])))
            got.append(((min(a, b), max(a, b)), 100 * (wr - expected), 1e4 * wr * (1 - wr) / n, n))
        if len(got) < 20:
            continue
        mean = sum(lift / v for _, lift, v, _ in got) / sum(1 / v for *_, v, _ in got)
        for key, lift, v, n in got:
            out[key][cid] = (lift - mean, v, n)
    return out


def pool(rows):
    """Random effects (DerSimonian-Laird) over (lift, variance, games): mean, standard error, between-champion sd."""
    w = [1 / v for _, v, _ in rows]
    mean = sum(r[0] * x for r, x in zip(rows, w)) / sum(w)
    q = sum(x * (r[0] - mean) ** 2 for r, x in zip(rows, w))
    den = sum(w) - sum(x * x for x in w) / sum(w)
    tau2 = max(0.0, (q - (len(rows) - 1)) / den) if den > 0 else 0.0
    w = [1 / (v + tau2) for _, v, _ in rows]
    return sum(r[0] * x for r, x in zip(rows, w)) / sum(w), 1 / math.sqrt(sum(w)), math.sqrt(tau2)


def pooled(table):
    rows = []
    for (a, b), by in table.items():
        if len(by) >= MIN_CHAMPIONS:
            mean, se, _ = pool(list(by.values()))
            rows.append([a, b, round(mean, 2), round(se, 3), len(by), sum(r[2] for r in by.values())])
    return sorted(rows)


def app_points(synergy, kept, real=None):
    """{(a, b): champions where the app still adds a rule's points}: rule rows minus the ones that champion's own real
    pair vetoes and the ones real games set (pair_points.py)."""
    veto = {(cid, a, b) for cid, rows in kept.items() for a, b, _n, _w, _e, lift in rows if lift < 0}
    veto |= {(cid, a, b) for cid, rows in (real or {}).items() for a, b, _p in rows}
    out = collections.Counter()
    for cid, rows in synergy.items():
        for p in rows:
            key = (min(p["a"], p["b"]), max(p["a"], p["b"]))
            if max(p.get("points") or 0, p.get("a_first") or 0, p.get("b_first") or 0) > 0 and (cid, *key) not in veto:
                out[key] += 1
    return out


def find_leads(new, old, points, ruled, reviewed, names):
    """Pairs clear on two patches: {"missing", "clash", "wrong_rules"}, clearest first."""
    before = {(r[0], r[1]): r for r in old}
    out = {"missing": [], "clash": [], "wrong_rules": []}
    for a, b, lift, se, champions, games in new:
        was = before.get((a, b))
        if not was or {a, b} & NOT_PICKS or f"{a}-{b}" in reviewed:
            continue
        w0, w1 = was[3] ** -2, se ** -2
        both, half = (was[2] * w0 + lift * w1) / (w0 + w1), 1.96 * (w0 + w1) ** -0.5
        if was[2] * lift <= 0:
            continue
        kind = None
        if (a, b) in ruled:
            kind = "wrong_rules" if points.get((a, b)) and both + half < 0 else None
        elif both - half >= CLEAR_POINTS:
            kind = "missing"
        elif both + half <= -CLEAR_POINTS:
            kind = "clash"
        if kind:
            row = {"a": a, "b": b, "names": [names.get(a, str(a)), names.get(b, str(b))], "lift": round(both, 1),
                   "range": round(half, 1), "champions": champions, "games": games}
            if kind == "wrong_rules":
                row["app_champions"] = points[(a, b)]
            out[kind].append(row)
    for kind, rows in out.items():
        rows.sort(key=lambda r: -(abs(r["lift"]) - r["range"]))
        out[kind] = {"count": len(rows), "top": rows[:SHOWN]}
    return out


def main():
    raw = load(sys.argv[1])
    version = raw["version"]
    os.makedirs(OUT, exist_ok=True)
    rows = pooled(lifts(raw, load(os.path.join(HERE, "augment_perf", f"{version}.json"))))
    with open(os.path.join(OUT, f"{version}.json"), "w", encoding="utf-8") as f:
        json.dump({"version": version, "date": raw["date"], "fields": FIELDS, "pairs": rows}, f, separators=(",", ":"))
        f.write("\n")
    number = lambda v: [int(x) for x in v.split(".")]
    earlier = [f[:-5] for f in os.listdir(OUT) if f[:1].isdigit() and number(f[:-5]) < number(version)]
    if not earlier:
        print(f"synergy_leads {version}: {len(rows)} pairs, no earlier patch to agree with")
        return
    old = max(earlier, key=number)
    synergy = load(os.path.join(ROOT, "data/estimates/augment_synergy.json"))["champions"]
    ruled = {(min(p["a"], p["b"]), max(p["a"], p["b"])) for r in synergy.values() for p in r}
    names = {int(k): v for k, v in load(os.path.join(ROOT, "web/src/data/augment-names.json")).items()}
    kept = load(os.path.join(HERE, "augment_pairs", f"{version}.json"))["champions"]
    points = os.path.join(HERE, "pair_points", f"{version}.json")
    real = load(points)["champions"] if os.path.exists(points) else {}
    leads = find_leads(rows, load(os.path.join(OUT, f"{old}.json"))["pairs"], app_points(synergy, kept, real), ruled,
                       load(os.path.join(OUT, "reviewed.json"))["pairs"], names)
    with open(os.path.join(OUT, "leads.json"), "w", encoding="utf-8") as f:
        json.dump({"version": version, "previous": old, "date": raw["date"], **leads}, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"synergy_leads {version} vs {old}: {len(rows)} pairs, " + ", ".join(f"{v['count']} {k}" for k, v in leads.items()))


if __name__ == "__main__":
    main()
