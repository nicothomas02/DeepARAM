"""Held-out check of the co-own gate (owner archive; the swaps' real leads come from AramHex, which never saw these
games): for swaps the gate drops, players who ended with the replacement and NOT the card item vs with the card item and
not the replacement (what the swap claimed), and vs with both (what buyers actually did). Win minus champion average,
pooled within swap like min_pick_sweep.py.  python3 co_own_heldout.py <archive dir> <recheck-log.json>"""
import gzip, json, math, os, sys
from collections import defaultdict
A, LOG = sys.argv[1:3]
BOUGHT = {int(k): v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web", "src", "data", "item-transforms.json"))).items()}
rows = json.load(open(LOG))["swaps"]
dropped = [(r["id"], r["card_id"] % 10000, r["swap_id"] % 10000) for r in rows if "also own" in (r.get("why") or "") and r["verdict"] == "drop"]
kept = [(r["id"], r["card_id"] % 10000, r["swap_id"] % 10000) for r in rows if r["verdict"] == "keep" and not r.get("moved_from")]
P = defaultdict(list)
for fn in sorted(os.listdir(os.path.join(A, "games"))):
    try: g = json.load(gzip.open(os.path.join(A, "games", fn)))
    except Exception: continue
    for p in g["participants"]:
        st = p.get("stats", {})
        P[p["championId"]].append((1 if st.get("win") else 0, {BOUGHT.get(i, i) for i in (st.get(f"item{k}", 0) % 10000 for k in range(7))}))
def pooled(sw, a_sel, b_sel):
    num = den = var = 0; na = nb = 0
    for c, f, l in sw:
        ps = P.get(c, []); base = sum(w for w, _ in ps) / max(1, len(ps))
        a = [w for w, it in ps if a_sel(f, l, it)]; b = [w for w, it in ps if b_sel(f, l, it)]
        if not a or not b: continue
        pa, pb = sum(a) / len(a), sum(b) / len(b); w = len(a) * len(b) / (len(a) + len(b))
        num += w * (pa - pb); den += w; pp = (sum(a) + sum(b)) / (len(a) + len(b))
        var += w * w * pp * (1 - pp) * (1 / len(a) + 1 / len(b)); na += len(a); nb += len(b)
    return f"{100 * num / den:+.1f} +- {100 * math.sqrt(var) / den:.1f} pts ({na} vs {nb} players)" if den else "n/a"
only_l = lambda f, l, it: l in it and f not in it
only_f = lambda f, l, it: f in it and l not in it
both = lambda f, l, it: f in it and l in it
for lab, sw in (("dropped by the co-own gate", dropped), ("kept swaps", kept)):
    print(f"== {lab}: {len(sw)} swaps")
    print("  replacement without card item vs card item without replacement:", pooled(sw, only_l, only_f))
    print("  both vs card item without replacement:                        ", pooled(sw, both, only_f))
    print("  both vs replacement without card item:                        ", pooled(sw, both, only_l))
