"""Text and client values of every augment taken out of Mayhem (simulator/data/removed/augments.json), from the last
patch each was in: the tooltip (CommunityDragon <patch>/game/en_us/data/menu/en_us/lol.stringtable.json, the
augment's DescriptionTra/AugmentTooltipTra key), its spell's DataValues and calculation names. For modeling them
(thread "Model unmodeled augments' build effects", Nico 2026-11-28: keep removed augments testable).
    python3 research/deep-review/removed-augments/dossier.py   -> dossier.md next to it
"""
import json, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "deeparam-sim", "patches")
REM = json.load(open(os.path.join(ROOT, "simulator/data/removed/augments.json")))["augments"]
STR = {}


def strings(v):
    if v not in STR:
        p = os.path.join(CACHE, v, "lol.stringtable.json")
        if not os.path.exists(p):  # nearest downloaded patch at or after v
            have = sorted((d for d in os.listdir(CACHE) if os.path.exists(os.path.join(CACHE, d, "lol.stringtable.json"))),
                          key=lambda d: [int(x) for x in d.split(".")])
            later = [d for d in have if [int(x) for x in d.split(".")] >= [int(x) for x in v.split(".")]]
            p = os.path.join(CACHE, (later or have)[0], "lol.stringtable.json")
        d = json.load(open(p))
        STR[v] = {k.lower(): s for k, s in d.get("entries", d).items()}
    return STR[v]


def main():
    out = ["# Removed Mayhem augments: text and client values (last patch each was in)", ""]
    for key, a in REM.items():
        if not a.get("removed"): continue
        v = a["removed"]["last"]
        kiwi = json.load(open(os.path.join(CACHE, v, "kiwi.bin.json")))
        e = next(x for x in kiwi.values() if isinstance(x, dict) and x.get("__type") == "AugmentData" and x.get("AugmentPlatformId") == a["id"])
        sp = (kiwi.get(e["RootSpell"]) or {}).get("mSpell") or {}
        vals = {d.get("name") or d.get("mName") or "?": (d.get("values") or d.get("mValues") or [0])[0] for d in sp.get("DataValues") or sp.get("mDataValues") or []}
        st = strings(v)
        text = st.get((e.get("AugmentTooltipTra") or "").lower()) or st.get((e.get("DescriptionTra") or "").lower()) or ""
        def sub(m):
            name, mult = m.group(1), m.group(2)
            if name in vals:
                x = vals[name] * (float(mult) if mult else 1)
                return f"{x:g}"
            return "@" + m.group(0).strip("@") + "@"
        text = re.sub(r"@([A-Za-z0-9_]+)(?:\*([0-9.]+))?@", sub, re.sub(r"<[^>]+>", " ", text))
        calcs = list((sp.get("mSpellCalculations") or {}).keys())
        mark = "MODELED" if a.get("stats") or a.get("effects") else "not modeled"
        out += [f"## {a['name']} ({a['id']}, {a['rarity']}, {a['removed']['first']}-{v}) {mark}", "", text.strip() or "(no text)", "",
                "DataValues: " + (", ".join(f"{k}={x:g}" for k, x in vals.items()) or "-"), "",
                "Calculations: " + (", ".join(calcs) or "-"), ""]
    open(os.path.join(HERE, "dossier.md"), "w").write("\n".join(out))
    print(sum(1 for a in REM.values() if a.get("removed")), "removed augments written")


if __name__ == "__main__":
    main()
