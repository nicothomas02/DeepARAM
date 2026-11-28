"""Which of a champion's items are there because of an augment (Nico 2026-11-28: "find out if certain augments are
taken when Sylas goes crit ... do this with all champs to determine their core build ignoring augments").
Public data has no per-player link between augments and items, and the archive has ~70 players per champion (no crit
Sylas at all), so this is an estimate from two public pieces:
  pick(c, a)   share of champion c's AramHex 16.23 games with augment a
  shift(a, i)  how much more often holders of a build item i than the same champions without it (all ten players of
               the archived lobbies, pooled over champions, web/src/data/augment-item-shift.json; z >= 3 only)
explained(c, i) = sum over a of pick(c, a) * shift(a, i), divided by i's share of c's games. Near or above 1: most of
the champion's buyers of i can be accounted for by augment holders, so i is augment-driven on c. Pooled shifts assume
the augment moves every champion alike (it doesn't: estimated).
    python3 research/augment-builds/augment_driven.py [Champion ...]
"""
import json, os, sys, collections
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = os.path.join(ROOT, "data/aramhex/patches/16.23")
items, augs = json.load(open(f"{P}/items.json")), json.load(open(f"{P}/augments.json"))
shift_meta = json.load(open(os.path.join(ROOT, "web/src/data/augment-item-shift.json"))); shift = shift_meta["pairs"]
dd = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/item.json")))["data"]
nm = {int(k) % 10000: v["name"] for k, v in dd.items()}
FIN = {int(k) % 10000 for k, v in dd.items() if v["gold"]["total"] >= 2000 and not v.get("into") and "Boots" not in v["tags"]}
an = json.load(open(os.path.join(ROOT, "web/src/data/augment-names.json"))); an = an.get("names", an)
ch = json.load(open(os.path.join(ROOT, "web/public/assets/dd/16.23.1/data/en_US/champion.json")))["data"]
name = {v["key"]: v["name"] for v in ch.values()}
out, site = {}, {}
for c, row in items.items():
    g = row["all"][0]
    if g < 1000: continue
    share = collections.Counter()
    for i, (gi, _) in row["items"].items():
        if int(i) % 10000 in FIN: share[int(i) % 10000] += gi / g
    res = []
    for i, s in share.items():
        if s < 0.02: continue
        by = [(augs.get(c, {}).get(a, [0])[0] / g * v[0], a) for a, r in shift.items() for k, v in r.items()
              if int(k) % 10000 == i and v[4] >= 3 and v[0] > 0]
        e = sum(x for x, _ in by)
        top = [an.get(a, a) for x, a in sorted(by, reverse=True)[:3] if x / s >= 0.05]
        res.append({"item": nm.get(i, i), "share": round(s, 3), "explained": round(e / s, 2), "by": top})
        if e / s >= 0.3: site.setdefault(c, {})[str(i)] = round(e / s, 2)
    out[name.get(c, c)] = sorted(res, key=lambda r: -r["explained"])
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "augment_driven.json"), "w"), indent=1)
json.dump({"made": shift_meta.get("made"), "about": "Share of a champion's buyers of an item accounted for by augment "
           "holders (estimated: AramHex 16.23 augment picks x pooled archive item shifts, z >= 3). Only 0.3+ kept; "
           "research/augment-builds/augment_driven.py.", "champions": site},
          open(os.path.join(ROOT, "web/src/data/augment-driven.json"), "w"), separators=(",", ":"))
want = sys.argv[1:] or ["Sylas"]
for n in want: print(n, json.dumps([r for r in out.get(n, []) if r["explained"] >= 0.2], indent=0))
driven = sorted(((n, r["item"], r["share"], r["explained"], r["by"]) for n, rs in out.items() for r in rs if r["explained"] >= 0.5), key=lambda x: -x[2])
print(len(driven), "champion-items 2%+ of games with half or more explained by augments; top by share:")
for d in driven[:25]: print(" ", d)
