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
               (item upgrades are left out: they need their item).
Fights are five against five (team_size=5) unless --set team_size=N says otherwise.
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


def markdown(report, per_flag=15):
    """A short summary: counts, then the first few of each flag, largest effects first."""
    out = [f"## Build interactions\n\n{report['runs']:,} simulated builds ({report['trials']} fights each)."]
    if report["skipped"]:
        out.append("Skipped: " + ", ".join(f"{k} {v}" for k, v in report["skipped"].items()) + ".")
    if not report["flags"]:
        return "\n\n".join(out + ["Nothing flagged."]) + "\n"
    out.append(" · ".join(f"{k} {v}" for k, v in report["flag_counts"].items()))
    by = defaultdict(list)
    for f in report["flags"]:
        by[f["flag"]].append(f)
    for flag, fs in sorted(by.items()):
        fs.sort(key=lambda f: -abs(math.log(max(f.get("ratio", 1), 1e-6))))
        rows = []
        for f in fs[:per_flag]:
            what = f.get("what") or ""
            if flag in ("odd_one",):
                rows.append(f"| {f['champion']} | {f['kind']} {what} | x{f['ratio']} (others x{f['typical']}, z {f['z']}) |")
            elif flag == "no_op":
                rows.append(f"| | augment {what} | no change on {f['champions']} champions |")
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

    def add(kind, c, its, ags, what=None):
        jobs.append((c["id"], its, ags, a.trials, extra))
        meta.append({"kind": kind, "champion": c["id"], "items": its, "augments": ags, "what": what})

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
            add("ref_augment", c, its, ags3)
            add("ref_item", c, its5, ags)
            pool = [x for x in pools.get(str(c["champion_id"]), []) if x in modeled and x not in ags3]
            for x in pool:
                add("augment", c, its, ags3 + [x], x)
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
        if m["kind"].startswith("ref_"):
            base[(m["kind"][4:], m["champion"])] = s.get("mean_dps") or 0
    # Changes against each champion's base build.
    change = defaultdict(dict)  # (kind, what) -> champion -> ratio
    for m, r in zip(meta, results):
        ref = base.get((m["kind"], m["champion"]))
        if m["kind"] not in ("augment", "item") or "error" in r or not ref:
            continue
        ratio = (r["summary"].get("mean_dps") or 0) / ref
        change[(m["kind"], m["what"])][m["champion"]] = ratio
        if ratio > OUTLIER_UP:
            flags.append({"flag": "outlier_up", **m, "ratio": round(ratio, 2)})
        elif ratio < OUTLIER_DOWN:
            flags.append({"flag": "outlier_down", **m, "ratio": round(ratio, 2)})
    for (kind, what), per in change.items():
        vals = list(per.values())
        # Item upgrades (upgrade_sheen...) do nothing without their item, which most builds don't hold.
        if kind == "augment" and vals and all(abs(v - 1) < 1e-9 for v in vals) and not what.startswith("upgrade_"):
            flags.append({"flag": "no_op", "kind": kind, "what": what, "champions": len(vals)})
            continue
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
