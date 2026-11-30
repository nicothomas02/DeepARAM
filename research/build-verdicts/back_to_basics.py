"""Back to Basics (no ultimate, +35% ability damage and healing, 70 haste): where losing the ultimate flips a champion's
best build. Generic, no champion list (Nico 2026-11-30: Katarina goes AP with it because her R is the reason she
builds on-hit). For every champion: its best-winning usual build vs each other usual/niche build, plus an "own other
type" build (the champion's own most-bought legendaries of the other damage type, AramHex 16.23, 300+ games each),
6 items, with and without Back to Basics; a flip is a clear main win without it and a clear alt win with it.
Writes research/build-verdicts/back_to_basics.json."""
import glob, json, os, sys
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_verdicts as bv  # noqa: E402
ut = bv.ut
ROOT = bv.ROOT
dd = json.load(open(sorted(glob.glob(os.path.join(ROOT, "web/public/assets/dd/*/data/en_US/item.json")))[-1]))["data"]
items = json.load(open(os.path.join(ROOT, "data/aramhex/patches/16.23/items.json")))


def kind(i):
    d = dd.get(str(i))
    if not d or d.get("gold", {}).get("total", 0) < 2000 or d.get("into") or "Boots" in d.get("tags", []): return None
    t = set(d.get("tags", []))
    ap, ad = "SpellDamage" in t, bool(t & {"Damage", "CriticalStrike", "ArmorPenetration"})
    return "ap" if ap and not ad else "ad" if ad and not ap else None


def own_other(cid, main6):
    v = items.get(cid)
    if not v: return None
    mk = [kind(i) for i in main6 if kind(i)]
    other = "ad" if mk.count("ap") > mk.count("ad") else "ap"
    rank = sorted(((g, int(i) % 10000) for i, (g, _) in v["items"].items() if g >= 300), reverse=True)
    pick = []
    for _, i in rank:
        if kind(i) == other and ut.KEY.get(i) and i not in pick: pick.append(i)
    boots = [i for i in main6 if dd.get(str(i), {}).get("tags") and "Boots" in dd[str(i)]["tags"]][:1]
    b = boots + pick[:6 - len(boots)]
    return ("own " + other, b) if len(pick) >= 5 else None


def todo():
    for cid, rows in bv.arch.items():
        champ = ut.names.get(int(cid))
        if not champ or champ.lower() not in ut.CROLE: continue
        main = max(rows, key=lambda b: b.get("win_rate") or 0)
        m6 = bv.items6(main)
        if len(m6) < 5: continue
        alts = [(b["style"], bv.items6(b)) for b in list(rows) + bv.niche.get(cid, []) if b is not main and b["style"] != main["style"]]
        o = own_other(cid, m6)
        if o: alts.append(o)
        role = ut.CROLE.get(champ.lower()) or ""
        for style, a6 in alts:
            if len(a6) >= 5:
                for aug in (None, "back_to_basics"):
                    yield {"champion": champ, "id": int(cid), "main": main["style"], "alt": style, "role": role, "augment": aug,
                           "main_items": m6, "alt_items": a6}


if __name__ == "__main__":
    ut.SEEDS = [7, 8]
    with ThreadPoolExecutor(4) as ex:
        res = [r for r in ex.map(bv.run, list(todo())) if r]
    pair = {}
    for r in res: pair.setdefault((r["champion"], r["alt"]), {})[r["augment"]] = r
    out = []
    for (ch, alt), d in pair.items():
        a, b = d.get(None), d.get("back_to_basics")
        if a and b: out.append({"champion": ch, "main": a["main"], "alt": alt, "lead": a["lead"], "lead_btb": b["lead"], "shift": round(b["lead"] - a["lead"], 1),
                                "flip": a["verdict"] != "alt" and b["verdict"] == "alt", "alt_items": a["alt_items"]})
    out.sort(key=lambda r: -r["shift"])
    json.dump(out, open(os.path.join(HERE, "back_to_basics.json"), "w"), indent=1)
    for r in out[:30]: print(r["champion"], r["main"], "->", r["alt"], r["lead"], "->", r["lead_btb"], "FLIP" if r["flip"] else "")
