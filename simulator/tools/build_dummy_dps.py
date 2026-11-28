#!/usr/bin/env python3
"""Write viewer/replay-data/dummy-dps.json: each champion's damage per second on a training dummy.

The home page ranks champions by this. Each champion uses its simulated best build (best-builds.json)
and hits a dummy with the average enemy's max Health, armor and magic resist. The dummy never fights
back, so this is pure damage output.

Health curve: the number is how fast the build takes the dummy from full Health to zero, not its damage
at one fixed Health. A dummy held at one Health share (it was 50%) gives effects that switch on below a
threshold all or nothing (Zed's passive and Dark Harvest are "below 50%": always on at 50%, though a real
target spends only half of the kill there), and an execute never fires (Collector's 5%). So the dummy is
held at each of LEVELS in turn (the middle of ten equal Health bands) and the time to clear each band is
its width over the damage per second there; the result is max Health over the total time, the harmonic
mean over the bands. Bands under the build's execute threshold take no time (the kill lands there). On
effects that grow evenly with missing or current Health this equals the old 50% number, so the change
only moves champions with thresholds, executes, or effects strongest near full or near empty Health.

    python3 tools/build_dummy_dps.py [--best viewer/replay-data/best-builds.json] [--out viewer/replay-data/dummy-dps.json]
"""
import argparse
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SIM = Path(__file__).resolve().parent.parent
BANDS = 10
LEVELS = [(i + 0.5) / BANDS for i in range(BANDS)]


def execute_threshold(build, items, augs):
    """Health share under which the build's executes kill outright (items and augments with "execute")."""
    x = sum(items.get(k, {}).get("effects", {}).get("execute", 0) for k in build["items"])
    for a in build.get("augments", []):
        aug = augs.get(a, {})
        if not aug.get("requires_item") or aug["requires_item"] in build["items"]:
            x += aug.get("effects", {}).get("execute", 0)
    return min(x, 0.99)


def band_weights(execute):
    """Share of the kill spent in each Health band: the part of it above the execute threshold."""
    return [max(0.0, min(1.0, (i + 1) / BANDS) - max(i / BANDS, execute)) for i in range(BANDS)]


def dummy_dps(champ, build, hp, trials, seed):
    args = [str(SIM / "mayhem_sim"), "--champ", champ, "--items", ",".join(build["items"]),
            "--set", f"fixed_target=1,dummy_hp={hp}", "--trials", str(trials), "--seed", str(seed), "--json"]
    if build.get("augments"):
        args += ["--augs", ",".join(build["augments"])]
    out = subprocess.run(args, capture_output=True, text=True, check=True, cwd=SIM)
    return json.loads(out.stdout)["builds"][0]["summary"]["mean_dps"]


def curve_dps(dps_by_level, execute):
    """Max Health over the time to clear it, in damage per second."""
    time = sum(w / d for w, d in zip(band_weights(execute), dps_by_level) if w > 0)
    return 1.0 / time if time > 0 else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--best", default=SIM / "viewer" / "replay-data" / "best-builds.json", type=Path)
    ap.add_argument("--out", default=SIM / "viewer" / "replay-data" / "dummy-dps.json", type=Path)
    ap.add_argument("--trials", type=int, default=1000, help="in all, split evenly over the Health bands")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    items = json.loads((SIM / "data" / "items.json").read_text())["items"]
    augs = json.loads((SIM / "data" / "augments.json").read_text())
    augs = augs.get("augments", augs)
    champs = [c for c in json.loads(a.best.read_text())["champions"] if c.get("build", {}).get("items")]
    per = max(1, a.trials // BANDS)
    jobs = [(c, hp) for c in champs for hp in LEVELS]
    with ThreadPoolExecutor() as pool:
        flat = list(pool.map(lambda j: dummy_dps(j[0]["champion"], j[0]["build"], j[1], per, a.seed), jobs))
    rows = []
    for i, c in enumerate(champs):
        by_level = flat[i * BANDS:(i + 1) * BANDS]
        rows.append({"champion": c["champion"], "dps": round(curve_dps(by_level, execute_threshold(c["build"], items, augs)), 1)})
    rows.sort(key=lambda r: (-r["dps"], r["champion"]))
    a.out.write_text(json.dumps({"dummy": "health_curve", "bands": BANDS, "champions": rows}, separators=(",", ":")) + "\n")
    print(f"{len(rows)} champions -> {a.out}")


if __name__ == "__main__":
    main()
