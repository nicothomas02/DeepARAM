#!/usr/bin/env python3
"""Build interaction sweep: runs champion x augment and champion x item combinations through the simulator and
flags bugs and odd results (Nico 2026-11-29: build tests, synergies and interactions keep running in the
background on idle compute).

Two inputs, both optional:
  --sweep          every champion's most-played real build (tools/real_builds.py, public data), then each
                   modeled augment in the champion's Mayhem pool in its last augment slot, and each legendary
                   item in its last item slot, each against the build with that slot empty;
  --cases FILE     JSON lines of builds to check as they are, one per row:
                   {"champ": name, id or championId, "augments": [ids], "items": [ids], "headliner": name?, "patch": "16.23"?}
                   (game ids, as League reports them; headliner by name, e.g. "K/DA", which allows a 5th augment;
                   unknown ids are skipped and counted; patch is kept for reference, the live data is used).

Flags:
  crash        the simulator exited with an error or printed no JSON;
  bad_number   a NaN, infinite or negative number in the result;
  no_damage    a build that deals no damage at all;
  outlier_up   one augment or item raises the champion's damage per second by more than OUTLIER_UP (x2.5),
               a likely double count; outlier_down: lowers it to under OUTLIER_DOWN (x0.4) of the build
               without it;
  odd_one      a champion's change from an augment or item is over Z_ODD standard deviations away from what
               the same augment or item does for every other champion (a champion-specific interaction to check);
  no_op        an augment with modeled effects that changes nothing for any champion it was tried on
               (item upgrades are tried with their item in the build);
  dead_here    an augment that changes nothing at all for one champion (every number of the summary the same, same
               seed) in a fight size where it changes something for others: a condition that never comes true for that
               champion (a range, a damage type, an ability kind, a trigger the kit never sets off). Ranked by how often
               the champion takes it;
  no_ability_onhit  an on-hit or next-attack effect (its keys say on-hit, a cooldown cut per hit, a mark consumed by
               on-hit) that Ethereal Weapon's ability on-hits add nothing to on any champion (--pairs): the effect
               ignores on-hits from abilities.
Fights are five against five (team_size=5) unless --set team_size=N says otherwise; --sizes 1,3,5 runs the augment
checks (no_op, dead_here) at each fight size instead, since an effect can be live in one and dead in another.
The report lists every flag with its champion, build and numbers. It holds simulator output only.

    python3 simulator/tools/build_sweep.py --sweep [--cases FILE] [--trials 150] --out sweep.json
"""
import argparse
import concurrent.futures as cf
import json
import math
import os
import statistics as st
import subprocess
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from real_builds import load, real_build  # noqa: E402

OUTLIER_UP, OUTLIER_DOWN, Z_ODD, MIN_PEERS = 2.5, 0.4, 5.0, 20


# Effect keys that make an augment an on-hit or next-attack effect, which an ability's on-hit (Ethereal Weapon) should
# also set off (--pairs).
ONHIT_KEYS = ("trig_onhit_aug", "attack_cdr_flat", "crimson_refund", "onhit_", "spellblade")
# Effects that act on your ultimate (Final Form, Ultimate Recursion...): an augment that seals it (Back to Basics,
# no_ult) makes them do nothing, as in the game, so they're measured on the build without the sealing augment.
ULT_KEYS = ("r_", "ah_r", "terrain_ult")
SUMMARY_KEYS = ("mean_dps", "damage_per_fight", "damage_taken", "damage_mitigated", "healing", "shielding",
                "heal_shield_out", "heal_shield_allies", "cc_seconds", "time_alive", "bonus_move_speed",
                "kills_per_minute", "ally_amp", "ally_gain")


def same(a, b):
    """Every number of two summaries is the same (same seed: the same fights)."""
    return all(a.get(k) == b.get(k) for k in SUMMARY_KEYS)


def run(args):
    champ, items, augs, trials, extra = args
    cmd = [os.path.join(SIM, "mayhem_sim"), "--champ", champ, "--json", "--trials", str(trials), "--threads", "1", "--seed", "7"]
    if items:
        cmd += ["--items", ",".join(items)]
    if augs:
        cmd += ["--augs", ",".join(augs)]
    cmd += list(extra)
    r = None
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIM, timeout=120)
        s = json.loads(r.stdout)["builds"][0]["summary"]
    except (ValueError, KeyError, IndexError, TypeError, subprocess.TimeoutExpired) as e:
        err = ((r.stderr if r is not None else "") or str(e)).strip().splitlines()
        return {"error": (err or ["no output"])[0][:160]}
    return {"summary": s}


def bad_numbers(s, path=""):
    out = []
    for k, v in (s.items() if isinstance(s, dict) else []):
        if isinstance(v, dict):
            out += bad_numbers(v, f"{path}{k}.")
        elif isinstance(v, (int, float)) and (math.isnan(v) or math.isinf(v) or v < 0):
            out.append(f"{path}{k}={v}")
    return out


def size_note(f):
    return f" ({f['size']} enemies)" if f.get("size") else ""


def markdown(report, per_flag=15):
    """A short summary: counts, then the first few of each flag, largest effects first."""
    out = [f"## Build interactions\n\n{report['runs']:,} simulated builds ({report['trials']} fights each)."]
    if report["skipped"]:
        out.append("Skipped: " + ", ".join(f"{k} {v}" for k, v in report["skipped"].items()) + ".")
    if not report["flags"]:
        return "\n\n".join(out + ["Nothing flagged."]) + "\n"
    out.append(" · ".join(f"{k} {v}" for k, v in report["flag_counts"].items()))
    by = defaultdict(list)
    grouped = defaultdict(list)  # dead_here by augment and fight size: the champions it is dead for
    seen = set()
    for f in report["flags"]:
        # The same finding at each fight size (a stat that reads wrong whatever the fight) is listed once.
        key = (f["flag"], f.get("kind"), f.get("champion"), f.get("what"), str(f.get("values") or f.get("error") or ""))
        if f["flag"] in ("bad_number", "crash"):
            if key in seen:
                continue
            seen.add(key)
        if f["flag"] == "dead_here":
            grouped[(f["what"], f.get("size"))].append(f)
        else:
            by[f["flag"]].append(f)
    for (what, size), fs in grouped.items():
        by["dead_here"].append({"flag": "dead_here", "what": what, "size": size, "champion": ", ".join(sorted(f["champion"] for f in fs)[:8]) +
                                (f" +{len(fs) - 8}" if len(fs) > 8 else ""), "n": len(fs), "live_on": fs[0]["live_on"]})
    for flag, fs in sorted(by.items()):
        fs.sort(key=lambda f: (-f.get("n", 0), -abs(math.log(max(f.get("ratio", 1), 1e-6)))))
        rows = []
        for f in fs[:per_flag]:
            what = f.get("what") or ""
            if flag in ("odd_one",):
                rows.append(f"| {f['champion']} | {f['kind']} {what} | x{f['ratio']} (others x{f['typical']}, z {f['z']}) |")
            elif flag == "no_op":
                rows.append(f"| | augment {what} | no change on {f['champions']} champions{size_note(f)} |")
            elif flag == "dead_here":
                rows.append(f"| {f['champion']} | augment {what} | no change at all on {f['n']}{size_note(f)}; live on {f['live_on']} others |")
            elif flag == "no_ability_onhit":
                rows.append(f"| | augment {what} | Ethereal's ability on-hits add nothing on {f['champions']} champions |")
            else:
                note = f.get("error") or (f"x{f['ratio']}" if "ratio" in f else ", ".join(f.get("values", [])))
                rows.append(f"| {f.get('champion', '')} | {f.get('kind', '')} {what} | {note} |")
        more = f"\n\n{len(fs) - per_flag} more in the report." if len(fs) > per_flag else ""
        out.append(f"### {flag} ({len(fs)})\n\n| Champion | Change | Result |\n|---|---|---|\n" + "\n".join(rows) + more)
    return "\n\n".join(out) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sweep", action="store_true")
    ap.add_argument("--cases")
    ap.add_argument("--trials", default="150")
    ap.add_argument("--champions", help="comma-separated champion ids to limit the sweep to")
    ap.add_argument("--set", action="append", default=[], help="key=value passed to the simulator")
    ap.add_argument("--out", required=True)
    ap.add_argument("--md", help="also write a short Markdown summary here (run page, findings issue)")
    ap.add_argument("--sizes", help="comma-separated fight sizes (team_size) for the augment checks, e.g. 1,3,5")
    ap.add_argument("--pairs", action="store_true", help="also try each on-hit augment with Ethereal Weapon")
    a = ap.parse_args()
    # Five-against-five fights by default (ARAM): one enemy hides every effect that reaches a second one (Typhoon).
    sets = a.set if any(kv.startswith("team_size=") for kv in a.set) else a.set + ["team_size=5"]
    extra = [x for kv in sets for x in ("--set", kv)]
    by_id, aug_by_id = load()
    items = json.load(open(os.path.join(SIM, "data", "items.json")))["items"]
    augs = json.load(open(os.path.join(SIM, "data", "augments.json")))["augments"]
    modeled = {k for k, v in augs.items() if v.get("stats") or v.get("effects")}
    pools = json.load(open(os.path.join(SIM, "data", "augment_pools.json")))["pools"]
    champs = json.load(open(os.path.join(SIM, "data", "champions.json")))["champions"]
    by_key = {}
    for c in champs:
        for k in (c["id"], c["id"].lower(), c.get("name", c["id"]).lower(), str(c["champion_id"])):
            by_key[k] = c
    # Headliners by key or name ("Pentakill", "K/DA"): K/DA and Superfans give a 5th augment.
    headliners = {}
    for k, v in json.load(open(os.path.join(SIM, "data", "headliners.json")))["headliners"].items():
        headliners[k.lower()] = headliners[v.get("name", k).lower()] = v
    legendaries = sorted(k for k, v in items.items() if v.get("slot") == "legendary")
    if a.champions:
        keep = set(a.champions.split(","))
        champs = [c for c in champs if c["id"] in keep]

    jobs, meta = [], []

    def add(kind, c, its, ags, what=None, size=None, ref=None):
        ex = extra if size is None else [x for x in extra] + ["--set", f"team_size={size}"]
        jobs.append((c["id"], its, ags, a.trials, ex))
        meta.append({"kind": kind, "champion": c["id"], "items": its, "augments": ags, "what": what, "size": size,
                     **({"ref": ref} if ref else {})})

    sizes = [int(x) for x in a.sizes.split(",")] if a.sizes else [None]
    onhit = {k for k in modeled if any(any(h in e for h in ONHIT_KEYS) for e in (augs[k].get("effects") or {}))}

    skipped = defaultdict(int)
    if a.sweep:
        for c in champs:
            b = real_build(c, by_id, aug_by_id)
            if not b:
                skipped["no real build"] += 1
                continue
            its, ags = b
            add("base", c, its, ags)
            # Each change is measured against the build without the slot it fills, so the ratio is what the new
            # augment or item adds, not that minus what the one it replaced was worth.
            ags3 = ags[:3] if len(ags) >= 4 else ags
            its5 = its[:-1] if len(its) >= 6 else its
            add("ref_item", c, its5, ags)
            pool = [x for x in pools.get(str(c["champion_id"]), []) if x in modeled and x not in ags3]
            sealed = lambda g: (augs.get(g, {}).get("effects") or {}).get("no_ult", 0) > 0
            open3 = [g for g in ags if not sealed(g)][:3]
            for size in sizes:
                add("ref_augment", c, its, ags3, size=size)
                if any(sealed(g) for g in ags3):
                    add("ref_open", c, its, open3, size=size)
                for x in pool:
                    if any(sealed(g) for g in ags3) and any(k.startswith(ULT_KEYS) for k in (augs[x].get("effects") or {})):
                        add("augment", c, its, open3 + [x], x, size=size, ref="open")
                        continue
                    need = augs[x].get("requires_item")
                    # An augment that only upgrades Spellblade (Upgrade Sheen) needs a Spellblade item: Sheen itself.
                    fx = augs[x].get("effects") or {}
                    if not need and fx and all(k.startswith("spellblade") for k in fx) and \
                            not any(k.startswith("spellblade") for i in its for k in (items.get(i, {}).get("effects") or {})):
                        need = "sheen"
                    # An item upgrade needs its item: in the last slot when the build lacks it (the reference too).
                    if need and need not in its:
                        # It takes the slot of an item it can't be bought with (one Cleave item: Stridebreaker,
                        # Titanic, Profane for Upgrade Ravenous Hydra), else the last slot.
                        ng = set(items.get(need, {}).get("groups") or [])
                        clash = [i for i in its if ng & set(items.get(i, {}).get("groups") or [])]
                        its_x = [i for i in its if i != clash[0]] + [need] if clash else its5 + [need]
                        add("ref_needs", c, its_x, ags3, need, size=size)
                        add("augment", c, its_x, ags3 + [x], x, size=size)
                    else:
                        add("augment", c, its, ags3 + [x], x, size=size)
            if a.pairs and "ethereal_weapon" in modeled:
                e = ["ethereal_weapon"] if "ethereal_weapon" not in ags3 else []
                if e:
                    base3 = ags3[:2] if len(ags3) >= 3 else ags3  # room for the pair in four slots
                    add("pair_ref", c, its, base3)
                    add("pair_e", c, its, base3 + e)
                    for x in pool:
                        if x in onhit and not augs[x].get("requires_item"):
                            add("pair_x", c, its, base3 + [x], x)
                            add("pair_xe", c, its, base3 + [x] + e, x)
            for x in legendaries:
                if x in its5:
                    continue
                g = set(items[x].get("groups", []))
                if g and any(g & set(items[i].get("groups", [])) for i in its5):
                    continue  # one of a one-per-inventory group already in the build
                add("item", c, its5 + [x], ags, x)
    if a.cases:
        for line in open(a.cases):
            if not line.strip():
                continue
            row = json.loads(line)
            c = by_key.get(str(row.get("champ", "")).lower()) or by_key.get(str(row.get("champ", "")))
            if not c:
                skipped["unknown champion"] += 1
                continue
            its = [by_id[i] for i in row.get("items", []) if i in by_id]
            ags = [aug_by_id[i] for i in row.get("augments", []) if i in aug_by_id]
            skipped["unknown item or augment id"] += len(row.get("items", [])) - len(its) + len(row.get("augments", [])) - len(ags)
            h = headliners.get(str(row.get("headliner") or "").lower())
            if row.get("headliner") and h is None:
                skipped["unknown headliner"] += 1
            add("case", c, its, ags[:(h or {}).get("augment_slots", 4)])
    print(f"{len(jobs)} runs", file=sys.stderr, flush=True)
    with cf.ProcessPoolExecutor(os.cpu_count()) as ex:
        results = list(ex.map(run, jobs, chunksize=16))

    flags = []
    base = {}
    for m, r in zip(meta, results):
        if "error" in r:
            flags.append({"flag": "crash", **m, "error": r["error"]})
            continue
        s = r["summary"]
        bad = bad_numbers(s)
        if bad:
            flags.append({"flag": "bad_number", **m, "values": bad[:5]})
        if not s.get("mean_dps"):
            flags.append({"flag": "no_damage", **m})
        if m["kind"] in ("ref_augment", "ref_item"):
            base[(m["kind"][4:], m["champion"], m["size"])] = s
        if m["kind"] == "ref_needs":
            base[("needs", m["champion"], m["size"], m["what"])] = s
        if m["kind"] == "ref_open":
            base[("open", m["champion"], m["size"])] = s
    # Changes against each champion's base build.
    change = defaultdict(dict)  # (kind, what, size) -> champion -> ratio
    dead = defaultdict(list)    # (what, size) -> champions it changes nothing for
    for m, r in zip(meta, results):
        if m["kind"] not in ("augment", "item") or "error" in r:
            continue
        # The item it was given (requires_item, or Sheen for a Spellblade upgrade): the reference with that item.
        need = next((k[3] for k in base if k[0] == "needs" and k[1] == m["champion"] and k[2] == m["size"]
                     and k[3] in m["items"]), None) if m["kind"] == "augment" else None
        refs = base.get(("needs", m["champion"], m["size"], need)) if need and need in m["items"] and \
            ("needs", m["champion"], m["size"], need) in base else base.get((m["kind"], m["champion"], m["size"]))
        if m.get("ref"):
            refs = base.get((m["ref"], m["champion"], m["size"]))
        if not refs or not refs.get("mean_dps"):
            continue
        if m["kind"] == "augment" and same(r["summary"], refs):
            dead[(m["what"], m["size"])].append(m["champion"])
        ratio = (r["summary"].get("mean_dps") or 0) / refs["mean_dps"]
        change[(m["kind"], m["what"], m["size"])][m["champion"]] = ratio
        if ratio > OUTLIER_UP:
            flags.append({"flag": "outlier_up", **m, "ratio": round(ratio, 2)})
        elif ratio < OUTLIER_DOWN:
            flags.append({"flag": "outlier_down", **m, "ratio": round(ratio, 2)})
    for (kind, what, size), per in change.items():
        vals = list(per.values())
        gone = dead.get((what, size), [])
        if kind == "augment" and vals and len(gone) == len(vals):
            flags.append({"flag": "no_op", "kind": kind, "what": what, "champions": len(vals), "size": size})
            continue
        if kind == "augment":
            for ch in gone:
                flags.append({"flag": "dead_here", "kind": kind, "what": what, "champion": ch, "size": size,
                              "live_on": len(vals) - len(gone)})
        if len(vals) < MIN_PEERS:
            continue
        logs = [math.log(max(v, 1e-6)) for v in vals]
        mu, sd = st.mean(logs), st.pstdev(logs)
        if sd <= 0:
            continue
        for ch, v in per.items():
            z = (math.log(max(v, 1e-6)) - mu) / sd
            if abs(z) > Z_ODD:
                flags.append({"flag": "odd_one", "kind": kind, "what": what, "champion": ch, "ratio": round(v, 3),
                              "typical": round(math.exp(mu), 3), "z": round(z, 1)})
    # Pairs: Ethereal Weapon's ability on-hits should add to an on-hit augment's effect on some champion.
    if a.pairs:
        got = defaultdict(dict)
        for m, r in zip(meta, results):
            if m["kind"].startswith("pair_") and "error" not in r:
                got[m["champion"]][(m["kind"], m["what"])] = r["summary"].get("damage_per_fight") or 0
        syn = defaultdict(list)
        for ch, g in got.items():
            r0, e = g.get(("pair_ref", None)), g.get(("pair_e", None))
            if r0 is None or e is None:
                continue
            for (kind, what), v in g.items():
                if kind == "pair_x" and ("pair_xe", what) in g:
                    syn[what].append(g[("pair_xe", what)] - v - e + r0)
        for what, ss in syn.items():
            # A few points of damage a fight either way is the paired fights drifting apart, not the augment.
            if ss and max(abs(x) for x in ss) < 1.0:
                flags.append({"flag": "no_ability_onhit", "kind": "augment", "what": what, "champions": len(ss)})
    counts = defaultdict(int)
    for f in flags:
        counts[f["flag"]] += 1
    report = {"runs": len(jobs), "trials": int(a.trials), "settings": sets, "skipped": dict(skipped),
              "flag_counts": dict(sorted(counts.items())), "flags": flags}
    json.dump(report, open(a.out, "w"), indent=1)
    if a.md:
        with open(a.md, "w") as f:
            f.write(markdown(report))
    print(json.dumps({k: report[k] for k in ("runs", "skipped", "flag_counts")}))


if __name__ == "__main__":
    main()
