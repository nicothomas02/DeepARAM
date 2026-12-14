"""converterBeats simulator tier (Nico 2026-12-11, card "Ship the 5"): boots a held stat-reading augment makes better than the
champion's usual boots in 5v5 fights, per champion, Projected.

Pipeline (research/augment-interactions/boots-swaps/):
  1. aug_swaps.py --aug <a> --boots berserkers,sorcerers,ionian,plated,mercurys,gluttonous,swiftness --stage screen
     (one seed, 400 trials) for Protein Shake, One Hit Wonder, Big Shot, Purist - Caster, With Haste, Armored Impact, Tap Dancer
  2. confirm.py: each champion's best boots lead of 0.8+ points, and the usual boots, with and without the augment,
     4 seeds x 800 trials -> confirm-rows.json (gain, se, none, shift, shse)
  3. real_holders.py: Nico's archive timelines, holders' finished boots vs the same champions' players (z) and their win
     with those boots vs other boots -> real.json
Kept: gain >= 1 point and > 2 se, the augment's share (shift) > 2 se and above what the boots do without it (none), and
no real veto (holders build them clearly less, z <= -2, or win clearly less with them: 20+ games, 2 se).
Adds the kept rows to web/src/data/converter-beats.json (with `champions` and `why`); converter_beats.py keeps them.
Usage: python3 research/augment-interactions/boots_swaps.py [repo]"""
import json, math, os, re, sys

root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..")
here = os.path.join(root, "research", "augment-interactions", "boots-swaps")
rows = json.load(open(os.path.join(here, "confirm-rows.json")))
real = json.load(open(os.path.join(here, "real.json")))
I = json.load(open(f"{root}/simulator/data/items.json"))["items"]
A = json.load(open(f"{root}/simulator/data/augments.json"))["augments"]
OUT = f"{root}/web/src/data/converter-beats.json"
key = lambda s: re.sub("[^a-z]", "", s.lower())


def vetoed(r):
    v = real.get(f"{r['aug']}|{r['new']}") or {}
    if (v.get("z") or 0) <= -2: return True
    n, w, wo, h = v.get("obs") or 0, v.get("win"), v.get("win_other"), v.get("holders") or 0
    if n >= 20 and w is not None and wo is not None and h > n:
        se = math.sqrt(w / 100 * (1 - w / 100) / n + wo / 100 * (1 - wo / 100) / (h - n)) * 100
        return w - wo < -2 * se
    return False


keep = {}
for r in rows:
    if not (r["gain"] >= 1 and r["gain"] > 2 * r["se"] and r["shift"] > 2 * r["shse"] and r["shift"] > r["none"]) or vetoed(r):
        continue
    keep.setdefault((r["aug"], r["old"], r["new"]), []).append(r)
out = json.load(open(OUT))
pairs = [p for p in out["pairs"] if "champions" not in p or p.get("source") == "converter_waste"]
for (aug, old, new), rs in sorted(keep.items()):
    a, b, o = A[aug], I[new], I[old]
    champs = sorted(key(r["champ"]) for r in rs)
    gain = " / ".join(f"{r['champ']} +{r['gain']:.1f}" for r in sorted(rs, key=lambda r: -r["gain"]))
    pairs.append({"augment": a["id"], "augmentName": a["name"], "replaces": o["id"], "by": b["id"], "was": o["name"],
                  "now": f"{b['name']} in 5v5 fights ({gain} win pts)", "givesUp": [], "gold": b["cost"] - o["cost"],
                  "champions": champs,
                  "why": f"{a['name']}: {b['name']} over {o['name']} in simulated 5v5 fights ({gain} win pts). Projected."})
out["pairs"] = pairs
with open(OUT, "w") as f:
    json.dump(out, f, indent=1)
    f.write("\n")
for p in pairs: print(p.get("champions"), p["augmentName"], p["replaces"], "->", p["by"], p.get("why", p["now"]))
