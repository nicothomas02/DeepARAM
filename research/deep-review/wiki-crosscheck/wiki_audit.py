#!/usr/bin/env python3
"""Cross-check every simulated champion ability against the League wiki's ability data (Nico 2026-11-30: "see what
else the simulator might be missing by cross-checking it with league wiki").

Source: data/wiki/ability_tags.json (data/wiki/ability_tags.py: the wiki's Template:Data <Champion>/<Ability> fields
and its {{tip|...}} game terms). Simulator: simulator/data/champions.json. Each check compares one structured fact:

  damage_type     the wiki's damage types against the types of the simulated hits
  cc              hard crowd control the wiki names (stun, airborne, root, charm, fear, taunt, suppression, sleep,
                  polymorph) against the simulated ability's cc
  slow            a slow the wiki names, the simulated ability has none
  attack_reset    the wiki's "basic attack reset" against attack_reset
  on_hit          the wiki's "on-hit" against applies_onhit / onhit_every (fixed in "Check every champion's default build")
  heal / shield   the wiki's heal / shield against a simulated heal / shield
  cast_time       the wiki's cast time against the simulated one (more than 0.05 s apart)
  cooldown        the wiki's max-rank cooldown against the simulated one (more than 10% apart)
  life_steal      the wiki says the ability applies life steal; the simulator heals abilities by omnivamp only
  channel         the wiki says it channels; the simulator has no lock or duration for it

The tips come from the ability's description, so a tip can also name something the ability only interacts with
("immune to slows"): each row is a lead to read on the wiki, not a verdict. Writes aggregates of public data only.

    python3 research/deep-review/wiki-crosscheck/wiki_audit.py [--out wiki-audit.json]
"""
import argparse
import json
import os
import re
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
HARD = {"stun": "stun", "airborne": "knockup", "root": "root", "charm": "charm", "fear": "fear", "flee": "fear",
        "taunt": "taunt", "suppression": "suppress", "sleep": "sleep", "drowsy": "sleep", "polymorph": "polymorph",
        "berserk": "berserk", "silence": "silence"}


def last_number(text):
    """The max-rank value of a wiki number field: '{{ap|11 to 7}}' -> 7, '{{ap|15|14|13}}' -> 13, '{{fd|0.25}}' -> 0.25."""
    if not text or text.lower() in ("none", ""):
        return 0.0 if text and text.lower() == "none" else None
    if "{{dv" in text or "{{tt" in text or "{{as" in text or "{{pp" in text:
        return None  # several forms or a formula: read by hand
    nums = re.findall(r"\d+(?:\.\d+)?", text)
    return float(nums[-1]) if nums else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(HERE, "wiki-audit.json"))
    a = ap.parse_args()
    wiki = json.load(open(os.path.join(R, "data", "wiki", "ability_tags.json")))
    champs = json.load(open(os.path.join(R, "simulator", "data", "champions.json")))["champions"]
    gaps = defaultdict(list)
    compared = 0
    for c in champs:
        w = wiki.get(c["id"]) or wiki.get(c["name"])
        if not w:
            gaps["no_wiki_data"].append(c["id"])
            continue
        for ab in c["abilities"]:
            slot = ab["slot"]
            wa = w.get(slot)
            if not wa:
                continue
            compared += 1
            tips = set(wa.get("tips", []))
            where = f"{c['id']} {slot} ({wa.get('name')})"
            sim_types = {h["type"] for h in ab.get("hits", [])}
            wt = {t for t in ("physical", "magic", "true") if t in (wa.get("damagetype") or "").lower()}
            if wt and sim_types and not (wt & sim_types):
                gaps["damage_type"].append(f"{where}: wiki {sorted(wt)}, sim {sorted(sim_types)}")
            if wt and not sim_types and not ab.get("heal") and not ab.get("shield") and ab.get("area") != "none":
                gaps["no_damage_simulated"].append(f"{where}: wiki deals {sorted(wt)} damage, sim has no hit")
            sim_cc = (ab.get("cc") or {}).get("type") if isinstance(ab.get("cc"), dict) else None
            wiki_hard = sorted({HARD[t] for t in tips if t in HARD})
            if wiki_hard and sim_cc not in wiki_hard:
                gaps["cc"].append(f"{where}: wiki {wiki_hard}, sim {sim_cc}")
            if "slow" in tips and not sim_cc and not wiki_hard:
                gaps["slow"].append(f"{where}: wiki slows, sim no cc")
            if ("basic attack reset" in tips) != bool(ab.get("attack_reset")):
                gaps["attack_reset"].append(f"{where}: wiki {'resets' if 'basic attack reset' in tips else 'no reset'}, "
                                            f"sim {'resets' if ab.get('attack_reset') else 'no reset'}")
            if "on-hit" in tips and not (ab.get("applies_onhit") or ab.get("onhit_every")):
                gaps["on_hit"].append(where)
            if "heal" in tips and not (ab.get("heal") or ab.get("ally_heal")):
                gaps["heal"].append(where)
            if "shield" in tips and not ab.get("shield"):
                gaps["shield"].append(where)
            if "applies lifesteal" in tips or "applies life steal" in tips:
                gaps["life_steal"].append(where)
            if "channel" in tips and not (ab.get("lock") or ab.get("duration")):
                gaps["channel"].append(where)
            ct = last_number(wa.get("cast time", ""))
            if ct is not None and abs(ct - ab.get("cast_time", 0.25)) > 0.05:
                gaps["cast_time"].append(f"{where}: wiki {ct:g}, sim {ab.get('cast_time')}")
            cd = last_number(wa.get("cooldown", ""))
            if cd and ab.get("cooldown") and abs(cd - ab["cooldown"]) / cd > 0.10:
                gaps["cooldown"].append(f"{where}: wiki {cd:g}, sim {ab['cooldown']}")
    report = {"compared_abilities": compared, "counts": {k: len(v) for k, v in sorted(gaps.items(), key=lambda kv: -len(kv[1]))},
              "gaps": dict(gaps)}
    with open(a.out, "w") as f:
        json.dump(report, f, indent=1)
    print(json.dumps(report["counts"], indent=1))


if __name__ == "__main__":
    main()
