#!/usr/bin/env python3
"""Every Mayhem augment in the simulator against its League wiki description (Nico 2026-11-30: "make sure simulator
is also checking augment descriptions on wiki").

Source: data/wiki/mayhem_augments.json (name -> the wiki's description, data/wiki/mayhem_augments.py). Simulator:
simulator/data/augments.json. Reports:
  missing_in_sim   augments the wiki lists that the simulator has no record of
  unmodeled        records with no effects or stats (the simulator treats them as doing nothing), with the wiki text
  number_leads     modeled augments with a number in their effects that the wiki text doesn't contain (as is, or as a
                   percent): a lead to read, since many effects are derived (an average, a per-second rate, an assumed
                   stack count the note explains)
Public data only.   python3 research/deep-review/wiki-crosscheck/augment_audit.py [--out augment-audit.json]
"""
import argparse
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
FLAGS = {"trig_on", "trig_per_target", "trig_type", "trig_ult", "trig_around_me", "trig_can_crit", "trig_onhit_aug"}


def numbers(text):
    out = set()
    for m in re.findall(r"\d+(?:\.\d+)?", text.replace(",", "")):
        v = float(m)
        out.update({round(v, 4), round(v / 100, 4)})
    return out


def norm(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(HERE, "augment-audit.json"))
    a = ap.parse_args()
    wiki = json.load(open(os.path.join(R, "data", "wiki", "mayhem_augments.json")))
    sim = json.load(open(os.path.join(R, "simulator", "data", "augments.json")))["augments"]
    by_name = {v["name"]: (k, v) for k, v in sim.items()}
    known = {norm(n) for n in by_name}
    wiki = {next((n for n in by_name if norm(n) == norm(w)), w): t for w, t in wiki.items()}
    missing = sorted(n for n in wiki if norm(n) not in known)
    unmodeled, leads = [], []
    for name, (key, rec) in sorted(by_name.items()):
        text = wiki.get(name)
        fx = {**(rec.get("stats") or {}), **(rec.get("effects") or {})}
        if not fx:
            unmodeled.append({"augment": name, "key": key, "sim_note": rec.get("note", ""), "wiki": text})
            continue
        if not text:
            continue
        have = numbers(text)
        odd = {k: v for k, v in fx.items() if k not in FLAGS and isinstance(v, (int, float)) and v not in (0, 1)
               and round(float(v), 4) not in have and round(abs(float(v)), 4) not in have}
        if odd:
            leads.append({"augment": name, "key": key, "not_in_wiki_text": odd, "sim_note": rec.get("note", ""), "wiki": text})
    report = {"wiki_augments": len(wiki), "sim_augments": len(sim), "missing_in_sim": missing,
              "unmodeled": unmodeled, "number_leads": leads,
              "counts": {"missing_in_sim": len(missing), "unmodeled": len(unmodeled), "number_leads": len(leads)}}
    with open(a.out, "w") as f:
        json.dump(report, f, indent=1)
    print(json.dumps(report["counts"]))


if __name__ == "__main__":
    main()
