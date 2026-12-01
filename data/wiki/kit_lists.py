#!/usr/bin/env python3
"""Champion lists the build engine reads, derived from the game's own text instead of written by hand.

Nico 2026-11-30 ("remove the champion-specific rules", chose "Yes, all six"): the engine's hand-written champion lists
become rules over Riot's and the wiki's ability text, so a new champion or a kit change lands without anyone editing
a list.

  critToAd   champions whose innate turns critical strike chance past 100% into attack damage (wiki conversions,
             data/wiki/kit_facts.json): crit cap doesn't apply to them (engine critCap). Senna's excess crit becomes
             life steal, so she stays out.
  rPassive   champions whose ultimate has a passive that works once it has a point (Riot's R tooltip in Data Dragon
             has a "Passive:" heading, or its description says the ultimate works "passively"): with Back to Basics
             (no ultimate cast) the level-up reminder still puts points in R for them (engine skillUp). A mention of
             another ability's passive doesn't count: Lux's R "triggers Lux's passive" and Galio's grants "Shield of
             Durand's passive Shield" only when cast. Against the old hand list (2026-11-20) this drops Galio, Lux,
             Sona and Teemo, whose current R text has no passive.

Writes web/src/data/kit-lists.json.  python3 data/wiki/kit_lists.py  (standard library; reads the newest Data Dragon
copy in web/public/assets/dd and data/wiki/kit_facts.json, no network)
"""
import glob
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web" / "src" / "data" / "kit-lists.json"
FACTS = Path(__file__).with_name("kit_facts.json")

CRIT_TO_AD = re.compile(r"critical strike chance in excess of 100% is converted into [\d.]+ bonus attack damage", re.I)
# "Passive:" as a heading in the tooltip (Annie, Jax, Kayn...), or the description saying the R works passively
# (Rek'Sai's marks). Template variables ({{ rpassivestacks }}, @Var@) and markup are removed first, so Draven's,
# Neeko's and Varus' variable names don't count.
PASSIVE_HEAD = re.compile(r"(?:^|[.!?:]\s*|\s)(?:Mini \w+ )?Passive\s*:", re.I)
PASSIVELY = re.compile(r"\bpassively\b", re.I)


def key(name):
    return re.sub(r"[^a-z]", "", name.lower())


def clean(text):
    text = re.sub(r"\{\{[^}]*\}\}|@[^@]*@", "", text or "")
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text)).strip()


def dd_dir():
    dirs = sorted(glob.glob(str(ROOT / "web" / "public" / "assets" / "dd" / "[0-9]*")),
                  key=lambda p: [int(x) for x in os.path.basename(p).split(".")])
    return Path(dirs[-1]) / "data" / "en_US"


def r_passive():
    out = []
    base = dd_dir()
    for v in json.loads((base / "champion.json").read_text(encoding="utf-8"))["data"].values():
        f = base / "champion" / f"{v['id']}.json"
        if not f.exists():
            continue
        r = json.loads(f.read_text(encoding="utf-8"))["data"][v["id"]]["spells"][3]
        if PASSIVE_HEAD.search(clean(r.get("tooltip"))) or PASSIVELY.search(clean(r.get("description"))):
            out.append(key(v["id"]))
    return sorted(out)


def crit_to_ad():
    champs = json.loads(FACTS.read_text(encoding="utf-8"))["champions"]
    return sorted(key(a) for a, c in champs.items() if any(CRIT_TO_AD.search(s) for s in c.get("conversions") or []))


if __name__ == "__main__":
    data = {"about": "Champion lists derived from game text (data/wiki/kit_lists.py): critToAd = innate turns crit past "
                     "100% into attack damage (wiki); rPassive = the ultimate has a passive (Riot's R tooltip).",
            "dd": dd_dir().parent.parent.name, "critToAd": crit_to_ad(), "rPassive": r_passive()}
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"critToAd {data['critToAd']}\nrPassive {len(data['rPassive'])}: {data['rPassive']}")
