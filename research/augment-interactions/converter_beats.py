"""Converter dominance (converterBeats): items a held stat-converting augment makes strictly better than another item
of the same kind (boots vs boots, legendary vs legendary). Nico 2026-12-11: a general rule from simple stat
comparisons, not item- or champion-specific cases.

For every augment whose simulator effects convert or add stats (simulator/data/augments.json; the conversions as
simulator/src/champ.cpp applies them), each item's stats and numeric effects (simulator/data/items.json) are converted.
Item B beats item A with the augment when
  - B has at least as much of every stat and effect after conversion, and more of one,
  - that was not already true without the augment (no converter needed),
  - and A has no named passive or active B lacks (game text, web/src/data/descriptions.json: Morellonomicon's and
    Chempunk's anti-heal trigger on different damage, Actualizer's active isn't simulated). A passive that is only
    Summoner Spell Haste (Ionian Boots) is a stat the simulator doesn't value: it is listed as what B gives up, with the
    gold difference, so the card can say so.
Writes web/src/data/converter-beats.json. Usage: python3 research/augment-interactions/converter_beats.py [repo]"""
import json, re, sys, os

root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..")
I = json.load(open(f"{root}/simulator/data/items.json"))["items"]
A = json.load(open(f"{root}/simulator/data/augments.json"))["augments"]
DESC = json.load(open(f"{root}/web/src/data/descriptions.json"))["items"]
NAMES = {"ad": "AD", "ap": "AP", "as": "attack speed", "ah": "ability haste", "hp": "health", "armor": "armor", "mr": "magic resist",
         "mana": "mana", "lethality": "lethality", "magic_pen": "magic pen", "crit_damage": "crit damage", "omnivamp": "omnivamp",
         "hsp": "heal and shield power"}
CONV = ("ap_to_ad", "ad_to_ap", "ad_to_as", "as_to_crit", "as_to_ah", "mana_to_ap", "mana_to_hp", "ap_per_bonus_hp",
        "hp_to_lethality", "ah_per_ap", "omnivamp_per_ap", "hsp_per_resist")


def vec(it):
    v = {}
    for k, x in (it.get("stats") or {}).items():
        if isinstance(x, (int, float)) and not isinstance(x, bool): v[k] = float(x)
    for k, x in (it.get("effects") or {}).items():
        v["fx:" + k] = float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) else ("other", json.dumps(x, sort_keys=True))
    return v


def convert(v, fx):
    v = dict(v)
    g = lambda k: v.get(k, 0.0)

    def move(src, dst, rate, keep=False):
        if g(src):
            v[dst] = g(dst) + rate * g(src)
            if not keep: v.pop(src, None)
    # champ.cpp order: AP<->AD, AD->AS, AS->crit damage, AS->haste, mana, health, then the stats that read AP/resists
    if fx.get("ap_to_ad"): move("ap", "ad", fx["ap_to_ad"])
    if fx.get("ad_to_ap"): move("ad", "ap", fx["ad_to_ap"])
    if fx.get("ad_to_as"): move("ad", "as", fx["ad_to_as"])
    if fx.get("as_to_crit") and g("as"):
        m = fx["as_to_crit"] * g("as")
        v["as"] = g("as") - m
        v["crit_damage"] = g("crit_damage") + m * fx.get("as_crit_rate", 0)
    if fx.get("as_to_ah"): move("as", "ah", fx["as_to_ah"] * 100)
    if fx.get("mana_to_ap"): move("mana", "ap", fx["mana_to_ap"])
    if fx.get("mana_to_hp"): move("mana", "hp", fx["mana_to_hp"], keep=True)
    if fx.get("ap_per_bonus_hp"): move("hp", "ap", fx["ap_per_bonus_hp"], keep=True)
    if fx.get("hp_to_lethality"): move("hp", "lethality", fx["hp_to_lethality"])
    if fx.get("ah_per_ap"): move("ap", "ah", fx["ah_per_ap"], keep=True)
    if fx.get("omnivamp_per_ap"): move("ap", "omnivamp", fx["omnivamp_per_ap"], keep=True)
    if fx.get("hsp_per_resist"): v["hsp"] = g("hsp") + fx["hsp_per_resist"] * (g("armor") + g("mr"))
    return v


def beats(b, a):
    strict = False
    for k in set(a) | set(b):
        x, y = b.get(k, 0.0), a.get(k, 0.0)
        if isinstance(x, tuple) or isinstance(y, tuple):
            if x != y: return False
            continue
        if x < y - 1e-9: return False
        if x > y + 1e-9: strict = True
    return strict


def passives(it):
    text = DESC.get(str(it["id"]), "")
    out, side = set(), []
    for name, body in re.findall(r"§([^§]+)§\s*([^§]*)", text):
        m = re.fullmatch(r"\s*Gain (\d+) Summoner Spell Haste\.?\s*", body)
        if m: side.append(f"{m.group(1)} summoner spell haste")
        else: out.add(name.strip())
    return out, side


def fmt(v, keys):
    return ", ".join(f"{round(v[k], 1):g} {NAMES.get(k, k)}" for k in keys if not k.startswith("fx:") and v.get(k))


rows = []
for ak, aug in A.items():
    fx = aug.get("effects") or {}
    if not any(fx.get(c) for c in CONV) or aug.get("id") is None: continue
    for slot in ("boots", "legendary"):
        names = [n for n, it in I.items() if it["slot"] == slot]
        for a in names:
            pa, side = passives(I[a])
            for b in names:
                if a == b: continue
                pb, _ = passives(I[b])
                if not pa <= pb: continue
                va, vb = vec(I[a]), vec(I[b])
                if beats(vb, va): continue
                ca, cb = convert(va, fx), convert(vb, fx)
                if not beats(cb, ca): continue
                keys = sorted(k for k in set(ca) | set(cb) if not k.startswith("fx:") and k in NAMES)
                gold = I[b]["cost"] - I[a]["cost"]
                rows.append({"augment": aug["id"], "augmentName": aug["name"], "replaces": I[a]["id"], "by": I[b]["id"],
                             "was": fmt(ca, keys), "now": fmt(cb, keys), "givesUp": side, "gold": gold})
rows.sort(key=lambda r: (r["augment"], r["replaces"], r["by"]))
# The simulator tier's per-champion rows (boots_swaps.py) stay.
prev = json.load(open(f"{root}/web/src/data/converter-beats.json")) if os.path.exists(f"{root}/web/src/data/converter-beats.json") else {"pairs": []}
out = {"about": __doc__.strip().split("\n\n")[0].replace("\n", " ") + " Built by research/augment-interactions/converter_beats.py;"
                " rows with `champions` by boots_swaps.py and converter_waste.py (simulator tier, Projected).",
       "pairs": rows + [p for p in prev["pairs"] if "champions" in p]}
with open(f"{root}/web/src/data/converter-beats.json", "w") as f:
    json.dump(out, f, indent=1)
    f.write("\n")
for r in rows: print(f"{r['augmentName']}: {r['replaces']} -> {r['by']}  {r['was']}  ->  {r['now']}  gives up: {r['givesUp']} gold {r['gold']:+d}")
print(len(rows), "pairs")
