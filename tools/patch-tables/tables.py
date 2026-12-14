#!/usr/bin/env python3
"""Patch-day regeneration of the simulator-made and archive-made site tables (Patch tables workflow).

No other workflow rebuilt these after a patch, so on 12-14 they were still on 16.21 or 16.23 while the site ran on
16.24 (research/hidden-issues/queue.md). Each table has a patch stamp, the command that rebuilds it and the runner it
needs: "actions" runs on GitHub's Ubuntu runners with the native simulator, while "xps" runs on the XPS through
DeepARAM-PC's patch-tables.yml, because it needs the owner's full archive, which never leaves that private repo.

    tables.py plan [names]      which tables are stale (patch stamp != AramHex's latest), as workflow outputs
    tables.py run NAME OUT      rebuild one table and copy its files under OUT/ at their repo paths
    tables.py xps NAMES OUT     dispatch the XPS job on main, wait for it, unpack its files under OUT/
    tables.py apply OUT         copy OUT/ into the repo and print the commit message
"""
import io
import json
import os
import shutil
import subprocess
import sys
import time
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WOD = "research/deep-review/weapon-of-destiny"


def latest():
    return json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))["latest"]


def previous():
    ps = json.load(open(os.path.join(ROOT, "data/aramhex/patches/index.json")))["patches"]
    return ps[ps.index(latest()) - 1]


def stamp(path, key="patch"):
    try:
        d = json.load(open(os.path.join(ROOT, fmt(path))))
    except (OSError, ValueError):
        return None
    v = d.get(key)
    if isinstance(v, list):  # niche_builds: the patches it pools, newest last
        v = v[-1] if v else None
    return str(v) if v is not None else None


# name: (runner, stamp file, stamp key, files written, shell command run from the repo root)
TABLES = {
    "augment_builds": ("actions", "data/estimates/augment_builds.json", "patch", ["data/estimates/augment_builds.json"],
                       "python3 data/estimates/augment_builds.py"),
    "champion_upgrades": ("actions", "data/estimates/champion_upgrades.json", "patch",
                          ["data/estimates/champion_upgrades.json"],
                          "python3 data/estimates/champion_upgrades.py --jobs $(nproc)"),
    # The archive shares (holders who built each item) can't be measured here; they are archive-based, not
    # patch-based, so the previous file's are carried over before the listing check runs again.
    "augment_items": ("actions", "data/estimates/augment_items.json", "patch", ["data/estimates/augment_items.json"],
                      "cp data/estimates/augment_items.json /tmp/augment_items.old.json"
                      " && python3 data/estimates/augment_items.py"
                      " && python3 tools/patch-tables/carry_archive.py items /tmp/augment_items.old.json"
                      " data/estimates/augment_items.json"
                      " && python3 data/estimates/augment_items.py --recheck data/estimates/augment_items.json"),
    # Reads augment_items.json's simulator top three: rebuilt after it in the same job.
    "augment_right_items": ("actions", "data/estimates/augment_right_items.json", "patch",
                            ["data/estimates/augment_right_items.json"],
                            "cp data/estimates/augment_right_items.json /tmp/augment_right_items.old.json"
                            " && python3 data/estimates/augment_right_items.py"
                            " && python3 tools/patch-tables/carry_archive.py right /tmp/augment_right_items.old.json"
                            " data/estimates/augment_right_items.json"),
    "augment_projected": ("actions", "data/estimates/augment_projected.json", "patch",
                          ["data/estimates/augment_projected.json"],
                          "python3 simulator/tools/project_new_augments.py --workers $(nproc)"),
    "ashe_archmage": ("actions", "data/estimates/ashe_archmage.json", "patch",
                      ["data/estimates/ashe_archmage.json", "tools/fun/ashe-calculator/data.js"],
                      "python3 tools/fun/ashe-calculator/build_data.py && node data/estimates/ashe_archmage.js"),
    "destiny_stat_sim": ("actions", "web/src/data/destiny-stat-sim.json", "patch",
                         ["web/src/data/destiny-stat-sim.json", f"{WOD}/stat_sim_T10_N4.json", f"{WOD}/stat_sim_items.txt"],
                         f"python3 {WOD}/stat_sim.py 10 4 && python3 {WOD}/stat_sim_items.py stat_sim_T10_N4.json"
                         f" --site web/src/data/destiny-stat-sim.json > {WOD}/stat_sim_items.txt"),
    # Only the candidate fit: the site's role weights (web/src/data/item-purpose.json) are the shared calibration that
    # the locked simulator build verdicts score with, so promoting a refit (--site) re-pins them and needs Nico's OK
    # (16.24's flipped 18 of them).
    "item_purpose": ("actions", "research/item-purpose/fit-{latest}.json", "patch",
                     ["research/item-purpose/fit-{latest}.json"],
                     "python3 research/item-purpose/fit_purpose.py --trials 1000"
                     " --weights research/item-purpose/fit-{previous}.json"
                     " --out research/item-purpose/fit-{latest}.json"),
    # Only the Grievous Wounds item is per patch; the reach scores come from the archive (research/antiheal/README.md).
    "build_who": ("actions", "web/src/data/build-who.json", "patch", ["web/src/data/build-who.json"],
                  "python3 research/antiheal/refresh_item.py"),
    # Played styles need the full owner archive (the public export misses 23 of them): XPS only.
    "niche_builds": ("xps", "data/estimates/niche_builds.json", "patches", ["data/estimates/niche_builds.json"], None),
}
# Tables that don't run the simulator (rebuilt before the simulator's data has the new patch).
NO_SIM = {"ashe_archmage", "build_who", "niche_builds"}
# Rebuilt together in one runner because the second reads the first.
GROUPS = {"augment_items": ["augment_items", "augment_right_items"]}


def fmt(s):
    return s.replace("{latest}", latest()).replace("{previous}", previous())


def output(**kv):
    path = os.environ.get("GITHUB_OUTPUT")
    for k, v in kv.items():
        print(f"{k}={v}")
        if path:
            with open(path, "a") as f:
                f.write(f"{k}={v}\n")


def plan(names):
    want = latest()
    chosen = [n for n in TABLES if not names or n in names]
    stale = [n for n in chosen if names or not (stamp(TABLES[n][1], TABLES[n][2]) or "").startswith(want)]
    for n in chosen:
        print(f"{n}: {stamp(TABLES[n][1], TABLES[n][2])} {'-> ' + want if n in stale else '(current)'}")
    tuned = open(os.path.join(ROOT, "simulator/data/tuned_patch.txt")).read().strip()
    if tuned != want and not names:
        # The simulator's data for the new patch lands with Simulator patch data, which starts this workflow again.
        print(f"simulator data is tuned for {tuned}, not {want}: simulator tables wait for it")
        stale = [n for n in stale if n in NO_SIM]
    jobs = set()
    for n in stale:
        if TABLES[n][0] == "actions":
            # a group runs as one job when its first table is rebuilt; a later member alone runs alone
            jobs.add(next((g for g, ms in GROUPS.items() if n in ms and g in stale), n))
    output(patch=want, actions=json.dumps(sorted(jobs)),
           xps=json.dumps([n for n in stale if TABLES[n][0] == "xps"]))


def run(name, out):
    members = [m for m in GROUPS.get(name, [name]) if m in TABLES]
    for m in members:
        cmd = fmt(TABLES[m][4])
        print(f"== {m}: {cmd}", flush=True)
        subprocess.run(cmd, shell=True, cwd=ROOT, check=True)
        for f in TABLES[m][3]:
            f = fmt(f)
            dst = os.path.join(out, f)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(os.path.join(ROOT, f), dst)
        print(f"{m}: now {stamp(TABLES[m][1], TABLES[m][2])}")


def gh(*args, raw=False, token=None):
    env = dict(os.environ)
    if token:
        env["GH_TOKEN"] = token
    r = subprocess.run(["gh", "api", *args], capture_output=True, env=env)
    if r.returncode:
        raise RuntimeError(f"gh api {' '.join(args[:3])}: {r.stderr.decode(errors='replace')[:500]}")
    return r.stdout if raw else json.loads(r.stdout or b"null")


def xps(names, out):
    token = os.environ.get("PC_GATE_TOKEN")
    if not token:
        sys.exit("::error::no PC_GATE_TOKEN: run DeepARAM-PC's patch-tables.yml by hand")
    pc, wf = "nicothomas02/DeepARAM-PC", "patch-tables.yml"
    ref = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    tag = f"{latest()} {ref[:9]} {int(time.time())}"
    gh("-X", "POST", f"repos/{pc}/actions/workflows/{wf}/dispatches", "-f", "ref=main", "-f", f"inputs[ref]={ref}",
       "-f", f"inputs[tables]={','.join(names)}", "-f", f"inputs[label]={tag}", token=token)
    print(f"dispatched {wf} ({tag}); waiting (the XPS waits out League games)", flush=True)
    deadline = time.time() + 5.5 * 3600
    run_ = None
    while time.time() < deadline:
        time.sleep(60)
        runs = gh(f"repos/{pc}/actions/workflows/{wf}/runs?per_page=20", token=token)["workflow_runs"]
        run_ = next((r for r in runs if tag in (r.get("display_title") or "")), None)
        if run_ and run_["status"] == "completed":
            break
    if not run_ or run_["status"] != "completed":
        sys.exit("::error::the XPS job didn't finish in 5.5 h (the XPS may be off or in a game)")
    if run_["conclusion"] != "success":
        sys.exit(f"::error::the XPS job failed (DeepARAM-PC run {run_['id']})")
    arts = gh(f"repos/{pc}/actions/runs/{run_['id']}/artifacts", token=token)["artifacts"]
    blob = gh(f"repos/{pc}/actions/artifacts/{arts[0]['id']}/zip", raw=True, token=token)
    zipfile.ZipFile(io.BytesIO(blob)).extractall(out)
    print("XPS files:", ", ".join(zipfile.ZipFile(io.BytesIO(blob)).namelist()))


def apply(out):
    done = []
    for n, t in TABLES.items():
        files = [fmt(f) for f in t[3]]
        if all(os.path.exists(os.path.join(out, f)) for f in files):
            for f in files:
                os.makedirs(os.path.dirname(os.path.join(ROOT, f)), exist_ok=True)
                shutil.copy2(os.path.join(out, f), os.path.join(ROOT, f))
            done.append(n)
    output(tables=",".join(done), files=" ".join(fmt(f) for n in done for f in TABLES[n][3]))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "plan":
        plan([x for x in (sys.argv[2] if len(sys.argv) > 2 else "").split(",") if x])
    elif cmd == "run":
        run(sys.argv[2], sys.argv[3])
    elif cmd == "xps":
        xps(json.loads(sys.argv[2]), sys.argv[3])
    elif cmd == "apply":
        apply(sys.argv[2])
    else:
        sys.exit(f"unknown command {cmd}")
